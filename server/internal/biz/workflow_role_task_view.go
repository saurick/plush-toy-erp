package biz

import (
	"context"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	WorkflowRoleTaskViewTodo      = "todo"
	WorkflowRoleTaskViewHistory   = "history"
	WorkflowRoleTaskViewRisk      = "risk"
	WorkflowRoleTaskViewApproval  = "approval"
	WorkflowRoleTaskSortNewest    = "newest"
	WorkflowRoleTaskSortOldest    = "oldest"
	WorkflowRoleTaskSortDue       = "due"
	WorkflowRoleTaskSortCompleted = "completed"
)

func ValidWorkflowRoleTaskListOptions(viewKey, sortKey, statusKey string) bool {
	if viewKey == WorkflowRoleTaskViewHistory {
		return (sortKey == "" || sortKey == WorkflowRoleTaskSortCompleted) &&
			(statusKey == "" || statusKey == "done" || statusKey == "rejected" || statusKey == "withdrawn")
	}
	return (sortKey == "" || sortKey == WorkflowRoleTaskSortNewest || sortKey == WorkflowRoleTaskSortOldest || sortKey == WorkflowRoleTaskSortDue) &&
		(statusKey == "" || statusKey == "ready" || statusKey == "blocked")
}

func workflowCustomDateBounds(dateFrom, dateTo string) (*time.Time, *time.Time, error) {
	from, fromErr := time.ParseInLocation("2006-01-02", dateFrom, workflowCalendarZone)
	to, toErr := time.ParseInLocation("2006-01-02", dateTo, workflowCalendarZone)
	if fromErr != nil || toErr != nil || from.Format("2006-01-02") != dateFrom || to.Format("2006-01-02") != dateTo || from.After(to) {
		return nil, nil, ErrBadParam
	}
	before := to.AddDate(0, 0, 1)
	return &from, &before, nil
}

// History periods use whole business days. The cursor's snapshot fixes relative
// periods across pagination, including requests made after midnight.
func WorkflowRoleTaskHistoryDateBounds(period, dateFrom, dateTo string, snapshot time.Time) (*time.Time, *time.Time, error) {
	if period == "custom" {
		return workflowCustomDateBounds(dateFrom, dateTo)
	}
	if dateFrom != "" || dateTo != "" {
		return nil, nil, ErrBadParam
	}
	if period == "" {
		return nil, nil, nil
	}
	days := 0
	switch period {
	case "today":
		days = 1
	case "7d":
		days = 7
	case "30d":
		days = 30
	default:
		return nil, nil, ErrBadParam
	}
	if snapshot.IsZero() {
		return nil, nil, ErrBadParam
	}
	local := snapshot.In(workflowCalendarZone)
	today := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, workflowCalendarZone)
	from, before := today.AddDate(0, 0, 1-days), today.AddDate(0, 0, 1)
	return &from, &before, nil
}

type WorkflowRoleTaskViewQuery struct {
	Document   WorkflowTaskDocumentQuery
	Due        string
	SourceType string
	Calendar   *WorkflowTaskCalendarQuery
	WorkflowTaskDiscoveryFilter
	Keyword                  string
	SortKey                  string
	StatusKey                string
	CompletedFrom            *time.Time
	CompletedBefore          *time.Time
	BeforeTime               *time.Time
	ViewKey                  string
	RoleKey                  string
	Limit                    int
	BeforeID                 int
	IncludeCounts            bool
	VisibleAssigneeID        *int
	VisibilityScope          *WorkflowTaskVisibilityScope
	ApprovalVisibilityScopes []WorkflowApprovalVisibilityScope
	CrossRoleRiskAllowed     bool
	SnapshotAt               time.Time
	// ReviewRoleKeys is resolved by the server for super-admin reading only.
	ReviewRoleKeys []string
}

type WorkflowRoleTaskViewCounts struct {
	Ready     int
	Blocked   int
	Todo      int
	Done      int
	Rejected  int
	Withdrawn int
	History   int
	Total     int
	Approval  int
	Risk      int
	Overdue   int
}

// IsConserved validates the mutually exclusive task-status partition. Approval,
// risk and overdue are overlapping attention facets, so they are deliberately
// not added to Total; only overdue is required to be a subset of risk.
func (counts WorkflowRoleTaskViewCounts) IsConserved() bool {
	values := []int{
		counts.Ready,
		counts.Blocked,
		counts.Todo,
		counts.Done,
		counts.Rejected,
		counts.Withdrawn,
		counts.History,
		counts.Total,
		counts.Approval,
		counts.Risk,
		counts.Overdue,
	}
	for _, value := range values {
		if value < 0 {
			return false
		}
	}
	return counts.Todo == counts.Ready+counts.Blocked &&
		counts.History == counts.Done+counts.Rejected+counts.Withdrawn &&
		counts.Total == counts.Todo+counts.History &&
		counts.Overdue <= counts.Risk
}

func (counts WorkflowRoleTaskViewCounts) ViewTotal(viewKey string) (int, bool) {
	switch strings.TrimSpace(viewKey) {
	case WorkflowRoleTaskViewTodo:
		return counts.Todo, true
	case WorkflowRoleTaskViewHistory:
		return counts.History, true
	case WorkflowRoleTaskViewRisk:
		return counts.Risk, true
	case WorkflowRoleTaskViewApproval:
		return counts.Approval, true
	default:
		return 0, false
	}
}

type WorkflowRoleTaskViewPage struct {
	Document     *WorkflowTaskDocumentPage
	Calendar     *WorkflowTaskCalendar
	Items        []*WorkflowTask
	NextID       int
	NextTime     *time.Time
	HasMore      bool
	SnapshotAt   time.Time
	Counts       *WorkflowRoleTaskViewCounts
	StatusCounts map[string]int
}

type WorkflowRoleTaskViewRepo interface {
	ListWorkflowRoleTaskView(context.Context, WorkflowRoleTaskViewQuery) (*WorkflowRoleTaskViewPage, error)
}

func (uc *WorkflowUsecase) ListRoleTaskView(ctx context.Context, query WorkflowRoleTaskViewQuery) (*WorkflowRoleTaskViewPage, error) {
	if !query.Document.Valid() || (query.Document.View != "" && (query.Calendar != nil || query.BeforeID != 0)) {
		return nil, ErrBadParam
	}
	if query.Calendar != nil {
		if _, _, err := query.Calendar.Bounds(); err != nil || query.ViewKey != WorkflowRoleTaskViewTodo || query.BeforeID != 0 {
			return nil, ErrBadParam
		}
	}
	if !ValidWorkflowTaskDiscoveryFilter(query.WorkflowTaskDiscoveryFilter) {
		return nil, ErrBadParam
	}
	if uc == nil || uc.repo == nil {
		return nil, ErrBadParam
	}
	repo, ok := uc.repo.(WorkflowRoleTaskViewRepo)
	if !ok {
		return nil, ErrBadParam
	}
	query.Keyword = strings.TrimSpace(query.Keyword)
	if utf8.RuneCountInString(query.Keyword) > 100 {
		return nil, ErrBadParam
	}
	query.ViewKey = strings.TrimSpace(query.ViewKey)
	query.RoleKey = NormalizeRoleKey(query.RoleKey)
	query.ReviewRoleKeys = NormalizeAdminRoleKeys(query.ReviewRoleKeys)
	if query.RoleKey == MobileAllRolesKey && len(query.ReviewRoleKeys) == 0 {
		return nil, ErrForbidden
	}
	for _, roleKey := range query.ReviewRoleKeys {
		if MobileRoleAccessPermission(roleKey) == "" || (query.RoleKey != MobileAllRolesKey && query.RoleKey != roleKey) {
			return nil, ErrBadParam
		}
	}
	query.VisibilityScope = NormalizeWorkflowTaskVisibilityScope(query.VisibilityScope)
	query.ApprovalVisibilityScopes = NormalizeWorkflowApprovalVisibilityScopes(query.ApprovalVisibilityScopes)
	if query.RoleKey == "" || query.BeforeID < 0 ||
		!ValidWorkflowRoleTaskListOptions(query.ViewKey, query.SortKey, query.StatusKey) ||
		!ValidWorkflowTaskListFilters(query.Due, query.SourceType) ||
		(query.ViewKey != WorkflowRoleTaskViewHistory && (query.CompletedFrom != nil || query.CompletedBefore != nil)) ||
		(query.CompletedFrom != nil && query.CompletedBefore != nil && !query.CompletedFrom.Before(*query.CompletedBefore)) ||
		(query.BeforeID > 0 && (query.SortKey == WorkflowRoleTaskSortNewest || query.SortKey == WorkflowRoleTaskSortOldest) && query.BeforeTime == nil) {
		return nil, ErrBadParam
	}
	if query.BeforeID > 0 {
		query.IncludeCounts = false
	}
	switch query.ViewKey {
	case WorkflowRoleTaskViewTodo, WorkflowRoleTaskViewHistory, WorkflowRoleTaskViewRisk, WorkflowRoleTaskViewApproval:
	default:
		return nil, ErrBadParam
	}
	if query.Limit <= 0 {
		query.Limit = 50
	}
	if query.Limit > 100 {
		query.Limit = 100
	}
	if query.SnapshotAt.IsZero() {
		query.SnapshotAt = time.Now()
	}
	query.SnapshotAt = time.Unix(query.SnapshotAt.Unix(), 0).UTC()
	return repo.ListWorkflowRoleTaskView(ctx, query)
}
