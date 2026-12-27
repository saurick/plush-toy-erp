package biz

import (
	"context"
)

type stubProcessOwnerRoleResolver struct {
	explanation          *WorkflowTaskCandidateExplanation
	err                  error
	customerKey          string
	configRevision       string
	ownerPoolKey         string
	requiredCapabilities []string
}

type stubProcessDomainCommandHandler struct {
	input         *ProcessDomainCommandInput
	result        *ProcessDomainCommandResult
	err           error
	validateErr   error
	executeHook   func(*ProcessDomainCommandInput, int) error
	validateCalls int
	calls         int
}

type stubProcessBranchPolicyHandler struct {
	input  *ProcessBranchPolicyInput
	result *ProcessBranchPolicyResult
	err    error
	calls  int
}

type recordingWorkflowRepo struct {
	stubWorkflowRepo
	createTaskInputs []*WorkflowTaskCreate
}

type retryWorkflowRepo struct {
	stubWorkflowRepo
	remainingFailures int
	failureErr        error
	createCalls       int
	createdByCode     map[string]*WorkflowTask
}

type processSettlementWorkflowRepo struct {
	stubWorkflowRepo
	candidates []*WorkflowTask
	listErr    error
	afterID    int
	limit      int
}

type concurrentActivationProcessRuntimeRepo struct {
	*memProcessRuntimeRepo
	conflictOnce bool
}

type concurrentClaimSettlementProcessRuntimeRepo struct {
	*memProcessRuntimeRepo
	conflictOnce bool
}

type concurrentWorkflowNodeCompletionProcessRuntimeRepo struct {
	*memProcessRuntimeRepo
	targetNodeID int
	conflictOnce bool
}

func (r *concurrentActivationProcessRuntimeRepo) ActivateProcessNodeInstance(
	ctx context.Context,
	in *ProcessNodeInstanceActivate,
	actorID int,
) (*ProcessNodeInstance, error) {
	if r.conflictOnce {
		r.conflictOnce = false
		if _, err := r.memProcessRuntimeRepo.ActivateProcessNodeInstance(ctx, in, actorID); err != nil {
			return nil, err
		}
		return nil, ErrProcessNodeInstanceConflict
	}
	return r.memProcessRuntimeRepo.ActivateProcessNodeInstance(ctx, in, actorID)
}

func (r *concurrentClaimSettlementProcessRuntimeRepo) ClaimProcessNodeDomainCommand(
	ctx context.Context,
	in *ProcessNodeDomainCommandClaim,
) (*ProcessNodeInstance, error) {
	claimed, err := r.memProcessRuntimeRepo.ClaimProcessNodeDomainCommand(ctx, in)
	if err != nil {
		return nil, err
	}
	if r.conflictOnce {
		r.conflictOnce = false
		return nil, ErrProcessNodeInstanceConflict
	}
	return claimed, nil
}

func (r *concurrentWorkflowNodeCompletionProcessRuntimeRepo) CompleteProcessNodeInstance(
	ctx context.Context,
	in *ProcessNodeInstanceComplete,
	actorID int,
) (*ProcessNodeInstance, error) {
	if r.conflictOnce && in != nil && in.ID == r.targetNodeID {
		r.conflictOnce = false
		if _, err := r.memProcessRuntimeRepo.CompleteProcessNodeInstance(ctx, in, actorID); err != nil {
			return nil, err
		}
		return nil, ErrProcessNodeInstanceConflict
	}
	return r.memProcessRuntimeRepo.CompleteProcessNodeInstance(ctx, in, actorID)
}

func (s *processSettlementWorkflowRepo) ListPendingLinkedWorkflowTaskSettlements(_ context.Context, afterWorkflowTaskID int, limit int) ([]*WorkflowTask, error) {
	s.afterID = afterWorkflowTaskID
	s.limit = limit
	if s.listErr != nil {
		return nil, s.listErr
	}
	return s.candidates, nil
}

func processTestIntPtr(value int) *int {
	return &value
}

func processTestStringPtr(value string) *string {
	return &value
}

func (s *recordingWorkflowRepo) CreateWorkflowTask(ctx context.Context, in *WorkflowTaskCreate, actorID int) (*WorkflowTask, error) {
	s.createTaskInputs = append(s.createTaskInputs, in)
	return s.stubWorkflowRepo.CreateWorkflowTask(ctx, in, actorID)
}

func (s *retryWorkflowRepo) CreateWorkflowTask(_ context.Context, in *WorkflowTaskCreate, _ int) (*WorkflowTask, error) {
	s.createCalls++
	if s.remainingFailures > 0 {
		s.remainingFailures--
		return nil, s.failureErr
	}
	if s.createdByCode == nil {
		s.createdByCode = map[string]*WorkflowTask{}
	}
	if _, exists := s.createdByCode[in.TaskCode]; exists {
		return nil, ErrWorkflowTaskExists
	}
	created := &WorkflowTask{
		TaskCode:              in.TaskCode,
		TaskGroup:             in.TaskGroup,
		TaskName:              in.TaskName,
		SourceType:            in.SourceType,
		SourceID:              in.SourceID,
		SourceNo:              in.SourceNo,
		TaskStatusKey:         in.TaskStatusKey,
		OwnerRoleKey:          in.OwnerRoleKey,
		OwnerPoolKey:          in.OwnerPoolKey,
		RequiredCapabilityKey: in.RequiredCapabilityKey,
		ConfigRevision:        in.ConfigRevision,
		ProcessInstanceID:     in.ProcessInstanceID,
		ProcessNodeInstanceID: in.ProcessNodeInstanceID,
		Priority:              in.Priority,
		CriticalPath:          in.CriticalPath,
		DueAt:                 in.DueAt,
		Payload:               in.Payload,
	}
	s.createdByCode[in.TaskCode] = created
	return created, nil
}

func (s *retryWorkflowRepo) GetWorkflowTaskByTaskCode(_ context.Context, taskCode string) (*WorkflowTask, error) {
	if task, ok := s.createdByCode[taskCode]; ok {
		return task, nil
	}
	return nil, ErrWorkflowTaskNotFound
}

func (h *stubProcessDomainCommandHandler) ValidateProcessDomainCommand(ctx context.Context, in *ProcessDomainCommandInput, actorID int) error {
	h.validateCalls++
	h.input = in
	return h.validateErr
}

func (h *stubProcessDomainCommandHandler) ExecuteProcessDomainCommand(ctx context.Context, in *ProcessDomainCommandInput, actorID int) (*ProcessDomainCommandResult, error) {
	h.calls++
	h.input = in
	if h.executeHook != nil {
		if err := h.executeHook(in, actorID); err != nil {
			return nil, err
		}
	}
	if h.err != nil {
		return nil, h.err
	}
	if h.result != nil {
		return h.result, nil
	}
	return &ProcessDomainCommandResult{Outcome: "executed"}, nil
}

func (h *stubProcessBranchPolicyHandler) ResolveProcessBranch(ctx context.Context, in *ProcessBranchPolicyInput, actorID int) (*ProcessBranchPolicyResult, error) {
	h.calls++
	h.input = in
	if h.err != nil {
		return nil, h.err
	}
	if h.result != nil {
		return h.result, nil
	}
	return &ProcessBranchPolicyResult{NextNodeKey: "engineering_release_approval"}, nil
}

func (r *stubProcessOwnerRoleResolver) WorkflowCandidateOwnerRoleKeysAtRevision(ctx context.Context, customerKey, revision, ownerPoolKey string, requiredCapabilities ...string) (*WorkflowTaskCandidateExplanation, error) {
	r.customerKey = customerKey
	r.configRevision = revision
	r.ownerPoolKey = ownerPoolKey
	r.requiredCapabilities = append([]string{}, requiredCapabilities...)
	if r.err != nil {
		return nil, r.err
	}
	if r.explanation != nil {
		return r.explanation, nil
	}
	return &WorkflowTaskCandidateExplanation{
		ConfigRevision:         revision,
		OwnerPoolKey:           ownerPoolKey,
		RequiredCapabilities:   requiredCapabilities,
		CandidateOwnerRoleKeys: []string{EngineeringRoleKey},
		Source:                 "customer_config_revision",
	}, nil
}
