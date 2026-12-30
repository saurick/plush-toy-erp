package biz

import "context"

// IsRequestCancellation requires both an abandoned request and an exclusively
// canceled cause chain. A dependency failure must survive a concurrent cancel.
func IsRequestCancellation(ctx context.Context, err error) bool {
	return ctx != nil && ctx.Err() == context.Canceled && onlyContextCancellation(err, 0)
}

func onlyContextCancellation(err error, depth int) bool {
	if err == nil || depth >= 32 {
		return false
	}
	if err == context.Canceled {
		return true
	}
	switch wrapped := err.(type) {
	case interface{ Unwrap() error }:
		return onlyContextCancellation(wrapped.Unwrap(), depth+1)
	case interface{ Unwrap() []error }:
		causes := wrapped.Unwrap()
		if len(causes) == 0 {
			return false
		}
		for _, cause := range causes {
			if !onlyContextCancellation(cause, depth+1) {
				return false
			}
		}
		return true
	default:
		return false
	}
}
