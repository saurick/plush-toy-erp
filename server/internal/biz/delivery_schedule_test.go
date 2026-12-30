package biz

import (
	"testing"
	"time"
)

func TestDeliveryScheduleConfigAndDwell(t *testing.T) {
	s, err := DeliveryScheduleFromSnapshot(map[string]any{"deliveryMilestones": map[string]any{"production": 7, "warningHours": 4, "blockedHours": 9}})
	if err != nil || s.LeadDays["production"] != 7 {
		t.Fatal(err)
	}
	now := time.Now()
	for hours, level := range map[int]string{0: "normal", 4: "warning", 8: "warning", 9: "blocked"} {
		d := s.Dwell(now, now.Add(-time.Duration(hours)*time.Hour))
		if d.Level != level || d.Hours == nil || *d.Hours != hours {
			t.Fatal(d)
		}
	}
	if s.Dwell(now, time.Time{}).Hours != nil || s.Dwell(now, now.Add(time.Minute)).Hours != nil {
		t.Fatal("unknown dwell")
	}
	for _, bad := range []any{nil, map[string]any{"missing": 5}, map[string]any{"quality_inbound": 8}, map[string]any{"warningHours": 75}, map[string]any{"shipment": 2}, map[string]any{"finance": 1}} {
		if _, err := DeliveryScheduleFromSnapshot(map[string]any{"deliveryMilestones": bad}); err == nil {
			t.Fatalf("accepted %v", bad)
		}
	}
}
