package main

import (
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
	var input struct {
		Selections any `json:"runtimeProcessSelections"`
		Approvals  any `json:"approval_settings"`
		Modules    []struct {
			ModuleKey string `json:"module_key"`
			State     string `json:"state"`
		} `json:"module_states"`
	}
	decoder := json.NewDecoder(io.LimitReader(os.Stdin, 32769))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&input); err != nil || decoder.Decode(new(any)) != io.EOF {
		fmt.Fprintln(os.Stderr, "invalid customer process draft input")
		os.Exit(1)
	}
	modules := make([]biz.DeploymentModuleStateInput, 0, len(input.Modules))
	for _, module := range input.Modules {
		modules = append(modules, biz.DeploymentModuleStateInput{ModuleKey: module.ModuleKey, State: module.State})
	}
	checked, err := biz.CheckCustomerProcessDraft(map[string]any{
		"runtimeProcessSelections": input.Selections,
		"approval_settings":        input.Approvals,
	}, modules)
	code := ""
	switch {
	case errors.Is(err, biz.ErrCustomerConfigModuleReadOnly), errors.Is(err, biz.ErrCustomerConfigModuleDisabled):
		code = "draft_process_modules_blocked"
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
// transition table for these contracts. Self transitions are idempotent replay.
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
