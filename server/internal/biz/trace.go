package biz

import (
	"context"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/trace"
)

func startBusinessTrace(ctx context.Context, operation string) (context.Context, trace.Span) {
	return otel.Tracer("biz.operations").Start(ctx, operation)
}

// Defer directly with the named return error. A panic must reach the existing
// recovery middleware, without being recorded as success or exposing its value.
func endBusinessTrace(span trace.Span, result *error, dependencyErrors ...*error) {
	recovered := recover()
	ok := recovered == nil && *result == nil
	for _, dependencyErr := range dependencyErrors {
		ok = ok && *dependencyErr == nil
	}
	span.SetAttributes(attribute.Bool("business.success", ok))
	if ok {
		span.SetStatus(codes.Ok, "")
	} else {
		span.SetStatus(codes.Error, "business operation failed")
	}
	span.End()
	if recovered != nil {
		panic(recovered)
	}
}
