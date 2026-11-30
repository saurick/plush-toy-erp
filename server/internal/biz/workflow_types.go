package biz

import (
	"context"
	"errors"
	"time"
)

var (
	ErrWorkflowTaskNotFound       = errors.New("workflow task not found")
	ErrWorkflowTaskExists         = errors.New("workflow task already exists")
	ErrWorkflowTaskSettled        = errors.New("workflow task already settled")
	ErrWorkflowTaskConflict       = errors.New("workflow task version conflict")
	ErrWorkflowTaskAssignmentNoop = errors.New("workflow task assignment is unchanged")
	ErrWorkflowAssigneeIneligible = errors.New("workflow task assignee is ineligible")
	ErrWorkflowTaskBoardStatus    = errors.New("workflow task board contains unsupported status")
	ErrWorkflowBusinessStateFound = errors.New("workflow business state already exists")
)

type WorkflowTask struct {
	Discovery             *WorkflowTaskDiscovery
	ID                    int
	TaskNo                string
	TaskCode              string
	TaskGroup             string
	TaskName              string
	SourceType            string
	SourceID              int
	SourceNo              *string
	BusinessStatusKey     *string
	TaskStatusKey         string
	OwnerRoleKey          string
	OwnerPoolKey          *string
	RequiredCapabilityKey *string
	ConfigRevision        *string
	ProcessInstanceID     *int
	ProcessNodeInstanceID *int
	AssigneeID            *int
	Priority              int16
	BlockedReason         *string
	CriticalPath          bool
	UrgeCount             int
	LastUrgedAt           *time.Time
	LastUrgedBy           *int
	LastUrgedByRoleKey    *string
	EscalatedAt           *time.Time
	EscalateTargetRoleKey *string
	DueAt                 *time.Time
	CompletedAt           *time.Time
	Payload               map[string]any
	DisplayContext        *WorkflowTaskDisplayContext
	Version               int
	CreatedBy             *int
	UpdatedBy             *int
	CreatedAt             time.Time
	UpdatedAt             time.Time
}

// WorkflowTaskDisplayContext is a read-only identity projection. It is never
// persisted into the task payload or consumed by a business command.
type WorkflowTaskDisplayContext struct {
	Available       bool                      `json:"available"`
	SourceNo        string                    `json:"source_no"`
	SourceLineCount *int                      `json:"source_line_count"`
	Items           []WorkflowTaskDisplayItem `json:"items"`
}

type WorkflowTaskDisplayItem struct {
	ProductID         int    `json:"product_id"`
	ImageAttachmentID int    `json:"image_attachment_id"`
	HasProductImages  bool   `json:"has_product_images"`
	Kind              string `json:"kind"`
	Name              string `json:"name"`
	Code              string `json:"code"`
	StyleNo           string `json:"style_no"`
	SupplierItemNo    string `json:"supplier_item_no"`
	OrderNo           string `json:"order_no"`
}

type WorkflowTaskFilter struct {
	Limit                int
	Offset               int
	Keyword              string
	OwnerRoleKey         string
	VisibleOwnerRoleKeys []string
	VisibleAssigneeID    *int
	VisibilityScope      *WorkflowTaskVisibilityScope
	TaskStatusKey        string
	TaskGroup            string
	SourceType           string
	SourceID             int
	DueFrom              *time.Time
	DueTo                *time.Time
}

type WorkflowTaskBoardQuery struct {
	Document        WorkflowTaskDocumentQuery
	ProgressView    string
	ProgressAnchor  int
	Calendar        *WorkflowTaskCalendarQuery
	DueDateFrom     string
	DueDateTo       string
	DueFrom         *time.Time
	DueBefore       *time.Time
	Period          string
	DateFrom        string
	DateTo          string
	CompletedFrom   *time.Time
	CompletedBefore *time.Time
	WorkflowTaskDiscoveryFilter
	Keyword                  string
	Status                   string
	OwnerRoleKey             string
	Due                      string
	SourceType               string
	SourceSection            string
	LaneKey                  string
	Sort                     string
	ApprovalOnly             bool
	TodoOnly                 bool
	Limit                    int
	Offset                   int
	VisibleOwnerRoleKeys     []string
	VisibleAssigneeID        *int
	VisibilityScope          *WorkflowTaskVisibilityScope
	ApprovalVisibilityScopes []WorkflowApprovalVisibilityScope
	SnapshotAt               time.Time
}

type WorkflowTaskBoardCounts struct {
	Actionable int
	Exception  int
	Due        int
	Finished   int
}

type WorkflowTaskBoardLane struct {
	Key    string
	Total  int
	Limit  int
	Offset int
	Tasks  []*WorkflowTask
}

type WorkflowTaskPerson struct {
	ID   int    `json:"id"`
	Name string `json:"name"`
}

type WorkflowProgressRow struct {
	Task  *WorkflowTask
	Count int
	Date  *time.Time
}

type WorkflowProgressPage struct {
	Counts map[string]int
	Total  int
	Rows   []WorkflowProgressRow
}

type WorkflowTaskDocumentQuery struct {
	View   string
	Anchor int
	Offset int
}

func (q WorkflowTaskDocumentQuery) Valid() bool {
	if q.Offset < 0 {
		return false
	}
	switch q.View {
	case "":
		return q.Anchor == 0 && q.Offset == 0
	case "groups":
		return q.Anchor == 0
	case "pending", "history":
		return q.Anchor > 0
	default:
		return false
	}
}

type WorkflowTaskDocumentRow struct {
	Task  *WorkflowTask
	Count int
}

type WorkflowTaskDocumentPage struct {
	Total      int
	Rows       []WorkflowTaskDocumentRow
	SnapshotAt time.Time
}

type WorkflowTaskBoard struct {
	Document      *WorkflowTaskDocumentPage
	Progress      *WorkflowProgressPage
	Calendar      *WorkflowTaskCalendar
	Assignees     []WorkflowTaskPerson
	SnapshotAt    time.Time
	Total         int
	Counts        WorkflowTaskBoardCounts
	Lanes         []WorkflowTaskBoardLane
	SourceTypes   []string
	OwnerRoleKeys []string
}

type WorkflowTaskCreate struct {
	IdempotencyKey        string
	IntentHash            string
	TaskCode              string
	TaskGroup             string
	TaskName              string
	SourceType            string
	SourceID              int
	SourceNo              *string
	BusinessStatusKey     *string
	TaskStatusKey         string
	OwnerRoleKey          string
	OwnerPoolKey          *string
	RequiredCapabilityKey *string
	ConfigRevision        *string
	ProcessInstanceID     *int
	ProcessNodeInstanceID *int
	AssigneeID            *int
	Priority              int16
	BlockedReason         *string
	CriticalPath          bool
	DueAt                 *time.Time
	Payload               map[string]any
}

type WorkflowTaskStatusUpdate struct {
	ID                int
	ExpectedVersion   int
	CommandKey        string
	IdempotencyKey    string
	IntentHash        string
	TaskStatusKey     string
	BusinessStatusKey string
	Reason            string
	Payload           map[string]any
	SideEffects       *WorkflowTaskStatusSideEffects
	BreakGlass        *WorkflowTaskBreakGlassIntent
	AuditEvent        *RuntimeAuditEventCreate
}

type WorkflowTaskEvent struct {
	ID               int
	TaskID           int
	TaskVersion      *int
	EventType        string
	FromStatusKey    *string
	ToStatusKey      *string
	ActorRoleKey     *string
	ActorID          *int
	ActorUsername    string
	ActorDisplayName string
	Reason           *string
	Payload          map[string]any
	CreatedAt        time.Time
}

type WorkflowTaskBreakGlassIntent struct {
	ActionKey string
	Reason    string
	ExpiresAt time.Time
}

type WorkflowTaskStatusSideEffects struct {
	BusinessState                     *WorkflowBusinessStateUpsert
	DerivedTask                       *WorkflowTaskCreate
	DerivedFromTaskID                 int
	WorkflowRuleKey                   string
	RefreshExistingDerivedTaskPayload bool
}

type WorkflowTaskUrge struct {
	ID              int
	ExpectedVersion int
	CommandKey      string
	IdempotencyKey  string
	IntentHash      string
	Action          string
	Reason          string
	Payload         map[string]any
}

type WorkflowTaskAssignment struct {
	ID                           int
	ExpectedVersion              int
	CommandKey                   string
	IdempotencyKey               string
	IntentHash                   string
	TargetAssigneeID             *int
	ReleaseToPool                bool
	Reason                       string
	RequiredOwnerRoleKey         string
	RequiredPermissionKeys       []string
	RequiredAccountPermissionAll []string
	RequiredAccountPermissionAny []string
	AuditEvent                   *RuntimeAuditEventCreate
}

type WorkflowTaskAssignmentRepo interface {
	ReassignWorkflowTask(ctx context.Context, in *WorkflowTaskAssignment, actorID int, actorRoleKey string) (*WorkflowTask, error)
}

type WorkflowBusinessState struct {
	ID                int
	SourceType        string
	SourceID          int
	SourceNo          *string
	OrderID           *int
	BatchID           *int
	BusinessStatusKey string
	OwnerRoleKey      *string
	BlockedReason     *string
	StatusChangedAt   time.Time
	Payload           map[string]any
	CreatedAt         time.Time
	UpdatedAt         time.Time
}

type WorkflowBusinessStateFilter struct {
	VisibilityScope   *WorkflowTaskVisibilityScope
	Limit             int
	Offset            int
	SourceType        string
	SourceID          int
	BusinessStatusKey string
	OwnerRoleKey      string
}

type WorkflowBusinessStateUpsert struct {
	SourceType        string
	SourceID          int
	SourceNo          *string
	OrderID           *int
	BatchID           *int
	BusinessStatusKey string
	OwnerRoleKey      *string
	BlockedReason     *string
	Payload           map[string]any
}

type WorkflowRepo interface {
	GetWorkflowTask(ctx context.Context, id int) (*WorkflowTask, error)
	GetWorkflowTaskByTaskCode(ctx context.Context, taskCode string) (*WorkflowTask, error)
	ListWorkflowTasks(ctx context.Context, filter WorkflowTaskFilter) ([]*WorkflowTask, int, error)
	GetWorkflowTaskBoard(ctx context.Context, query WorkflowTaskBoardQuery) (*WorkflowTaskBoard, error)
	CreateWorkflowTask(ctx context.Context, in *WorkflowTaskCreate, actorID int) (*WorkflowTask, error)
	ResolveWorkflowTaskMutation(ctx context.Context, taskID int, idempotencyKey string, intentHash string, commandKey string, actorID int) (*WorkflowTask, bool, error)
	UpdateWorkflowTaskStatus(ctx context.Context, in *WorkflowTaskStatusUpdate, actorID int, actorRoleKey string) (*WorkflowTask, error)
	UrgeWorkflowTask(ctx context.Context, in *WorkflowTaskUrge, actorID int, actorRoleKey string) (*WorkflowTask, error)
	ListWorkflowBusinessStates(ctx context.Context, filter WorkflowBusinessStateFilter) ([]*WorkflowBusinessState, int, error)
	UpsertWorkflowBusinessState(ctx context.Context, in *WorkflowBusinessStateUpsert, actorID int) (*WorkflowBusinessState, error)
}

type WorkflowTaskEventReader interface {
	ListWorkflowTaskEvents(ctx context.Context, taskID int, limit int, beforeEventID int) ([]*WorkflowTaskEvent, error)
}

type WorkflowUsecase struct {
	repo WorkflowRepo
}

func NewWorkflowUsecase(repo WorkflowRepo) *WorkflowUsecase {
	return &WorkflowUsecase{repo: repo}
}
