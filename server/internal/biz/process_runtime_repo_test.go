package biz

import (
	"context"
	"errors"
	"time"
)

type memProcessRuntimeRepo struct {
	created                 *ProcessInstanceCreate
	process                 *ProcessInstance
	node                    *ProcessNodeInstance
	nodes                   []*ProcessNodeInstance
	completedNode           *ProcessNodeInstanceComplete
	completedNodes          []*ProcessNodeInstanceComplete
	completedProcess        *ProcessInstanceComplete
	linkedRef               *ProcessInstanceLinkedBusinessRefRecord
	blockedNode             *ProcessNodeInstanceBlock
	blockedProcess          *ProcessInstanceBlock
	activatedNode           *ProcessNodeInstanceActivate
	createdAttempt          *ProcessNodeInstanceAttemptCreate
	claimedDomainCommand    *ProcessNodeDomainCommandClaim
	claimCalls              int
	resultRecordCalls       int
	compensationCalls       int
	settleDuringClaim       bool
	completeNodeFailures    int
	completeNodeErr         error
	completeNodeActor       int
	completeProcessFailures int
	completeProcessErr      error
	completeProcessActor    int
}

func (r *memProcessRuntimeRepo) CreateProcessInstance(ctx context.Context, in *ProcessInstanceCreate, actorID int) (*ProcessInstance, []*ProcessNodeInstance, error) {
	r.created = in
	return &ProcessInstance{
			ID:             1,
			ProcessKey:     in.ProcessKey,
			ProcessVersion: in.ProcessVersion,
			ConfigRevision: in.ConfigRevision,
			DefinitionHash: in.DefinitionHash,
			BusinessRefID:  in.BusinessRefID,
			Status:         in.Status,
		},
		[]*ProcessNodeInstance{{ID: 1, NodeKey: in.Nodes[0].NodeKey, NodeType: in.Nodes[0].NodeType, Attempt: in.Nodes[0].Attempt, Status: in.Nodes[0].Status}},
		nil
}

func (r *memProcessRuntimeRepo) GetProcessInstance(ctx context.Context, id int) (*ProcessInstance, error) {
	if r.process != nil && r.process.ID == id {
		return r.process, nil
	}
	if id == 1 {
		return &ProcessInstance{ID: id, BusinessRefType: "sales_order", BusinessRefID: 1001, ConfigRevision: "yoyoosun-rev-1"}, nil
	}
	return nil, ErrProcessInstanceNotFound
}

func (r *memProcessRuntimeRepo) GetProcessNodeInstance(ctx context.Context, id int) (*ProcessNodeInstance, error) {
	for _, node := range r.nodes {
		if node != nil && node.ID == id {
			return node, nil
		}
	}
	if r.node != nil && r.node.ID == id {
		return r.node, nil
	}
	if id == 1 {
		return &ProcessNodeInstance{ID: 1, ProcessInstanceID: 1, NodeKey: "prepare_engineering_data", NodeType: ProcessNodeTypeHumanTask, Attempt: 1}, nil
	}
	return nil, ErrProcessNodeInstanceNotFound
}

func (r *memProcessRuntimeRepo) ListProcessNodeInstances(ctx context.Context, processInstanceID int) ([]*ProcessNodeInstance, error) {
	if len(r.nodes) > 0 {
		out := make([]*ProcessNodeInstance, 0, len(r.nodes))
		for _, node := range r.nodes {
			if node != nil && node.ProcessInstanceID == processInstanceID {
				out = append(out, node)
			}
		}
		return out, nil
	}
	if r.node != nil && r.node.ProcessInstanceID == processInstanceID {
		return []*ProcessNodeInstance{r.node}, nil
	}
	if processInstanceID == 1 {
		return []*ProcessNodeInstance{{ID: 1, ProcessInstanceID: processInstanceID}}, nil
	}
	return nil, errors.New("unexpected process")
}

func (r *memProcessRuntimeRepo) ClaimProcessNodeDomainCommand(ctx context.Context, in *ProcessNodeDomainCommandClaim) (*ProcessNodeInstance, error) {
	r.claimedDomainCommand = in
	r.claimCalls++
	claim := func(node *ProcessNodeInstance) (*ProcessNodeInstance, error) {
		if node == nil || node.ID != in.ProcessNodeInstanceID {
			return nil, ErrProcessNodeInstanceNotFound
		}
		if node.ProcessInstanceID != in.ProcessInstanceID || node.Status != ProcessNodeStatusActive || node.Version != in.ExpectedVersion {
			return nil, ErrProcessNodeInstanceConflict
		}
		if node.NodeType != ProcessNodeTypeDomainCommand {
			return nil, ErrBadParam
		}
		if node.DomainCommandFingerprint != nil && (node.DomainCommandProtocolVersion == nil || *node.DomainCommandProtocolVersion != ProcessDomainCommandProtocolVersionCurrent) {
			return nil, ErrProcessDomainCommandRecoveryRequired
		}
		if node.DomainCommandFingerprint != nil && *node.DomainCommandFingerprint != in.DomainCommandFingerprint {
			return nil, ErrIdempotencyConflict
		}
		fingerprint := in.DomainCommandFingerprint
		protocolVersion := ProcessDomainCommandProtocolVersionCurrent
		node.DomainCommandFingerprint = &fingerprint
		node.DomainCommandProtocolVersion = &protocolVersion
		if r.settleDuringClaim {
			out := *node
			out.Status = ProcessNodeStatusCompleted
			out.Version = in.ExpectedVersion + 1
			outcome := "settled_by_concurrent_execution"
			out.Outcome = &outcome
			record, err := processDomainCommandResultRecord(node, processDomainCommandKeyFromNode(node), in.DomainCommandFingerprint, &ProcessDomainCommandResult{Outcome: outcome})
			if err != nil {
				return nil, err
			}
			out.DomainCommandResultState = &record.ResultState
			out.DomainCommandResult = record.Result
			out.DomainCommandResultHash = &record.ResultHash
			out.DomainCommandEffectState = &record.EffectState
			out.DomainCommandEffectRefType = record.EffectRefType
			out.DomainCommandEffectRefID = record.EffectRefID
			now := time.Now()
			out.DomainCommandResultRecordedAt = &now
			if r.node == node {
				r.node = &out
			}
			for index, stored := range r.nodes {
				if stored == node {
					r.nodes[index] = &out
				}
			}
			return &out, nil
		}
		return node, nil
	}
	for _, node := range r.nodes {
		if node != nil && node.ID == in.ProcessNodeInstanceID {
			return claim(node)
		}
	}
	return claim(r.node)
}

func (r *memProcessRuntimeRepo) GetProcessNodeDomainCommandResult(_ context.Context, processInstanceID int, processNodeInstanceID int, fingerprint string) (*ProcessNodeInstance, bool, error) {
	node := r.memProcessNode(processNodeInstanceID)
	if node == nil {
		return nil, false, ErrProcessNodeInstanceNotFound
	}
	if node.ProcessInstanceID != processInstanceID {
		return nil, false, ErrProcessNodeInstanceConflict
	}
	if node.DomainCommandFingerprint == nil {
		return node, false, nil
	}
	if *node.DomainCommandFingerprint != fingerprint {
		return nil, false, ErrIdempotencyConflict
	}
	if node.DomainCommandProtocolVersion == nil || *node.DomainCommandProtocolVersion != ProcessDomainCommandProtocolVersionCurrent {
		return nil, false, ErrProcessDomainCommandRecoveryRequired
	}
	if node.DomainCommandResultHash == nil {
		return node, false, nil
	}
	return node, true, nil
}

func (r *memProcessRuntimeRepo) RecordProcessNodeDomainCommandResult(_ context.Context, in *ProcessNodeDomainCommandResultRecord, actorID int) (*ProcessNodeInstance, error) {
	r.resultRecordCalls++
	node := r.memProcessNode(in.ProcessNodeInstanceID)
	if node == nil {
		return nil, ErrProcessNodeInstanceNotFound
	}
	if node.ProcessInstanceID != in.ProcessInstanceID || node.DomainCommandFingerprint == nil || *node.DomainCommandFingerprint != in.DomainCommandFingerprint {
		return nil, ErrIdempotencyConflict
	}
	if node.DomainCommandResultHash != nil {
		if *node.DomainCommandResultHash != in.ResultHash {
			return nil, ErrIdempotencyConflict
		}
		return node, nil
	}
	state := in.ResultState
	hash := in.ResultHash
	effectState := in.EffectState
	protocolVersion := in.ProtocolVersion
	now := time.Now()
	node.DomainCommandProtocolVersion = &protocolVersion
	node.DomainCommandResultState = &state
	node.DomainCommandResult = in.Result
	node.DomainCommandResultHash = &hash
	node.DomainCommandEffectState = &effectState
	node.DomainCommandEffectRefType = in.EffectRefType
	node.DomainCommandEffectRefID = in.EffectRefID
	node.DomainCommandResultRecordedAt = &now
	if actorID > 0 {
		value := actorID
		node.DomainCommandResultRecordedBy = &value
	}
	return node, nil
}

func (r *memProcessRuntimeRepo) MarkProcessNodeDomainCommandCompensated(_ context.Context, in *ProcessNodeDomainCommandCompensationMark, actorID int) (*ProcessNodeInstance, error) {
	r.compensationCalls++
	node := r.memProcessNode(in.ProcessNodeInstanceID)
	if node == nil {
		return nil, ErrProcessNodeInstanceNotFound
	}
	if node.ProcessInstanceID != in.ProcessInstanceID || node.DomainCommandFingerprint == nil || *node.DomainCommandFingerprint != in.DomainCommandFingerprint ||
		node.DomainCommandResultHash == nil || *node.DomainCommandResultHash != in.ExpectedResultHash {
		return nil, ErrIdempotencyConflict
	}
	if node.DomainCommandCompensationHash != nil {
		if *node.DomainCommandCompensationHash != in.CompensationHash {
			return nil, ErrIdempotencyConflict
		}
		return node, nil
	}
	effectState := ProcessDomainCommandEffectStateCompensated
	hash := in.CompensationHash
	now := time.Now()
	node.DomainCommandEffectState = &effectState
	node.DomainCommandCompensation = in.Compensation
	node.DomainCommandCompensationHash = &hash
	node.DomainCommandCompensatedAt = &now
	if actorID > 0 {
		value := actorID
		node.DomainCommandCompensatedBy = &value
	}
	return node, nil
}

func (r *memProcessRuntimeRepo) memProcessNode(id int) *ProcessNodeInstance {
	for _, node := range r.nodes {
		if node != nil && node.ID == id {
			return node
		}
	}
	if r.node != nil && r.node.ID == id {
		return r.node
	}
	return nil
}

func (r *memProcessRuntimeRepo) CompleteProcessNodeInstance(ctx context.Context, in *ProcessNodeInstanceComplete, actorID int) (*ProcessNodeInstance, error) {
	r.completedNode = in
	r.completeNodeActor = actorID
	r.completedNodes = append(r.completedNodes, in)
	if r.completeNodeFailures > 0 {
		r.completeNodeFailures--
		return nil, r.completeNodeErr
	}
	for index, node := range r.nodes {
		if node == nil || node.ID != in.ID {
			continue
		}
		if node.Version != in.ExpectedVersion {
			return nil, ErrProcessNodeInstanceConflict
		}
		if node.Status != ProcessNodeStatusActive {
			if isSettledProcessNodeStatus(node.Status) {
				return nil, ErrProcessNodeInstanceSettled
			}
			return nil, ErrProcessNodeInstanceNotActive
		}
		if in.DomainCommandFingerprint != nil && (node.DomainCommandFingerprint == nil || *node.DomainCommandFingerprint != *in.DomainCommandFingerprint) {
			return nil, ErrIdempotencyConflict
		}
		out := *node
		out.Status = ProcessNodeStatusCompleted
		out.Outcome = &in.Outcome
		out.DomainCommandFingerprint = in.DomainCommandFingerprint
		out.Version = in.ExpectedVersion + 1
		r.nodes[index] = &out
		return &out, nil
	}
	if r.node == nil || r.node.ID != in.ID {
		return nil, ErrProcessNodeInstanceNotFound
	}
	if r.node.Version != in.ExpectedVersion {
		return nil, ErrProcessNodeInstanceConflict
	}
	if r.node.Status != ProcessNodeStatusActive {
		if isSettledProcessNodeStatus(r.node.Status) {
			return nil, ErrProcessNodeInstanceSettled
		}
		return nil, ErrProcessNodeInstanceNotActive
	}
	if in.DomainCommandFingerprint != nil && (r.node.DomainCommandFingerprint == nil || *r.node.DomainCommandFingerprint != *in.DomainCommandFingerprint) {
		return nil, ErrIdempotencyConflict
	}
	out := *r.node
	out.Status = ProcessNodeStatusCompleted
	out.Outcome = &in.Outcome
	out.DomainCommandFingerprint = in.DomainCommandFingerprint
	out.Version = in.ExpectedVersion + 1
	r.node = &out
	return &out, nil
}

func (r *memProcessRuntimeRepo) CompleteProcessInstance(ctx context.Context, in *ProcessInstanceComplete, actorID int) (*ProcessInstance, error) {
	r.completedProcess = in
	r.completeProcessActor = actorID
	if in == nil || in.ID <= 0 {
		return nil, ErrBadParam
	}
	if r.completeProcessFailures > 0 {
		r.completeProcessFailures--
		return nil, r.completeProcessErr
	}
	if r.process != nil && r.process.ID == in.ID {
		if r.process.Status != "" && r.process.Status != ProcessStatusActive {
			return nil, ErrProcessInstanceSettled
		}
		out := *r.process
		now := time.Now()
		out.Status = ProcessStatusCompleted
		out.CompletedAt = &now
		r.process = &out
		return &out, nil
	}
	if in.ID == 1 {
		now := time.Now()
		return &ProcessInstance{ID: in.ID, Status: ProcessStatusCompleted, CompletedAt: &now}, nil
	}
	return nil, ErrProcessInstanceNotFound
}

func (r *memProcessRuntimeRepo) RecordProcessInstanceLinkedBusinessRef(ctx context.Context, in *ProcessInstanceLinkedBusinessRefRecord, actorID int) (*ProcessInstance, error) {
	r.linkedRef = in
	if in == nil || in.ProcessInstanceID <= 0 {
		return nil, ErrBadParam
	}
	if r.process != nil && r.process.ID == in.ProcessInstanceID {
		snapshot, err := ApplyProcessLinkedBusinessRefToSnapshot(r.process.ModuleContractSnapshot, in)
		if err != nil {
			return nil, err
		}
		out := *r.process
		out.ModuleContractSnapshot = snapshot
		r.process = &out
		return &out, nil
	}
	if in.ProcessInstanceID == 1 {
		return &ProcessInstance{ID: in.ProcessInstanceID}, nil
	}
	return nil, ErrProcessInstanceNotFound
}

func (r *memProcessRuntimeRepo) BlockProcessNodeInstance(ctx context.Context, in *ProcessNodeInstanceBlock, actorID int) (*ProcessNodeInstance, error) {
	r.blockedNode = in
	for index, node := range r.nodes {
		if node == nil || node.ID != in.ProcessNodeInstanceID {
			continue
		}
		if node.Status != ProcessNodeStatusActive || node.Version != in.ExpectedVersion {
			return nil, ErrProcessNodeInstanceConflict
		}
		if in.DomainCommandFingerprint != nil && (node.DomainCommandFingerprint == nil || *node.DomainCommandFingerprint != *in.DomainCommandFingerprint) {
			return nil, ErrIdempotencyConflict
		}
		out := *node
		out.Status = ProcessNodeStatusBlocked
		out.Outcome = &in.Outcome
		out.DomainCommandFingerprint = in.DomainCommandFingerprint
		out.Version = in.ExpectedVersion + 1
		r.nodes[index] = &out
		return &out, nil
	}
	if r.node == nil || r.node.ID != in.ProcessNodeInstanceID {
		return nil, ErrProcessNodeInstanceNotFound
	}
	if r.node.Status != ProcessNodeStatusActive || r.node.Version != in.ExpectedVersion {
		return nil, ErrProcessNodeInstanceConflict
	}
	if in.DomainCommandFingerprint != nil && (r.node.DomainCommandFingerprint == nil || *r.node.DomainCommandFingerprint != *in.DomainCommandFingerprint) {
		return nil, ErrIdempotencyConflict
	}
	out := *r.node
	out.Status = ProcessNodeStatusBlocked
	out.Outcome = &in.Outcome
	out.DomainCommandFingerprint = in.DomainCommandFingerprint
	out.Version = in.ExpectedVersion + 1
	r.node = &out
	return &out, nil
}

func (r *memProcessRuntimeRepo) BlockProcessNodeAndInstance(ctx context.Context, in *ProcessNodeInstanceBlock, actorID int) (*ProcessNodeInstance, error) {
	if in == nil || in.ProcessNodeInstanceID <= 0 || in.ProcessInstanceID <= 0 || in.ExpectedVersion <= 0 {
		return nil, ErrBadParam
	}
	node := r.memProcessNode(in.ProcessNodeInstanceID)
	if node == nil {
		return nil, ErrProcessNodeInstanceNotFound
	}
	if node.ProcessInstanceID != in.ProcessInstanceID || node.Status != ProcessNodeStatusActive || node.Version != in.ExpectedVersion {
		return nil, ErrProcessNodeInstanceConflict
	}
	if in.DomainCommandFingerprint != nil && (node.DomainCommandFingerprint == nil || *node.DomainCommandFingerprint != *in.DomainCommandFingerprint) {
		return nil, ErrIdempotencyConflict
	}
	if r.process == nil || r.process.ID != in.ProcessInstanceID {
		return nil, ErrProcessInstanceNotFound
	}
	if r.process.Status != "" && r.process.Status != ProcessStatusActive {
		return nil, ErrProcessInstanceSettled
	}

	r.blockedNode = in
	r.blockedProcess = &ProcessInstanceBlock{
		ID:         in.ProcessInstanceID,
		BlockKind:  in.BlockKind,
		ReasonCode: in.ReasonCode,
		Reason:     in.Reason,
	}
	now := time.Now()
	node.Status = ProcessNodeStatusBlocked
	node.Outcome = &in.Outcome
	node.BlockKind = &in.BlockKind
	node.BlockedReasonCode = &in.ReasonCode
	node.BlockedReason = &in.Reason
	node.BlockedAt = &now
	node.BlockedBy = &actorID
	node.DomainCommandFingerprint = in.DomainCommandFingerprint
	node.Version = in.ExpectedVersion + 1
	r.process.Status = ProcessStatusBlocked
	r.process.BlockKind = &in.BlockKind
	r.process.BlockedReasonCode = &in.ReasonCode
	r.process.BlockedReason = &in.Reason
	r.process.BlockedAt = &now
	r.process.BlockedBy = &actorID
	return node, nil
}

func (r *memProcessRuntimeRepo) BlockProcessInstance(ctx context.Context, in *ProcessInstanceBlock, actorID int) (*ProcessInstance, error) {
	r.blockedProcess = in
	if in == nil || in.ID <= 0 {
		return nil, ErrBadParam
	}
	if r.process != nil && r.process.ID == in.ID {
		if r.process.Status != "" && r.process.Status != ProcessStatusActive {
			return nil, ErrProcessInstanceSettled
		}
		out := *r.process
		out.Status = ProcessStatusBlocked
		r.process = &out
		return &out, nil
	}
	if in.ID == 1 {
		return &ProcessInstance{ID: in.ID, Status: ProcessStatusBlocked}, nil
	}
	return nil, ErrProcessInstanceNotFound
}

func (r *memProcessRuntimeRepo) ResumeProcessNodeAndInstance(_ context.Context, in *ProcessNodeInstanceResume, actorID int) (*ProcessNodeInstance, error) {
	if in == nil || in.ProcessInstanceID <= 0 || in.ProcessNodeInstanceID <= 0 || in.ExpectedVersion <= 0 || actorID <= 0 {
		return nil, ErrBadParam
	}
	node := r.memProcessNode(in.ProcessNodeInstanceID)
	if node == nil {
		return nil, ErrProcessNodeInstanceNotFound
	}
	if node.ProcessInstanceID != in.ProcessInstanceID || node.Status != ProcessNodeStatusBlocked || node.Version != in.ExpectedVersion {
		return nil, ErrProcessNodeInstanceConflict
	}
	if r.process == nil || r.process.ID != in.ProcessInstanceID {
		return nil, ErrProcessInstanceNotFound
	}
	if r.process.Status != ProcessStatusBlocked {
		return nil, ErrProcessInstanceSettled
	}
	now := time.Now()
	reason := in.Reason
	node.Status = ProcessNodeStatusActive
	node.BlockKind = nil
	node.BlockedReasonCode = nil
	node.BlockedReason = nil
	node.BlockedAt = nil
	node.BlockedBy = nil
	node.ResumeReason = &reason
	node.ResumedAt = &now
	node.ResumedBy = &actorID
	node.Version++
	r.process.Status = ProcessStatusActive
	r.process.BlockKind = nil
	r.process.BlockedReasonCode = nil
	r.process.BlockedReason = nil
	r.process.BlockedAt = nil
	r.process.BlockedBy = nil
	return node, nil
}

func (r *memProcessRuntimeRepo) MarkProcessNodeRoutingCompleted(_ context.Context, in *ProcessNodeRoutingCompletion, actorID int) (*ProcessNodeInstance, error) {
	if in == nil || in.ProcessInstanceID <= 0 || in.ProcessNodeInstanceID <= 0 || actorID <= 0 {
		return nil, ErrBadParam
	}
	node := r.memProcessNode(in.ProcessNodeInstanceID)
	if node == nil {
		return nil, ErrProcessNodeInstanceNotFound
	}
	if node.ProcessInstanceID != in.ProcessInstanceID ||
		(node.Status != ProcessNodeStatusCompleted && node.Status != ProcessNodeStatusBlocked) {
		return nil, ErrProcessNodeInstanceConflict
	}
	if node.RoutingCompletedAt != nil {
		return node, nil
	}
	now := time.Now()
	node.RoutingCompletedAt = &now
	node.RoutingCompletedBy = &actorID
	return node, nil
}

func (r *memProcessRuntimeRepo) ActivateProcessNodeInstance(ctx context.Context, in *ProcessNodeInstanceActivate, actorID int) (*ProcessNodeInstance, error) {
	r.activatedNode = in
	for index, node := range r.nodes {
		if node == nil || node.ID != in.ID {
			continue
		}
		if node.Status != ProcessNodeStatusWaiting || node.Version != in.ExpectedVersion {
			return nil, ErrProcessNodeInstanceConflict
		}
		out := *node
		out.Status = ProcessNodeStatusActive
		out.Version = in.ExpectedVersion + 1
		out.ActivatedFromNodeInstanceID = in.ActivatedFromNodeInstanceID
		r.nodes[index] = &out
		return &out, nil
	}
	return nil, ErrProcessNodeInstanceNotFound
}

func (r *memProcessRuntimeRepo) CreateProcessNodeInstanceAttempt(ctx context.Context, in *ProcessNodeInstanceAttemptCreate, actorID int) (*ProcessNodeInstance, error) {
	r.createdAttempt = in
	if in == nil || in.ProcessInstanceID <= 0 || in.NodeKey == "" || in.NodeType == "" || in.Attempt <= 0 {
		return nil, ErrBadParam
	}
	for _, node := range r.nodes {
		if node == nil || node.ProcessInstanceID != in.ProcessInstanceID {
			continue
		}
		if node.NodeKey == in.NodeKey && node.Attempt == in.Attempt {
			return nil, ErrProcessInstanceExists
		}
	}
	nextID := len(r.nodes) + 1
	for _, node := range r.nodes {
		if node != nil && node.ID >= nextID {
			nextID = node.ID + 1
		}
	}
	node := &ProcessNodeInstance{
		ID:                    nextID,
		ProcessInstanceID:     in.ProcessInstanceID,
		NodeKey:               in.NodeKey,
		NodeType:              in.NodeType,
		Attempt:               in.Attempt,
		Status:                ProcessNodeStatusWaiting,
		OwnerPoolKey:          in.OwnerPoolKey,
		RequiredCapabilityKey: in.RequiredCapabilityKey,
		FormProfileKey:        in.FormProfileKey,
		ActionSetKey:          in.ActionSetKey,
		PolicySnapshot:        in.PolicySnapshot,
		DueAt:                 in.DueAt,
		Version:               1,
	}
	r.nodes = append(r.nodes, node)
	return node, nil
}
