// Package productionplan defines the durable approval record shared by the order and its receipts.
package productionplan

// ProductionPlanReview is the frozen input of a decision on one released line.
// Quantities use decimal strings to survive order receipts and exact replay.
type ProductionPlanReview struct {
	ItemID            int                `json:"item_id"`
	ApplicantID       int                `json:"applicant_id"`
	SubmittedAt       int64              `json:"submitted_at"`
	Reason            string             `json:"reason"`
	ReviewVersion     int                `json:"review_version"`
	OldQuantity       string             `json:"old_quantity"`
	TargetQuantity    string             `json:"target_quantity"`
	CommittedQuantity string             `json:"committed_quantity"`
	CompletedQuantity string             `json:"completed_quantity"`
	RemainingQuantity string             `json:"remaining_quantity"`
	RequirementID     int                `json:"requirement_id,omitempty"`
	ReplacementID     int                `json:"replacement_id,omitempty"`
	ReplacementName   string             `json:"replacement_name,omitempty"`
	Materials         []ReviewedMaterial `json:"materials"`
	Basis             string             `json:"basis"`
	Decision          string             `json:"decision,omitempty"`
	DecisionBy        int                `json:"decision_by,omitempty"`
	DecidedAt         int64              `json:"decided_at,omitempty"`
	DecisionNote      string             `json:"decision_note,omitempty"`
}

type ReviewedMaterial struct {
	RequirementID int     `json:"requirement_id"`
	MaterialID    int     `json:"material_id"`
	MaterialName  string  `json:"material_name"`
	UnitName      string  `json:"unit_name"`
	Ordered       *string `json:"ordered"`
	Issued        string  `json:"issued"`
	Reserved      string  `json:"reserved"`
	Required      string  `json:"required"`
	Remaining     string  `json:"remaining"`
}
