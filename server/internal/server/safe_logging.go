package server

import (
	"context"
	"fmt"
	"time"

	v1 "server/api/jsonrpc/v1"
	pkglogger "server/pkg/logger"

	kratoserrors "github.com/go-kratos/kratos/v2/errors"
	"github.com/go-kratos/kratos/v2/log"
	"github.com/go-kratos/kratos/v2/middleware"
	"github.com/go-kratos/kratos/v2/transport"
)

// safeServerLogging keeps transport evidence without serializing request bodies.
// JSON-RPC params can contain passwords, verification codes, tokens or customer data.
func safeServerLogging(logger log.Logger) middleware.Middleware {
	return func(handler middleware.Handler) middleware.Handler {
		return func(ctx context.Context, req any) (reply any, err error) {
			rpcReq, ok := req.(*v1.PostJsonrpcRequest)
			if !ok {
				return handler(ctx, req)
			}
			start := time.Now()
			kind := ""
			operation := ""
			if info, ok := transport.FromServerContext(ctx); ok {
				kind = info.Kind().String()
				operation = info.Operation()
			}

			reply, err = handler(ctx, req)
			var code int32
			reason := ""
			if serviceErr := kratoserrors.FromError(err); serviceErr != nil {
				code = serviceErr.Code
				reason = serviceErr.Reason
			}
			level := log.LevelInfo
			route, method := rpcTraceOperation(rpcReq, reply)
			fields := []any{
				"msg", "request completed",
				"kind", "server",
				"component", kind,
				"operation", operation,
				"request", fmt.Sprintf("jsonrpc.post url=%s method=%s id=%s", route, method, safeRequestID(rpcReq.GetId())),
				"rpc.service", route, "rpc.method", method,
				"code", code,
				"reason", reason,
				"latency", time.Since(start).Seconds(),
			}
			response, _ := reply.(*v1.PostJsonrpcReply)
			outcome := requestOutcome(req, reply, err)
			switch outcome {
			case "canceled":
				level = log.LevelInfo
			case "error":
				level = log.LevelError
			case "rejected":
				level = log.LevelWarn
			}
			fields = append(fields, "outcome", outcome)
			failed := outcome == "error"
			if result := response.GetResult(); result != nil {
				fields = append(fields, "rpc_result_code", result.GetCode())
			}
			sharedRuntimeMetricCounters.observeRPC(time.Since(start), failed)
			fields = append(fields, pkglogger.RequestObservationFields(ctx)...)
			log.NewHelper(log.WithContext(ctx, logger)).Log(level, fields...)
			if state, ok := ctx.Value(rpcCompletionKey{}).(*rpcCompletionState); ok {
				state.recorded = true
			}
			return reply, err
		}
	}
}
