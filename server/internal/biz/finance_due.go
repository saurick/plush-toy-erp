package biz

import "time"

type FinanceDueCounts struct {
	Total       int `json:"total"`
	Overdue     int `json:"overdue"`
	DueSoon     int `json:"dueSoon"`
	Unknown     int `json:"unknown"`
	Unscheduled int `json:"unscheduled"`
	Settled     int `json:"settled"`
}

func (c *FinanceDueCounts) Classify(status string, paid bool, due *time.Time, now time.Time) (string, int) {
	c.Total++
	if status == OperationalFactStatusCancelled {
		return "cancelled", 6
	}
	if status == OperationalFactStatusSettled || paid {
		c.Settled++
		return "settled", 5
	}
	if status == OperationalFactStatusDraft {
		return "draft", 4
	}
	if due == nil {
		c.Unscheduled++
		return "unscheduled", 2
	}
	today := now.In(financeBusinessLocation)
	if due.In(financeBusinessLocation).Format(time.DateOnly) < today.Format(time.DateOnly) {
		c.Overdue++
		return "overdue", 0
	}
	if due.In(financeBusinessLocation).Format(time.DateOnly) <= today.AddDate(0, 0, 7).Format(time.DateOnly) {
		c.DueSoon++
		return "dueSoon", 1
	}
	return "open", 3
}
