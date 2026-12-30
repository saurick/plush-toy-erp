package biz

import (
	"testing"
	"time"
)

func TestFinanceDueIntervals(t *testing.T) {
	today := time.Date(2026, 12, 30, 0, 0, 0, 0, financeBusinessLocation)
	var counts FinanceDueCounts
	for day, want := range map[int]string{-1: "overdue", 0: "dueSoon", 7: "dueSoon", 8: "open"} {
		d := today.AddDate(0, 0, day)
		if got, _ := counts.Classify(OperationalFactStatusPosted, false, &d, today); got != want {
			t.Fatalf("%d: %s", day, got)
		}
	}
	counts.Classify(OperationalFactStatusPosted, true, nil, today)
	counts.Classify(OperationalFactStatusPosted, false, nil, today)
	if counts.Total != 6 || counts.DueSoon != 2 || counts.Settled != 1 || counts.Unscheduled != 1 {
		t.Fatal(counts)
	}
}
