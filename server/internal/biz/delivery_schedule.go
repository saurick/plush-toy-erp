package biz

import (
	"context"
	"encoding/json"
	"errors"
	"time"
)

type DeliverySchedule struct {
	LeadDays                   map[string]int
	WarningHours, BlockedHours int
}

func DeliveryScheduleFromSnapshot(snapshot map[string]any) (DeliverySchedule, error) {
	s := DeliverySchedule{map[string]int{"sales_order": 21, "procurement": 14, "production": 5, "quality_inbound": 2, "shipment": 0, "finance": -7}, 24, 72}
	raw, ok := snapshot["deliveryMilestones"]
	if !ok {
		return s, nil
	}
	data, err := json.Marshal(raw)
	var values map[string]*int
	if err != nil || json.Unmarshal(data, &values) != nil || len(values) == 0 {
		return s, ErrBadParam
	}
	for key, n := range values {
		if n == nil {
			return s, ErrBadParam
		}
		switch key {
		case "warningHours":
			s.WarningHours = *n
		case "blockedHours":
			s.BlockedHours = *n
		default:
			if _, ok := s.LeadDays[key]; !ok || *n > 365 || *n < -365 {
				return s, ErrBadParam
			}
			s.LeadDays[key] = *n
		}
	}
	if s.WarningHours < 1 || s.BlockedHours <= s.WarningHours || s.BlockedHours > 8760 || s.LeadDays["shipment"] != 0 {
		return s, ErrBadParam
	}
	last := 365
	for _, k := range []string{"sales_order", "procurement", "production", "quality_inbound", "shipment", "finance"} {
		if s.LeadDays[k] > last {
			return s, ErrBadParam
		}
		last = s.LeadDays[k]
	}
	return s, nil
}

func (uc *CustomerConfigUsecase) ProgressSchedule(ctx context.Context, key string) (DeliverySchedule, error) {
	if uc == nil {
		return DeliveryScheduleFromSnapshot(nil)
	}
	rev, err := uc.repo.GetActiveCustomerConfigRevision(ctx, key)
	if errors.Is(err, ErrCustomerConfigNotFound) {
		return DeliveryScheduleFromSnapshot(nil)
	}
	if err != nil {
		return DeliverySchedule{}, err
	}
	if rev == nil {
		return DeliverySchedule{}, ErrCustomerConfigActiveRevisionRequired
	}
	return DeliveryScheduleFromSnapshot(rev.CompiledSnapshot)
}

func (s DeliverySchedule) Effective() DeliverySchedule {
	if s.LeadDays == nil {
		s, _ = DeliveryScheduleFromSnapshot(nil)
	}
	return s
}

type ProgressDwell struct {
	Hours *int   `json:"dwell_hours,omitempty"`
	Level string `json:"dwell_level,omitempty"`
}

func (s DeliverySchedule) Dwell(now, entered time.Time) ProgressDwell {
	if entered.IsZero() || now.Before(entered) {
		return ProgressDwell{}
	}
	s = s.Effective()
	n := int(now.Sub(entered) / time.Hour)
	level := "normal"
	if n >= s.BlockedHours {
		level = "blocked"
	} else if n >= s.WarningHours {
		level = "warning"
	}
	return ProgressDwell{&n, level}
}
