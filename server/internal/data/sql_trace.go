package data

import (
	"context"

	"github.com/XSAM/otelsql"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/trace"
)

func postgresTraceOptions() []otelsql.Option {
	return []otelsql.Option{
		otelsql.WithSpanOptions(postgresSQLSpanOptions()),
		otelsql.WithTracerProvider(sqlTraceProvider{otel.GetTracerProvider()}),
	}
}

// otelsql's RecordError filter also suppresses SetStatus. Discard only the raw
// exception event at the driver boundary, preserving timing, status and context.
type sqlTraceProvider struct{ trace.TracerProvider }
type sqlTracer struct{ trace.Tracer }
type sqlSpan struct{ trace.Span }

func (p sqlTraceProvider) Tracer(name string, opts ...trace.TracerOption) trace.Tracer {
	return sqlTracer{p.TracerProvider.Tracer(name, opts...)}
}

func (t sqlTracer) Start(ctx context.Context, name string, opts ...trace.SpanStartOption) (context.Context, trace.Span) {
	ctx, span := t.Tracer.Start(ctx, name, opts...)
	return ctx, sqlSpan{span}
}

func (sqlSpan) RecordError(error, ...trace.EventOption) {}
