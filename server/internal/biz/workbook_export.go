package biz

import (
	"context"
	"errors"
	"time"
)

const (
	WorkbookExportMaxRows     = 5000
	WorkbookExportMaxBytes    = 8 << 20
	WorkbookExportConcurrency = 2
	WorkbookExportTimeout     = 10 * time.Second
)

var (
	ErrWorkbookExportLimit   = errors.New("workbook export exceeds its result budget")
	ErrWorkbookExportBusy    = errors.New("workbook export read slots are occupied")
	ErrWorkbookExportTimeout = errors.New("workbook export read timed out")
)

// 每个领域独立限流，名额覆盖快照读取、响应准备和审计。
func beginWorkbookExport(ctx context.Context, slots chan struct{}) (context.Context, func(), error) {
	if err := ctx.Err(); err != nil {
		return ctx, nil, err
	}
	select {
	case slots <- struct{}{}:
		ctx, cancel := context.WithTimeout(ctx, WorkbookExportTimeout)
		return ctx, func() { cancel(); <-slots }, nil
	default:
		return ctx, nil, ErrWorkbookExportBusy
	}
}
