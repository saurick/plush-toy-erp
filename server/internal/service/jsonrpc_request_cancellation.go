package service

import (
	"context"

	v1 "server/api/jsonrpc/v1"
	"server/internal/biz"
	"server/internal/errcode"
)

// 只有请求本身已取消且错误链仅包含取消时，才从系统故障中分离。
// 该结果不承诺写入回滚；客户端仍须通过正式查询核对业务结果。
func canceledRequestResult(ctx context.Context, err error) *v1.JsonrpcResult {
	if !biz.IsRequestCancellation(ctx, err) {
		return nil
	}
	return &v1.JsonrpcResult{Code: errcode.RequestCanceled.Code, Message: errcode.RequestCanceled.Message}
}
