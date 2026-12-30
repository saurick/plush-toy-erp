package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	stdhttp "net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"server/internal/biz"
	"server/internal/errcode"

	"github.com/chromedp/cdproto/cdp"
	"github.com/chromedp/cdproto/emulation"
	"github.com/chromedp/cdproto/fetch"
	"github.com/chromedp/cdproto/network"
	"github.com/chromedp/cdproto/page"
	cdpruntime "github.com/chromedp/cdproto/runtime"
	"github.com/chromedp/cdproto/target"
	"github.com/chromedp/chromedp"
	"github.com/go-kratos/kratos/v2/log"
	httpx "github.com/go-kratos/kratos/v2/transport/http"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	oteltrace "go.opentelemetry.io/otel/trace"
)

const (
	maxTemplatePDFRequestBody           = 32 << 20 // 32 MiB
	maxTemplateHTMLSize                 = 24 << 20 // 24 MiB
	maxTemplatePDFOutputBytes           = 32 << 20 // 32 MiB
	defaultTemplatePDFRenderConcurrency = 4
	defaultTemplatePDFQueueCapacity     = 2
	templatePDFLocalNoSandboxEnv        = "ERP_PDF_ALLOW_LOCAL_NO_SANDBOX"
	templatePDFRenderTimeout            = 30 * time.Second
	templatePDFQueueWaitTimeout         = 15 * time.Second
	templatePDFWarmupTimeout            = 15 * time.Second
	templatePDFWarmupWaitTimeout        = 15 * time.Second
	templatePDFShutdownWaitTimeout      = 2 * time.Second
	templatePDFViewportWidth            = 1440
	templatePDFViewportHeight           = 900
)

var (
	errTemplatePDFPayloadTooLarge = errors.New("请求体过大，请精简模板后重试")
	errTemplatePDFRenderBusy      = errors.New("当前 PDF 预览人数较多，请稍后重试")
	errTemplatePDFChromeStopped   = errors.New("PDF 渲染服务已停止")
)

var sharedTemplatePDFChromeManager = newTemplatePDFChromeManager(launchTemplatePDFChrome)
var sharedTemplatePDFRenderGate = newTemplatePDFRenderGate(
	resolveTemplatePDFRenderConcurrency(os.Getenv("ERP_PDF_RENDER_CONCURRENCY")),
	resolveTemplatePDFQueueCapacity(os.Getenv("ERP_PDF_QUEUE_CAPACITY")),
)
var sharedTemplatePDFWarmupState = newTemplatePDFWarmupState()

const templatePDFWarmupHTML = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <style>
      body { margin: 0; font-family: "Noto Sans CJK SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif; }
      .paper { width: 210mm; min-height: 297mm; box-sizing: border-box; padding: 12mm; }
      h1 { margin: 0 0 8mm; font-size: 18pt; text-align: center; }
      table { width: 100%; border-collapse: collapse; font-size: 10pt; }
      th, td { border: 1px solid #111827; padding: 4mm 3mm; text-align: center; }
    </style>
  </head>
  <body>
    <main class="paper">
      <h1>采购合同 / 委外加工合同预热</h1>
      <table>
        <thead>
          <tr>
            <th>物料名称</th>
            <th>规格型号</th>
            <th>数量</th>
            <th>单价</th>
            <th>金额</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>毛绒玩具面料</td>
            <td>中文字体预热</td>
            <td>1000</td>
            <td>1.23</td>
            <td>1230.00</td>
          </tr>
        </tbody>
      </table>
    </main>
  </body>
</html>`

type renderTemplatePDFRequest struct {
	Title       string `json:"title"`
	FileName    string `json:"file_name"`
	TemplateKey string `json:"template_key"`
	HTML        string `json:"html"`
}

type templatePDFAccessGuard interface {
	GetEffectiveSessionRequiringActiveRevision(ctx context.Context, customerKey string, admin *biz.AdminUser) (*biz.EffectiveSession, error)
}

type templatePDFRenderGate struct {
	renderSlots    chan struct{}
	admissionSlots chan struct{}
}

type templatePDFChromeLauncher func(ctx context.Context, chromeExecPath string) (*templatePDFChromeRuntime, string, error)

type templatePDFChromeManager struct {
	mu       sync.Mutex
	launch   templatePDFChromeLauncher
	lifetime context.Context
	stop     context.CancelFunc
	runtime  *templatePDFChromeRuntime
	wsURL    string
}

type templatePDFChromeRuntime struct {
	cmd         *exec.Cmd
	ownership   *templatePDFChromeOwnership
	closeOnce   sync.Once
	exited      chan struct{}
	userDataDir string
	waitErrMu   sync.Mutex
	waitErr     error
}

type templatePDFWarmupStatus string

const (
	templatePDFWarmupPending  templatePDFWarmupStatus = "pending"
	templatePDFWarmupRunning  templatePDFWarmupStatus = "running"
	templatePDFWarmupReady    templatePDFWarmupStatus = "ready"
	templatePDFWarmupFailed   templatePDFWarmupStatus = "failed"
	templatePDFWarmupDisabled templatePDFWarmupStatus = "disabled"
)

type templatePDFWarmupState struct {
	mu     sync.RWMutex
	status templatePDFWarmupStatus
	err    error
	done   chan struct{}
}

// CleanupTemplatePDFResources 停止共享 Chromium，并阻止退出期间的请求重新创建进程。
func CleanupTemplatePDFResources() {
	sharedTemplatePDFChromeManager.Shutdown()
	ctx, cancel := context.WithTimeout(context.Background(), templatePDFShutdownWaitTimeout)
	_, _ = sharedTemplatePDFWarmupState.WaitIfRunning(ctx)
	cancel()
}

// StartTemplatePDFWarmupAsync 在服务启动后后台跑通一次 PDF 渲染；readyz 会在预热完成前保持未就绪。
func StartTemplatePDFWarmupAsync(ctx context.Context, logger log.Logger) {
	sharedTemplatePDFWarmupState.StartAsync(
		ctx,
		logger,
		resolveTemplatePDFWarmupEnabled(os.Getenv("ERP_PDF_WARMUP")),
		warmupTemplatePDFResources,
	)
}

func newTemplatePDFWarmupState() *templatePDFWarmupState {
	return &templatePDFWarmupState{status: templatePDFWarmupPending}
}

func (s *templatePDFWarmupState) StartAsync(
	parent context.Context,
	logger log.Logger,
	enabled bool,
	run func(ctx context.Context) error,
) {
	helper := log.NewHelper(log.With(logger, "logger.name", "server.template_pdf"))
	if !enabled {
		s.setDisabled()
		helper.Infow("msg", "template pdf warmup disabled")
		return
	}
	if run == nil {
		run = warmupTemplatePDFResources
	}
	if parent == nil {
		parent = context.Background()
	}
	if !s.beginRun() {
		return
	}

	helper.Infow(
		"msg", "template pdf warmup started",
		"timeout_ms", templatePDFWarmupTimeout.Milliseconds(),
		"render_concurrency", sharedTemplatePDFRenderGate.Limit(),
	)

	go func() {
		ctx, cancel := context.WithTimeout(parent, templatePDFWarmupTimeout)
		defer cancel()

		startedAt := time.Now()
		if err := run(ctx); err != nil {
			s.finishRun(templatePDFWarmupFailed, err)
			helper.Warnw(
				"msg", "template pdf warmup failed",
				"duration_ms", time.Since(startedAt).Milliseconds(),
				"err", err.Error(),
			)
			return
		}

		s.finishRun(templatePDFWarmupReady, nil)
		helper.Infow(
			"msg", "template pdf warmup success",
			"duration_ms", time.Since(startedAt).Milliseconds(),
		)
	}()
}

func (s *templatePDFWarmupState) beginRun() bool {
	if s == nil {
		return false
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	switch s.status {
	case templatePDFWarmupRunning, templatePDFWarmupReady, templatePDFWarmupDisabled:
		return false
	default:
		s.status = templatePDFWarmupRunning
		s.err = nil
		s.done = make(chan struct{})
		return true
	}
}

func (s *templatePDFWarmupState) finishRun(status templatePDFWarmupStatus, err error) {
	if s == nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.status != templatePDFWarmupRunning {
		return
	}
	s.status = status
	s.err = err
	if s.done != nil {
		close(s.done)
		s.done = nil
	}
}

func (s *templatePDFWarmupState) setDisabled() {
	if s == nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.status == templatePDFWarmupRunning && s.done != nil {
		close(s.done)
	}
	s.status = templatePDFWarmupDisabled
	s.err = nil
	s.done = nil
}

func (s *templatePDFWarmupState) TemplatePDFWarmupReady() (bool, string, error) {
	if s == nil {
		return true, "", nil
	}
	s.mu.RLock()
	status := s.status
	err := s.err
	s.mu.RUnlock()

	switch status {
	case templatePDFWarmupReady, templatePDFWarmupDisabled:
		return true, "", nil
	case templatePDFWarmupFailed:
		return false, "pdf warmup failed", err
	default:
		return false, "pdf warmup not ready", nil
	}
}

func (s *templatePDFWarmupState) WaitIfRunning(ctx context.Context) (time.Duration, error) {
	if s == nil {
		return 0, nil
	}

	s.mu.RLock()
	if s.status != templatePDFWarmupRunning || s.done == nil {
		s.mu.RUnlock()
		return 0, nil
	}
	done := s.done
	s.mu.RUnlock()

	startedAt := time.Now()
	select {
	case <-done:
		return time.Since(startedAt), nil
	case <-ctx.Done():
		return time.Since(startedAt), ctx.Err()
	}
}

func newTemplatePDFRenderGate(renderLimit int, queueCapacity int) *templatePDFRenderGate {
	if renderLimit < 1 {
		renderLimit = defaultTemplatePDFRenderConcurrency
	}
	if queueCapacity < 0 {
		queueCapacity = defaultTemplatePDFQueueCapacity
	}
	admissionLimit := renderLimit + queueCapacity
	return &templatePDFRenderGate{
		renderSlots:    make(chan struct{}, renderLimit),
		admissionSlots: make(chan struct{}, admissionLimit),
	}
}

func (g *templatePDFRenderGate) Limit() int {
	if g == nil || g.renderSlots == nil {
		return defaultTemplatePDFRenderConcurrency
	}
	return cap(g.renderSlots)
}

func (g *templatePDFRenderGate) QueueCapacity() int {
	if g == nil || g.admissionSlots == nil {
		return defaultTemplatePDFQueueCapacity
	}
	return cap(g.admissionSlots) - g.Limit()
}

func (g *templatePDFRenderGate) Active() int {
	if g == nil || g.renderSlots == nil {
		return 0
	}
	return len(g.renderSlots)
}

func (g *templatePDFRenderGate) Admitted() int {
	if g == nil || g.admissionSlots == nil {
		return 0
	}
	return len(g.admissionSlots)
}

func (g *templatePDFRenderGate) Queued() int {
	queued := g.Admitted() - g.Active()
	if queued < 0 {
		return 0
	}
	return queued
}

func (g *templatePDFRenderGate) TryAdmit() (release func(), ok bool) {
	if g == nil || g.admissionSlots == nil {
		return func() {}, true
	}
	select {
	case g.admissionSlots <- struct{}{}:
		var once sync.Once
		return func() {
			once.Do(func() {
				<-g.admissionSlots
			})
		}, true
	default:
		return nil, false
	}
}

func (g *templatePDFRenderGate) Acquire(ctx context.Context) (release func(), wait time.Duration, err error) {
	if g == nil || g.renderSlots == nil {
		return func() {}, 0, nil
	}

	start := time.Now()
	select {
	case g.renderSlots <- struct{}{}:
		var once sync.Once
		return func() {
			once.Do(func() {
				<-g.renderSlots
			})
		}, time.Since(start), nil
	case <-ctx.Done():
		return nil, time.Since(start), ctx.Err()
	}
}

func resolveTemplatePDFRenderConcurrency(raw string) int {
	value := strings.TrimSpace(raw)
	if value == "" {
		return defaultTemplatePDFRenderConcurrency
	}
	limit, err := strconv.Atoi(value)
	if err != nil || limit < 1 {
		return defaultTemplatePDFRenderConcurrency
	}
	return limit
}

func resolveTemplatePDFQueueCapacity(raw string) int {
	value := strings.TrimSpace(raw)
	if value == "" {
		return defaultTemplatePDFQueueCapacity
	}
	capacity, err := strconv.Atoi(value)
	if err != nil || capacity < 0 {
		return defaultTemplatePDFQueueCapacity
	}
	return capacity
}

func resolveTemplatePDFWarmupEnabled(rawMode string) bool {
	mode := strings.ToLower(strings.TrimSpace(rawMode))
	switch mode {
	case "", "1", "true", "yes", "on", "enabled":
		return true
	case "async", "background":
		return true
	case "0", "false", "no", "off", "disabled", "none":
		return false
	default:
		return false
	}
}

func warmupTemplatePDFResources(ctx context.Context) error {
	releaseAdmission, admitted := sharedTemplatePDFRenderGate.TryAdmit()
	if !admitted {
		return errTemplatePDFRenderBusy
	}
	defer releaseAdmission()

	releaseRenderSlot, _, err := sharedTemplatePDFRenderGate.Acquire(ctx)
	if err != nil {
		return err
	}
	defer releaseRenderSlot()

	_, err = renderTemplateHTMLToPDF(ctx, templatePDFWarmupHTML, 1)
	return err
}

type templatePDFAuditor interface {
	RecordSensitiveRead(context.Context, *biz.AdminUser, biz.SensitiveRead) error
}

func registerTemplatePDFHandler(srv *httpx.Server, logger log.Logger, audit templatePDFAuditor, guard templatePDFAccessGuard) {
	registerTemplatePDFRenderer(srv, logger, audit, guard, renderTemplateHTMLToPDF)
}

func registerTemplatePDFRenderer(
	srv *httpx.Server,
	logger log.Logger,
	audit templatePDFAuditor,
	accessGuard templatePDFAccessGuard,
	render func(context.Context, string, float64) ([]byte, error),
) {
	helper := log.NewHelper(log.With(logger, "logger.name", "server.template_pdf"))

	const operation = "server.http.template_pdf.render"
	handler := observeHTTPResponse(logger, operation, func(ctx context.Context, w *statusCapturingResponseWriter, r *stdhttp.Request) {
		l := helper.WithContext(ctx)
		requestID := requestIDFromRequest(r)
		traceID := traceIDFromContext(ctx)
		span := oteltrace.SpanFromContext(ctx)

		admin, adminOK := biz.GetCurrentAdminFromContext(ctx)
		if !adminOK || admin == nil || !admin.IsEmployee() || !admin.IsActive() {
			switch biz.AuthStateFrom(ctx) {
			case biz.AuthCanceled:
				w.failure = context.Canceled
			case biz.AuthUnavailable:
				w.failure = errObservedRequestFailure
			}
			writeJSON(w, stdhttp.StatusUnauthorized, map[string]any{
				"code":    errcode.HTTPUnauthorized.Code,
				"message": errcode.HTTPUnauthorized.Message,
			})
			return
		}

		if r.Method != stdhttp.MethodPost {
			l.Warnw(
				"msg", "template pdf render method not allowed",
				"path", r.URL.Path,
				"method", r.Method,
				"request_id", requestID,
				"trace_id", traceID,
			)
			writeJSON(w, stdhttp.StatusMethodNotAllowed, map[string]any{
				"code":    errcode.MethodNotAllowed.Code,
				"message": errcode.MethodNotAllowed.Message,
			})
			return
		}
		if r.ContentLength > maxTemplatePDFRequestBody {
			writeJSON(w, stdhttp.StatusRequestEntityTooLarge, map[string]any{
				"code":    errcode.PayloadTooLarge.Code,
				"message": errTemplatePDFPayloadTooLarge.Error(),
			})
			return
		}

		releaseAdmission, admitted := sharedTemplatePDFRenderGate.TryAdmit()
		if !admitted {
			sharedRuntimeMetricCounters.pdfAdmissionRejected.Add(1)
			l.Warnw(
				"msg", "template pdf render admission full",
				"request_id", requestID,
				"trace_id", traceID,
				"render_concurrency", sharedTemplatePDFRenderGate.Limit(),
				"queue_capacity", sharedTemplatePDFRenderGate.QueueCapacity(),
			)
			writeJSON(w, stdhttp.StatusTooManyRequests, map[string]any{
				"code":    errcode.TemplateRenderBusy.Code,
				"message": errTemplatePDFRenderBusy.Error(),
			})
			return
		}
		sharedRuntimeMetricCounters.pdfAdmitted.Add(1)
		defer releaseAdmission()

		req, err := parseRenderTemplatePDFRequest(r)
		if err != nil {
			statusCode := stdhttp.StatusBadRequest
			errCode := errcode.TemplateRenderInvalid.Code
			if errors.Is(err, errTemplatePDFPayloadTooLarge) {
				statusCode = stdhttp.StatusRequestEntityTooLarge
				errCode = errcode.PayloadTooLarge.Code
			}
			l.Warnw(
				"msg", "template pdf render request invalid",
				"path", r.URL.Path,
				"method", r.Method,
				"status_code", statusCode,
				"request_id", requestID,
				"trace_id", traceID,
				"error_type", fmt.Sprintf("%T", err),
			)
			writeJSON(w, statusCode, map[string]any{
				"code":    errCode,
				"message": err.Error(),
			})
			return
		}

		customerKey := runtimeTemplatePDFCustomerKey()
		if err := authorizeTemplatePDFRequest(ctx, accessGuard, admin, customerKey, req.TemplateKey); err != nil {
			if !errors.Is(err, biz.ErrForbidden) && !errors.Is(err, biz.ErrBadParam) && !errors.Is(err, biz.ErrCustomerConfigActiveRevisionRequired) {
				w.failure = err
			}
			writeJSON(w, stdhttp.StatusForbidden, map[string]any{
				"code":    errcode.PermissionDenied.Code,
				"message": errcode.PermissionDenied.Message,
			})
			return
		}

		span.SetAttributes(
			attribute.String("template_pdf.template_key", req.TemplateKey),
			attribute.Int("template_pdf.html_size", len(req.HTML)),
			attribute.Int("template_pdf.render_concurrency", sharedTemplatePDFRenderGate.Limit()),
			attribute.Int("template_pdf.queue_capacity", sharedTemplatePDFRenderGate.QueueCapacity()),
			attribute.Int("template_pdf.admitted", sharedTemplatePDFRenderGate.Admitted()),
		)

		warmupWaitCtx, warmupWaitCancel := context.WithTimeout(ctx, templatePDFWarmupWaitTimeout)
		warmupWait, warmupWaitErr := sharedTemplatePDFWarmupState.WaitIfRunning(warmupWaitCtx)
		warmupWaitCancel()
		if warmupWait > 0 {
			span.SetAttributes(attribute.Int64("template_pdf.warmup_wait_ms", warmupWait.Milliseconds()))
		}
		if warmupWaitErr != nil {
			l.Warnw(
				"msg", "template pdf warmup wait skipped",
				"request_id", requestID,
				"trace_id", traceID,
				"template_key", req.TemplateKey,
				"warmup_wait_ms", warmupWait.Milliseconds(),
				"err", warmupWaitErr.Error(),
			)
		}

		queueCtx, queueCancel := context.WithTimeout(ctx, templatePDFQueueWaitTimeout)
		defer queueCancel()
		queueCtx, queueSpan := otel.Tracer("server.template_pdf").Start(queueCtx, "pdf.queue")
		releaseRenderSlot, queueWait, err := sharedTemplatePDFRenderGate.Acquire(queueCtx)
		if err != nil {
			queueSpan.SetStatus(codes.Error, "render queue unavailable")
		}
		queueSpan.End()
		if err != nil {
			if errors.Is(err, context.Canceled) {
				w.failure = err
			}
			sharedRuntimeMetricCounters.pdfQueueTimeouts.Add(1)
			span.SetAttributes(attribute.Int64("template_pdf.queue_wait_ms", queueWait.Milliseconds()))
			l.Warnw(
				"msg", "template pdf render queue busy",
				"request_id", requestID,
				"trace_id", traceID,
				"template_key", req.TemplateKey,
				"queue_wait_ms", queueWait.Milliseconds(),
				"render_concurrency", sharedTemplatePDFRenderGate.Limit(),
				"error_type", fmt.Sprintf("%T", err),
			)
			writeJSON(w, stdhttp.StatusTooManyRequests, map[string]any{
				"code":    errcode.TemplateRenderBusy.Code,
				"message": errTemplatePDFRenderBusy.Error(),
			})
			return
		}
		defer releaseRenderSlot()

		renderCtx, cancel := context.WithTimeout(ctx, templatePDFRenderTimeout)
		defer cancel()

		renderStartedAt := time.Now()
		pdfBytes, err := render(
			renderCtx,
			req.HTML,
			resolveTemplatePDFScale(req.TemplateKey),
		)
		sharedRuntimeMetricCounters.observePDFRender(time.Since(renderStartedAt), len(pdfBytes), err)
		if err != nil {
			w.failure = err
			if !biz.IsRequestCancellation(ctx, err) {
				l.Errorw(
					"msg", "服务器生成模板 PDF 失败",
					"request_id", requestID,
					"trace_id", traceID,
					"template_key", req.TemplateKey,
					"queue_wait_ms", queueWait.Milliseconds(),
					"html_size", len(req.HTML),
					"error_type", fmt.Sprintf("%T", err),
				)
			}
			writeJSON(w, stdhttp.StatusInternalServerError, map[string]any{
				"code":    errcode.TemplateRenderFailed.Code,
				"message": errcode.TemplateRenderFailed.Message,
			})
			return
		}

		// Only the registered template identifier crosses the audit boundary.
		// Neither the print title nor the download name is safe customer metadata.
		read := biz.SensitiveRead{Action: biz.AuditTemplatePDF, Count: 1, TemplateKey: req.TemplateKey, PDFBytes: len(pdfBytes)}
		if audit == nil || audit.RecordSensitiveRead(ctx, admin, read) != nil {
			w.failure = errObservedRequestFailure
			l.Errorw("msg", "template PDF audit failed", "request_id", requestID, "template_key", req.TemplateKey)
			writeJSON(w, stdhttp.StatusInternalServerError, map[string]any{"code": errcode.Internal.Code, "message": errcode.Internal.Message})
			return
		}

		filename := buildRenderPDFFilename(req.FileName, req.Title)
		span.SetAttributes(
			attribute.Int64("template_pdf.queue_wait_ms", queueWait.Milliseconds()),
			attribute.Int("template_pdf.bytes", len(pdfBytes)),
		)

		l.Infow(
			"msg", "template pdf render success",
			"request_id", requestID,
			"trace_id", traceID,
			"template_key", req.TemplateKey,
			"queue_wait_ms", queueWait.Milliseconds(),
			"html_size", len(req.HTML),
			"pdf_bytes", len(pdfBytes),
		)
		w.Header().Set("Content-Type", "application/pdf")
		w.Header().Set("Content-Disposition", fmt.Sprintf(`inline; filename="%s"`, filename))
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(stdhttp.StatusOK)
		_, _ = w.Write(pdfBytes)
	})

	// Custom net/http handlers registered through Server.Handle do not execute Kratos
	// service middleware. Route through Context.Middleware so PDF authentication uses
	// the same server-side session and RBAC chain as JSON-RPC.
	router := srv.Route("")
	router.POST("/templates/render-pdf", func(httpCtx httpx.Context) error {
		httpx.SetOperation(httpCtx, operation)
		chain := httpCtx.Middleware(func(ctx context.Context, _ any) (any, error) {
			req := httpCtx.Request().WithContext(ctx)
			handler.ServeHTTP(httpCtx.Response(), req)
			return observedHTTPResult{}, nil
		})
		_, err := chain(httpCtx, nil)
		return err
	})
}

func parseRenderTemplatePDFRequest(r *stdhttp.Request) (*renderTemplatePDFRequest, error) {
	defer func() {
		_ = r.Body.Close()
	}()

	req, err := decodeRenderTemplatePDFRequest(r.Body, maxTemplatePDFRequestBody)
	if err != nil {
		return nil, err
	}

	req.HTML = strings.TrimSpace(req.HTML)
	if req.HTML == "" {
		return nil, errors.New("html 不能为空")
	}
	if len(req.HTML) > maxTemplateHTMLSize {
		return nil, errors.New("html 内容过大，请精简模板后重试")
	}

	if err := validateTemplatePDFHTML(req.HTML); err != nil {
		return nil, err
	}
	req.Title = strings.TrimSpace(req.Title)
	req.FileName = strings.TrimSpace(req.FileName)
	req.TemplateKey = strings.TrimSpace(req.TemplateKey)

	return req, nil
}

func decodeRenderTemplatePDFRequest(reader io.Reader, maxBytes int64) (*renderTemplatePDFRequest, error) {
	if reader == nil || maxBytes < 1 {
		return nil, errors.New("请求体为空")
	}
	limited := &io.LimitedReader{R: reader, N: maxBytes + 1}
	decoder := json.NewDecoder(limited)
	decoder.DisallowUnknownFields()

	var req renderTemplatePDFRequest
	if err := decoder.Decode(&req); err != nil {
		if limited.N <= 0 {
			return nil, errTemplatePDFPayloadTooLarge
		}
		if errors.Is(err, io.EOF) {
			return nil, errors.New("请求体为空")
		}
		return nil, errors.New("请求 JSON 非法")
	}
	if err := decoder.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		if limited.N <= 0 {
			return nil, errTemplatePDFPayloadTooLarge
		}
		return nil, errors.New("请求 JSON 非法")
	}
	if limited.N <= 0 {
		return nil, errTemplatePDFPayloadTooLarge
	}
	return &req, nil
}

func runtimeTemplatePDFCustomerKey() string {
	value := biz.NormalizeCustomerKey(os.Getenv("ERP_CUSTOMER_KEY"))
	if value == "" {
		return biz.DefaultCustomerKey
	}
	return value
}

func templatePDFReferencedModuleKeys(templateKey string) ([]string, bool) {
	module, ok := biz.TemplatePDFModule(strings.TrimSpace(templateKey))
	if !ok {
		return nil, false
	}
	return []string{module}, true
}

func enforceTemplatePDFModulesEnabled(session *biz.EffectiveSession, templateKey string) error {
	moduleKeys, ok := templatePDFReferencedModuleKeys(templateKey)
	if !ok {
		return fmt.Errorf("%w: 未登记的 PDF 模板", biz.ErrBadParam)
	}
	if len(moduleKeys) == 0 || session == nil {
		return biz.ErrForbidden
	}
	for _, moduleKey := range moduleKeys {
		if strings.TrimSpace(session.Modules[moduleKey]) != "enabled" {
			return biz.ErrForbidden
		}
	}
	return nil
}

func authorizeTemplatePDFRequest(
	ctx context.Context,
	guard templatePDFAccessGuard,
	admin *biz.AdminUser,
	customerKey string,
	templateKey string,
) error {
	if admin == nil || !admin.IsEmployee() || guard == nil || !biz.AdminHasPermission(admin, biz.PermissionERPPrintTemplateRead) {
		return biz.ErrForbidden
	}
	session, err := guard.GetEffectiveSessionRequiringActiveRevision(ctx, customerKey, admin)
	if err != nil {
		return err
	}
	if session == nil || !biz.PermissionSetHasAny(biz.PermissionKeySet(session.Actions), biz.PermissionERPPrintTemplateRead) {
		return biz.ErrForbidden
	}
	return enforceTemplatePDFModulesEnabled(session, templateKey)
}

func resolveTemplatePDFScale(templateKey string) float64 {
	return 1
}

func renderTemplateHTMLToPDF(ctx context.Context, htmlDoc string, printScale float64) (_ []byte, err error) {
	ctx, renderSpan := otel.Tracer("server.template_pdf").Start(ctx, "pdf.render")
	defer func() {
		if err != nil {
			renderSpan.SetStatus(codes.Error, "pdf rendering failed")
		}
		renderSpan.End()
	}()
	chromeExecPath, err := resolveTemplatePDFChromeExecPath(os.Getenv("ERP_PDF_CHROME_PATH"), exec.LookPath)
	if err != nil {
		return nil, err
	}

	_, wsURL, err := sharedTemplatePDFChromeManager.Acquire(ctx, chromeExecPath)
	if err != nil {
		return nil, err
	}

	allocCtx, cancelAllocator := chromedp.NewRemoteAllocator(ctx, wsURL)
	defer cancelAllocator()

	browserCtx, cleanupBrowser, err := newTemplatePDFBrowserContext(allocCtx)
	if err != nil {
		return nil, err
	}
	defer cleanupBrowser()
	installTemplatePDFNetworkGuard(browserCtx)

	if printScale <= 0 {
		printScale = 1
	}

	var pdfBytes []byte
	if err := chromedp.Run(
		browserCtx,
		chromedp.ActionFunc(func(ctx context.Context) error {
			if err := network.Enable().Do(ctx); err != nil {
				return err
			}
			if err := network.SetCacheDisabled(true).Do(ctx); err != nil {
				return err
			}
			if err := fetch.Enable().Do(ctx); err != nil {
				return err
			}
			return emulation.SetScriptExecutionDisabled(true).Do(ctx)
		}),
		chromedp.ActionFunc(func(ctx context.Context) error {
			return emulation.SetDeviceMetricsOverride(
				templatePDFViewportWidth,
				templatePDFViewportHeight,
				1,
				false,
			).Do(ctx)
		}),
		chromedp.Navigate("about:blank"),
		chromedp.ActionFunc(func(ctx context.Context) error {
			frameTree, err := page.GetFrameTree().Do(ctx)
			if err != nil {
				return err
			}
			if frameTree == nil || frameTree.Frame == nil {
				return errors.New("无法取得打印页面")
			}
			return page.SetDocumentContent(frameTree.Frame.ID, htmlDoc).Do(ctx)
		}),
		chromedp.WaitReady("body", chromedp.ByQuery),
		chromedp.ActionFunc(func(ctx context.Context) error {
			return emulation.SetEmulatedMedia().WithMedia("print").Do(ctx)
		}),
		chromedp.Evaluate(`document.fonts.ready.then(() => {
          const faces = Array.from(document.fonts);
          if (faces.some(face => face.status === 'error')) throw new Error('打印字体加载失败');
          return true;
        })`, nil, func(params *cdpruntime.EvaluateParams) *cdpruntime.EvaluateParams {
			return params.WithAwaitPromise(true)
		}),
		chromedp.ActionFunc(func(ctx context.Context) error {
			buf, _, err := page.PrintToPDF().
				WithLandscape(false).
				WithPaperWidth(8.27).
				WithPaperHeight(11.69).
				WithScale(printScale).
				WithPrintBackground(true).
				WithPreferCSSPageSize(false).
				WithMarginTop(0).
				WithMarginBottom(0).
				WithMarginLeft(0).
				WithMarginRight(0).
				Do(ctx)
			if err != nil {
				return err
			}
			pdfBytes = buf
			return nil
		}),
	); err != nil {
		return nil, err
	}
	if len(pdfBytes) == 0 {
		return nil, errors.New("生成结果为空")
	}
	if len(pdfBytes) > maxTemplatePDFOutputBytes {
		return nil, errors.New("生成的 PDF 超出大小限制")
	}
	return pdfBytes, nil
}

func newTemplatePDFBrowserContext(allocCtx context.Context) (context.Context, func(), error) {
	rootCtx, cancelRoot := chromedp.NewContext(allocCtx)
	if _, err := chromedp.Targets(rootCtx); err != nil {
		cancelRoot()
		return nil, nil, fmt.Errorf("连接 Chrome 调试端点失败: %w", err)
	}

	root := chromedp.FromContext(rootCtx)
	if root == nil || root.Browser == nil {
		cancelRoot()
		return nil, nil, errors.New("浏览器调试连接未初始化")
	}
	browserExecutor := cdp.WithExecutor(rootCtx, root.Browser)
	browserContextID, err := target.CreateBrowserContext().WithDisposeOnDetach(true).Do(browserExecutor)
	if err != nil {
		cancelRoot()
		return nil, nil, fmt.Errorf("创建隔离 Chrome 上下文失败: %w", err)
	}

	targetID, err := templatePDFCreateTargetParams(browserContextID).Do(browserExecutor)
	if err != nil {
		cleanupTemplatePDFBrowserContext(root.Browser, browserContextID)
		cancelRoot()
		return nil, nil, fmt.Errorf("创建 Chrome 打印页失败: %w", err)
	}

	browserCtx, cancelBrowser := chromedp.NewContext(rootCtx, chromedp.WithTargetID(targetID))
	cleanup := func() {
		cancelBrowser()
		cleanupTemplatePDFBrowserContext(root.Browser, browserContextID)
		cancelRoot()
	}
	return browserCtx, cleanup, nil
}

func templatePDFCreateTargetParams(browserContextID cdp.BrowserContextID) *target.CreateTargetParams {
	// Chrome 153 rejects the generated explicit newWindow:false form for remote CDP sessions.
	// Keep the isolated target in a new headless window until cdproto can omit that unset field again.
	return target.CreateTarget("about:blank").
		WithBrowserContextID(browserContextID).
		WithNewWindow(true)
}

func cleanupTemplatePDFBrowserContext(browser *chromedp.Browser, browserContextID cdp.BrowserContextID) {
	if browser == nil || browserContextID == "" {
		return
	}
	cleanupCtx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	_ = target.DisposeBrowserContext(browserContextID).Do(cdp.WithExecutor(cleanupCtx, browser))
}

func installTemplatePDFNetworkGuard(ctx context.Context) {
	chromedp.ListenTarget(ctx, func(event any) {
		paused, ok := event.(*fetch.EventRequestPaused)
		if !ok || paused == nil || paused.Request == nil {
			return
		}
		go func() {
			_ = chromedp.Run(ctx, chromedp.ActionFunc(func(actionCtx context.Context) error {
				if templatePDFNetworkURLAllowed(paused.Request.URL) {
					return fetch.ContinueRequest(paused.RequestID).Do(actionCtx)
				}
				return fetch.FailRequest(paused.RequestID, network.ErrorReasonBlockedByClient).Do(actionCtx)
			}))
		}()
	})
}

func templatePDFNetworkURLAllowed(rawURL string) bool {
	value := strings.ToLower(strings.TrimSpace(rawURL))
	return value == "about:blank" || strings.HasPrefix(value, "data:")
}

func newTemplatePDFChromeManager(launch templatePDFChromeLauncher) *templatePDFChromeManager {
	if launch == nil {
		launch = launchTemplatePDFChrome
	}
	lifetime, stop := context.WithCancel(context.Background())
	return &templatePDFChromeManager{launch: launch, lifetime: lifetime, stop: stop}
}

func (m *templatePDFChromeManager) Shutdown() {
	if m == nil {
		return
	}
	// Cancel before taking the mutex so a browser still starting cannot delay shutdown.
	m.stop()
	m.Close()
}

func (m *templatePDFChromeManager) Close() {
	if m == nil {
		return
	}

	m.mu.Lock()
	runtime := m.runtime
	m.runtime = nil
	m.wsURL = ""
	m.mu.Unlock()

	if runtime != nil {
		runtime.Close()
	}
}

func (m *templatePDFChromeManager) Acquire(ctx context.Context, chromeExecPath string) (*templatePDFChromeRuntime, string, error) {
	if m == nil {
		return launchTemplatePDFChrome(ctx, chromeExecPath)
	}

	m.mu.Lock()
	defer m.mu.Unlock()
	if m.lifetime.Err() != nil {
		return nil, "", errTemplatePDFChromeStopped
	}
	if err := ctx.Err(); err != nil {
		return nil, "", err
	}

	if m.runtime != nil && !m.runtime.Exited() && strings.TrimSpace(m.wsURL) != "" {
		return m.runtime, m.wsURL, nil
	}
	if m.runtime != nil {
		m.runtime.Close()
		m.runtime = nil
		m.wsURL = ""
	}

	launchCtx, cancel := context.WithCancel(ctx)
	stop := context.AfterFunc(m.lifetime, cancel)
	defer stop()
	defer cancel()
	runtime, wsURL, err := m.launch(launchCtx, chromeExecPath)
	if err != nil {
		return nil, "", err
	}
	if m.lifetime.Err() != nil {
		runtime.Close()
		return nil, "", errTemplatePDFChromeStopped
	}
	m.runtime = runtime
	m.wsURL = wsURL
	sharedRuntimeMetricCounters.pdfChromeStarts.Add(1)
	return runtime, wsURL, nil
}

func launchTemplatePDFChrome(ctx context.Context, chromeExecPath string) (*templatePDFChromeRuntime, string, error) {
	debugPort, err := reserveTemplatePDFChromePort()
	if err != nil {
		return nil, "", fmt.Errorf("分配 Chrome 调试端口失败: %w", err)
	}

	userDataDir, err := os.MkdirTemp("", "template-pdf-chrome-*")
	if err != nil {
		return nil, "", fmt.Errorf("创建 Chrome 临时目录失败: %w", err)
	}

	args := templatePDFChromeArgs(
		userDataDir,
		debugPort,
		allowTemplatePDFLocalNoSandbox(
			os.Getenv(templatePDFLocalNoSandboxEnv),
			os.Geteuid(),
			runtime.GOOS,
		),
	)

	cmd := exec.Command(chromeExecPath, args...)
	cmd.WaitDelay = templatePDFShutdownWaitTimeout
	cmd.Stdout = io.Discard
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	ownership, err := prepareTemplatePDFChromeProcess(cmd)
	if err != nil {
		_ = os.RemoveAll(userDataDir)
		return nil, "", fmt.Errorf("创建 Chrome 生命周期管道失败: %w", err)
	}

	if err := cmd.Start(); err != nil {
		ownership.Close()
		_ = os.RemoveAll(userDataDir)
		return nil, "", fmt.Errorf("启动 Chrome 进程失败: %w", err)
	}

	runtime := &templatePDFChromeRuntime{
		cmd:         cmd,
		ownership:   ownership,
		exited:      make(chan struct{}),
		userDataDir: userDataDir,
	}
	ownership.Started()
	go func() {
		runtime.setWaitErr(cmd.Wait())
		// Reap helpers immediately while the owned process group still identifies this launch.
		_ = killTemplatePDFChromeProcess(cmd)
		ownership.Close()
		_ = os.RemoveAll(userDataDir)
		close(runtime.exited)
	}()

	wsURL, err := waitTemplatePDFChromeWSURL(ctx, debugPort, runtime.exited, runtime, &stderr)
	if err != nil {
		runtime.Close()
		return nil, "", err
	}
	return runtime, wsURL, nil
}

func templatePDFChromeArgs(userDataDir string, debugPort int, allowLocalNoSandbox bool) []string {
	args := []string{
		"--headless",
		"--disable-gpu",
		"--hide-scrollbars",
		"--mute-audio",
		"--disable-background-networking",
		"--disable-component-update",
		"--disable-default-apps",
		"--disable-extensions",
		"--disable-sync",
		"--metrics-recording-only",
		"--no-first-run",
	}
	if allowLocalNoSandbox {
		args = append(args, "--no-sandbox")
	}
	return append(args,
		"--remote-debugging-address=127.0.0.1",
		fmt.Sprintf("--remote-debugging-port=%d", debugPort),
		fmt.Sprintf("--user-data-dir=%s", userDataDir),
		"about:blank",
	)
}

func allowTemplatePDFLocalNoSandbox(raw string, effectiveUID int, goos string) bool {
	return strings.TrimSpace(raw) == "1" && effectiveUID == 0 && strings.EqualFold(strings.TrimSpace(goos), "linux")
}

func (r *templatePDFChromeRuntime) Close() {
	if r == nil {
		return
	}
	r.closeOnce.Do(func() {
		r.ownership.Disconnect()
		if !r.waitForExit(templatePDFShutdownWaitTimeout) {
			_ = killTemplatePDFChromeProcess(r.cmd)
			r.waitForExit(templatePDFShutdownWaitTimeout)
		}
		if r.Exited() {
			r.ownership.Close()
			if r.userDataDir != "" {
				_ = os.RemoveAll(r.userDataDir)
			}
		}
	})
}

func (r *templatePDFChromeRuntime) waitForExit(timeout time.Duration) bool {
	if r.Exited() {
		return true
	}
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	select {
	case <-r.exited:
		return true
	case <-timer.C:
		return false
	}
}

func (r *templatePDFChromeRuntime) setWaitErr(err error) {
	if r == nil {
		return
	}
	r.waitErrMu.Lock()
	r.waitErr = err
	r.waitErrMu.Unlock()
}

func (r *templatePDFChromeRuntime) WaitErr() error {
	if r == nil {
		return nil
	}
	r.waitErrMu.Lock()
	defer r.waitErrMu.Unlock()
	return r.waitErr
}

func (r *templatePDFChromeRuntime) Exited() bool {
	if r == nil || r.exited == nil {
		return true
	}
	select {
	case <-r.exited:
		return true
	default:
		return false
	}
}

func reserveTemplatePDFChromePort() (int, error) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return 0, err
	}
	defer func() {
		_ = ln.Close()
	}()
	tcpAddr, ok := ln.Addr().(*net.TCPAddr)
	if !ok || tcpAddr.Port <= 0 {
		return 0, errors.New("无效端口")
	}
	return tcpAddr.Port, nil
}

func waitTemplatePDFChromeWSURL(
	ctx context.Context,
	debugPort int,
	exited <-chan struct{},
	runtime *templatePDFChromeRuntime,
	stderr *bytes.Buffer,
) (string, error) {
	client := &stdhttp.Client{Timeout: 800 * time.Millisecond}
	endpoint := fmt.Sprintf("http://127.0.0.1:%d/json/version", debugPort)
	ticker := time.NewTicker(150 * time.Millisecond)
	defer ticker.Stop()

	for {
		wsURL, err := fetchTemplatePDFChromeWebSocketURL(client, endpoint)
		if err == nil {
			return wsURL, nil
		}

		select {
		case <-exited:
			detail := strings.TrimSpace(stderr.String())
			if detail == "" {
				detail = "无 stderr 输出"
			}
			waitErr := runtime.WaitErr()
			if waitErr != nil {
				return "", fmt.Errorf("chrome failed to start: %v; stderr=%s", waitErr, detail)
			}
			return "", fmt.Errorf("chrome failed to start: 进程提前退出; stderr=%s", detail)
		case <-ctx.Done():
			return "", ctx.Err()
		case <-ticker.C:
		}
	}
}

func fetchTemplatePDFChromeWebSocketURL(client *stdhttp.Client, endpoint string) (string, error) {
	if client == nil {
		return "", errors.New("http client 为空")
	}

	resp, err := client.Get(endpoint)
	if err != nil {
		return "", err
	}
	defer func() {
		_ = resp.Body.Close()
	}()

	if resp.StatusCode != stdhttp.StatusOK {
		return "", fmt.Errorf("调试接口状态异常: %d", resp.StatusCode)
	}

	var payload struct {
		WebSocketDebuggerURL string `json:"webSocketDebuggerUrl"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return "", err
	}
	wsURL := strings.TrimSpace(payload.WebSocketDebuggerURL)
	if wsURL == "" {
		return "", errors.New("调试接口未返回 websocket 地址")
	}
	return wsURL, nil
}

func resolveTemplatePDFChromeExecPath(rawEnv string, lookPath func(file string) (string, error)) (string, error) {
	homeDir, _ := os.UserHomeDir()
	return resolveTemplatePDFChromeExecPathForPlatform(rawEnv, lookPath, runtime.GOOS, runtime.GOARCH, homeDir)
}

func resolveTemplatePDFChromeExecPathForPlatform(rawEnv string, lookPath func(file string) (string, error), goos, goarch, homeDir string) (string, error) {
	if lookPath == nil {
		return "", errors.New("浏览器路径解析器未初始化")
	}

	if customPath := strings.TrimSpace(rawEnv); customPath != "" {
		resolved, err := lookPath(customPath)
		if err != nil {
			return "", fmt.Errorf("ERP_PDF_CHROME_PATH 无效: %w", err)
		}
		return resolved, nil
	}

	if goos == "darwin" {
		if resolved, err := resolveTemplatePDFPlaywrightHeadlessExecPath(homeDir, goarch); err == nil {
			return resolved, nil
		}
	}

	for _, candidate := range templatePDFChromeExecCandidates(goos) {
		resolved, err := lookPath(candidate)
		if err == nil && strings.TrimSpace(resolved) != "" {
			return resolved, nil
		}
	}

	// 本地开发兜底：复用 Playwright 已下载的 Linux Chromium，避免要求每台机器额外配置 ERP_PDF_CHROME_PATH。
	if resolved, err := resolveTemplatePDFPlaywrightChromeExecPathAt(homeDir); err == nil {
		return resolved, nil
	}

	return "", errors.New("未找到 Chrome/Chromium 可执行文件，请安装 Google Chrome/Chromium 或设置 ERP_PDF_CHROME_PATH")
}

func templatePDFChromeExecCandidates(goos string) []string {
	baseCandidates := []string{
		"google-chrome",
		"google-chrome-stable",
		"chromium-browser",
		"chromium",
		"chrome",
	}

	switch strings.ToLower(strings.TrimSpace(goos)) {
	case "darwin":
		return append([]string{
			"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
			"/Applications/Chromium.app/Contents/MacOS/Chromium",
		}, baseCandidates...)
	case "windows":
		return append([]string{
			"chrome.exe",
			`C:\Program Files\Google\Chrome\Application\chrome.exe`,
			`C:\Program Files (x86)\Google\Chrome\Application\chrome.exe`,
		}, baseCandidates...)
	default:
		return baseCandidates
	}
}

func resolveTemplatePDFPlaywrightChromeExecPath() (string, error) {
	homeDir, err := os.UserHomeDir()
	if err != nil || strings.TrimSpace(homeDir) == "" {
		return "", errors.New("用户目录不可用")
	}

	return resolveTemplatePDFPlaywrightChromeExecPathAt(homeDir)
}

func resolveTemplatePDFPlaywrightHeadlessExecPath(homeDir, goarch string) (string, error) {
	if strings.TrimSpace(homeDir) == "" {
		return "", errors.New("用户目录不可用")
	}
	arch := "x64"
	if goarch == "arm64" {
		arch = "arm64"
	} else if goarch != "amd64" {
		return "", errors.New("不支持的 macOS 架构")
	}
	pattern := filepath.Join(homeDir, "Library", "Caches", "ms-playwright", "chromium_headless_shell-*", "chrome-headless-shell-mac-"+arch, "chrome-headless-shell")
	matches, err := filepath.Glob(pattern)
	if err != nil {
		return "", err
	}
	selected, revision := "", -1
	for _, candidate := range matches {
		name := filepath.Base(filepath.Dir(filepath.Dir(candidate)))
		current, parseErr := strconv.Atoi(strings.TrimPrefix(name, "chromium_headless_shell-"))
		info, statErr := os.Stat(candidate)
		if parseErr == nil && current > revision && statErr == nil && !info.IsDir() && info.Mode().Perm()&0111 != 0 {
			selected, revision = candidate, current
		}
	}
	if selected == "" {
		return "", errors.New("未找到 Playwright Chrome Headless Shell")
	}
	return selected, nil
}

func resolveTemplatePDFPlaywrightChromeExecPathAt(homeDir string) (string, error) {
	if strings.TrimSpace(homeDir) == "" {
		return "", errors.New("用户目录不可用")
	}
	pattern := filepath.Join(homeDir, ".cache", "ms-playwright", "chromium-*", "chrome-linux64", "chrome")
	matches, err := filepath.Glob(pattern)
	if err != nil {
		return "", err
	}
	for idx := len(matches) - 1; idx >= 0; idx-- {
		candidate := matches[idx]
		info, statErr := os.Stat(candidate)
		if statErr == nil && !info.IsDir() && info.Mode().Perm()&0111 != 0 {
			return candidate, nil
		}
	}
	return "", errors.New("未找到 Playwright Chromium")
}

func buildRenderPDFFilename(rawName string, title string) string {
	name := strings.TrimSpace(rawName)
	if strings.EqualFold(filepathExt(name), ".pdf") {
		name = strings.TrimSpace(name[:len(name)-4])
	}
	if name == "" {
		name = strings.TrimSpace(title)
	}

	name = sanitizeFilenameToken(name)
	if name == "" {
		name = "template_preview"
	}
	if len(name) > 64 {
		name = name[:64]
	}
	return name + ".pdf"
}

func sanitizeFilenameToken(raw string) string {
	var b strings.Builder
	b.Grow(len(raw))

	lastUnderscore := false
	for _, ch := range raw {
		switch {
		case ch >= 'a' && ch <= 'z', ch >= 'A' && ch <= 'Z', ch >= '0' && ch <= '9':
			b.WriteRune(ch)
			lastUnderscore = false
		case ch == '-' || ch == '_':
			b.WriteRune(ch)
			lastUnderscore = false
		case ch == ' ' || ch == '.':
			if !lastUnderscore {
				b.WriteByte('_')
				lastUnderscore = true
			}
		}
	}

	return strings.Trim(b.String(), "_-")
}

func filepathExt(name string) string {
	trimmed := strings.TrimSpace(name)
	lastDot := strings.LastIndex(trimmed, ".")
	if lastDot < 0 {
		return ""
	}
	return trimmed[lastDot:]
}

func writeJSON(w stdhttp.ResponseWriter, status int, payload map[string]any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
