package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"sort"

	"server/internal/biz"
	"server/internal/core/status"
)

func main() {
	if len(os.Args) == 2 && os.Args[1] == "--check-customer-process-draft" {
		checkCustomerProcessDraft()
		return
	}
	handoffs, err := biz.CanonicalCustomerProcessHandoffs()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	payload := map[string]any{
		"processDefinitions": biz.CanonicalCustomerProcessContractDefinitions(),
		"processHandoffs":    handoffs,
		"processNodePorts":   biz.CanonicalCustomerProcessNodePorts(),
		"stateTransitions":   canonicalStateTransitions(),
	}
	if err := json.NewEncoder(os.Stdout).Encode(payload); err != nil {
		fmt.Fprintf(os.Stderr, "encode canonical contract catalog: %v\n", err)
		os.Exit(1)
	}
}

func checkCustomerProcessDraft() {
	const maxDraftBytes = 128 * 1024
	data, err := io.ReadAll(io.LimitReader(os.Stdin, maxDraftBytes+1))
	if err != nil || len(data) > maxDraftBytes {
		fmt.Fprintln(os.Stderr, "invalid customer process draft input")
		os.Exit(1)
	}
	var input struct {
		Selections any `json:"runtimeProcessSelections"`
		Approvals  any `json:"approval_settings"`
		Candidate  struct {
			CustomerKey         string
			ModuleStates        []biz.DeploymentModuleStateInput
			RoleProfiles        []biz.RoleProfileInput
			AccessEntitlements  []biz.AccessEntitlementInput
			WorkPools           []biz.WorkPoolInput
			WorkPoolMemberships []biz.WorkPoolMembershipInput
		} `json:"candidate"`
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&input); err != nil || decoder.Decode(new(any)) != io.EOF {
		fmt.Fprintln(os.Stderr, "invalid customer process draft input")
		os.Exit(1)
	}
	checked, err := biz.CheckCustomerProcessDraft(biz.CustomerConfigPublishInput{
		CustomerKey: input.Candidate.CustomerKey,
		CompiledSnapshot: map[string]any{
			"runtimeProcessSelections": input.Selections,
			"approval_settings":        input.Approvals,
		},
		ModuleStates: input.Candidate.ModuleStates, RoleProfiles: input.Candidate.RoleProfiles,
		AccessEntitlements: input.Candidate.AccessEntitlements, WorkPools: input.Candidate.WorkPools,
		WorkPoolMemberships: input.Candidate.WorkPoolMemberships,
	})
	code := ""
	switch {
	case errors.Is(err, biz.ErrCustomerConfigModuleReadOnly), errors.Is(err, biz.ErrCustomerConfigModuleDisabled):
		code = "draft_process_modules_blocked"
	case errors.Is(err, biz.ErrProcessTaskOwnerRoleNotFound), errors.Is(err, biz.ErrProcessTaskOwnerRoleAmbiguous):
		code = "draft_process_roles_blocked"
	case err != nil:
		code = "draft_process_selection_invalid"
	}
	if err := json.NewEncoder(os.Stdout).Encode(struct {
		Code string `json:"code"`
		*biz.CustomerProcessDraftCheck
	}{Code: code, CustomerProcessDraftCheck: checked}); err != nil {
		os.Exit(1)
	}
}

// Evaluate the production predicates; the observer must not maintain another
// transition table for these contracts. Only include repeated actions with a new business effect.
func canonicalStateTransitions() map[string][]string {
	result := map[string][]string{}
	add := func(key, from, to string, allowed bool) {
		if allowed && from != to {
			result[key] = append(result[key], from+"->"+to)
		}
	}
	for _, from := range biz.WorkflowTaskStates() {
		for _, to := range biz.WorkflowTaskStates() {
			add("workflow.task", from.Key, to.Key, biz.CanTransitionWorkflowTaskStatus(from.Key, to.Key))
		}
	}
	for key, actions := range map[string][]func(string) (status.PostingDocumentTransition, bool){
		"fact.purchase_receipt":            {status.PostPurchaseReceipt, status.CancelPurchaseReceipt},
		"fact.purchase_return":             {status.PostPurchaseReturn, status.CancelPurchaseReturn},
		"fact.purchase_receipt_adjustment": {status.PostPurchaseReceiptAdjustment, status.CancelPurchaseReceiptAdjustment},
	} {
		for _, from := range []string{status.PurchaseReceiptDraft, status.PurchaseReceiptPosted, status.PurchaseReceiptCancelled} {
			for _, action := range actions {
				transition, ok := action(from)
				add(key, from, transition.Target, ok && transition.Changed)
			}
		}
	}
	// 同一收货单可分批入库。单头状态不再变化，后续合格行仍能各自产生一笔入库流水。
	if posted, ok := status.PostPurchaseReceipt(status.PurchaseReceiptPosted); ok && posted.Target == status.PurchaseReceiptPosted {
		result["fact.purchase_receipt"] = append(result["fact.purchase_receipt"], status.PurchaseReceiptPosted+"->"+posted.Target)
	}
	for _, from := range []string{status.QualityInspectionDraft, status.QualityInspectionSubmitted, status.QualityInspectionPassed, status.QualityInspectionRejected, status.QualityInspectionCancelled} {
		for _, action := range []func(string) (status.QualityInspectionTransition, bool){status.SubmitQualityInspection, status.CancelQualityInspection} {
			transition, ok := action(from)
			add("fact.quality_inspection", from, transition.Target, ok && transition.Changed)
		}
		for _, target := range []string{status.QualityInspectionPassed, status.QualityInspectionRejected} {
			transition, ok := status.DecideQualityInspection(from, target)
			add("fact.quality_inspection", from, transition.Target, ok && transition.Changed)
		}
	}
	for _, from := range []string{status.ShipmentDraft, status.ShipmentShipped, status.ShipmentCancelled} {
		for _, action := range []func(string) (status.ShipmentTransition, bool){status.ShipShipment, status.CancelShipment} {
			transition, ok := action(from)
			add("fact.shipment", from, transition.Target, ok && transition.Changed)
		}
	}
	for key := range result {
		sort.Strings(result[key])
	}
	return result
}
