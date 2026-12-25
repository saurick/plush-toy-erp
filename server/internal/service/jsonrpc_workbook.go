package service

import (
	"context"
	"encoding/json"
	"errors"

	v1 "server/api/jsonrpc/v1"
	"server/internal/biz"
	"server/internal/errcode"
)

func (d *jsonrpcDispatcher) workbookResult(ctx context.Context, data map[string]any, action string, id, count int, mapError func(context.Context, error) *v1.JsonrpcResult) *v1.JsonrpcResult {
	payload, err := json.Marshal(data)
	if err != nil {
		return mapError(ctx, err)
	}
	if len(payload) > biz.WorkbookExportMaxBytes {
		return mapError(ctx, biz.ErrWorkbookExportLimit)
	}
	result := &v1.JsonrpcResult{Code: errcode.OK.Code, Message: errcode.OK.Message, Data: newDataStruct(data)}
	if result.Data == nil {
		return mapError(ctx, errors.New("invalid workbook response"))
	}
	if err := ctx.Err(); err != nil {
		return mapError(ctx, err)
	}
	if res := d.auditSensitiveRead(ctx, action, id, count); res != nil {
		return res
	}
	return result
}

func workbookError(err error, limit errcode.Definition) *v1.JsonrpcResult {
	definition := errcode.Definition{}
	switch {
	case errors.Is(err, biz.ErrWorkbookExportLimit):
		definition = limit
	case errors.Is(err, biz.ErrWorkbookExportBusy):
		definition = errcode.SalesOrderExportBusy
	case errors.Is(err, biz.ErrWorkbookExportTimeout), errors.Is(err, context.DeadlineExceeded):
		definition = errcode.SalesOrderExportTimeout
	default:
		return nil
	}
	return &v1.JsonrpcResult{Code: definition.Code, Message: definition.Message}
}
