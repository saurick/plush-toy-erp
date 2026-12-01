package biz

import "fmt"

type processEvidence string

type processHandoffPorts struct {
	in, out processEvidence
	policy  string
	targets map[string]processEvidence
}

type CustomerProcessHandoff struct {
	From              string             `json:"from"`
	To                string             `json:"to"`
	Evidence          string             `json:"evidence"`
	BranchPolicy      string             `json:"branchPolicy,omitempty"`
	ApprovalCondition *ApprovalCondition `json:"approvalCondition,omitempty"`
	RequiresApproval  *bool              `json:"requiresApproval,omitempty"`
}

type CustomerProcessNodePorts struct {
	InputEvidence  processEvidence            `json:"inputEvidence,omitempty"`
	OutputEvidence processEvidence            `json:"outputEvidence,omitempty"`
	BranchOutputs  map[string]processEvidence `json:"branchOutputs,omitempty"`
}

func handoff(in, out processEvidence) processHandoffPorts {
	return processHandoffPorts{in: in, out: out}
}

func branch(in processEvidence, policy string, targets map[string]processEvidence) processHandoffPorts {
	return processHandoffPorts{in: in, policy: policy, targets: targets}
}

func customerProcessPorts(selection customerProcessSelection) map[string]processHandoffPorts {
	switch selection.ProcessKey {
	case ProcessKeySalesOrderAcceptance:
		pmcInput := processEvidence("sales_order_activated")
		if selection.VariantKey == CustomerProcessVariantSalesApprovalEngineeringPMC {
			pmcInput = "sales_order_engineering_task_done"
		}
		return map[string]processHandoffPorts{
			"submit_sales_order": {
				out: "sales_order_submitted", policy: ProcessBranchPolicySalesOrderRequirement,
				targets: map[string]processEvidence{"order_approval": "sales_order_submitted", "activate_sales_order": "sales_order_activation_authorized"},
			},
			"order_approval": branch("sales_order_submitted", ProcessBranchPolicySalesOrderApproval,
				map[string]processEvidence{"activate_sales_order": "sales_order_activation_authorized", "reject_sales_order": "sales_order_approval_rejected"}),
			"activate_sales_order":     handoff("sales_order_activation_authorized", "sales_order_activated"),
			"engineering_data":         handoff("sales_order_activated", "sales_order_engineering_task_done"),
			"order_review":             handoff(pmcInput, "sales_order_pmc_review_done"),
			"end":                      handoff("sales_order_pmc_review_done", ""),
			"reject_sales_order":       handoff("sales_order_approval_rejected", "sales_order_rejection_applied"),
			"sales_order_rejected_end": handoff("sales_order_rejection_applied", ""),
		}
	case ProcessKeyMaterialSupply:
		return map[string]processHandoffPorts{
			"submit_purchase_order": {
				out: "purchase_order_submitted", policy: ProcessBranchPolicyPurchaseOrderRequirement,
				targets: map[string]processEvidence{"purchase_order_approval": "purchase_order_submitted", "approve_purchase_order": "purchase_order_approval_authorized"},
			},
			"purchase_order_approval": branch("purchase_order_submitted", ProcessBranchPolicyPurchaseOrderApproval,
				map[string]processEvidence{"approve_purchase_order": "purchase_order_approval_authorized", "reject_purchase_order": "purchase_order_approval_rejected"}),
			"approve_purchase_order":      handoff("purchase_order_approval_authorized", "purchase_order_approved"),
			"end":                         handoff("purchase_order_approved", ""),
			"reject_purchase_order":       handoff("purchase_order_approval_rejected", "purchase_order_rejection_applied"),
			"purchase_order_rejected_end": handoff("purchase_order_rejection_applied", ""),
		}
	case ProcessKeyFinishedGoodsDelivery:
		return map[string]processHandoffPorts{
			"shipment_finance_approval": branch("", ProcessBranchPolicyShipmentFinanceApproval,
				map[string]processEvidence{"shipment_finance_release": "shipment_finance_approval_authorized", "shipment_finance_reject": "shipment_finance_approval_rejected"}),
			"shipment_finance_release":      handoff("shipment_finance_approval_authorized", "shipment_finance_release_recorded"),
			"end":                           handoff("shipment_finance_release_recorded", ""),
			"shipment_finance_reject":       handoff("shipment_finance_approval_rejected", "shipment_finance_rejection_recorded"),
			"shipment_finance_rejected_end": handoff("shipment_finance_rejection_recorded", ""),
		}
	case ProcessKeyFinancePaymentApproval:
		return map[string]processHandoffPorts{
			"finance_payment_approval": branch("", ProcessBranchPolicyFinancePaymentApproval,
				map[string]processEvidence{"approve_finance_payment": "finance_payment_approval_authorized", "reject_finance_payment": "finance_payment_approval_rejected"}),
			"approve_finance_payment":   handoff("finance_payment_approval_authorized", "finance_payment_approved"),
			"finance_payment_execution": handoff("finance_payment_approved", "finance_payment_execution_task_done"),
			"post_finance_payment":      handoff("finance_payment_execution_task_done", "finance_payment_posted"),
			"end":                       handoff("finance_payment_posted", ""),
			"reject_finance_payment":    handoff("finance_payment_approval_rejected", "finance_payment_rejection_applied"),
			"rejected_end":              handoff("finance_payment_rejection_applied", ""),
		}
	case ProcessKeyInventoryAdjustmentApproval:
		return map[string]processHandoffPorts{
			"submit_inventory_adjustment": handoff("", "inventory_adjustment_submitted"),
			"inventory_adjustment_approval": branch("inventory_adjustment_submitted", ProcessBranchPolicyInventoryAdjustmentApproval,
				map[string]processEvidence{"approve_inventory_adjustment": "inventory_adjustment_approval_authorized", "reject_inventory_adjustment": "inventory_adjustment_approval_rejected"}),
			"approve_inventory_adjustment":   handoff("inventory_adjustment_approval_authorized", "inventory_adjustment_approved"),
			"inventory_adjustment_execution": handoff("inventory_adjustment_approved", "inventory_adjustment_execution_task_done"),
			"post_inventory_adjustment":      handoff("inventory_adjustment_execution_task_done", "inventory_adjustment_posted"),
			"end":                            handoff("inventory_adjustment_posted", ""),
			"reject_inventory_adjustment":    handoff("inventory_adjustment_approval_rejected", "inventory_adjustment_rejection_applied"),
			"rejected_end":                   handoff("inventory_adjustment_rejection_applied", ""),
		}
	case ProcessKeyProductionExceptionApproval:
		return map[string]processHandoffPorts{
			"production_exception_decision_approval": branch("", ProcessBranchPolicyProductionExceptionApproval,
				map[string]processEvidence{"approve_production_exception": "production_exception_approval_authorized", "reject_production_exception": "production_exception_approval_rejected"}),
			"approve_production_exception": branch("production_exception_approval_authorized", ProcessBranchPolicyProductionExceptionExecution,
				map[string]processEvidence{
					"over_issue_end":                 "production_over_issue_authorized",
					"production_exception_execution": "production_wip_exception_approved",
					"warehouse_exception_execution":  "production_stock_exception_approved",
				}),
			"over_issue_end":                         handoff("production_over_issue_authorized", ""),
			"production_exception_execution":         handoff("production_wip_exception_approved", "production_wip_execution_task_done"),
			"execute_production_exception":           handoff("production_wip_execution_task_done", "production_wip_exception_executed"),
			"end":                                    handoff("production_wip_exception_executed", ""),
			"warehouse_exception_execution":          handoff("production_stock_exception_approved", "production_stock_execution_task_done"),
			"execute_warehouse_production_exception": handoff("production_stock_execution_task_done", "production_stock_exception_executed"),
			"warehouse_exception_end":                handoff("production_stock_exception_executed", ""),
			"reject_production_exception":            handoff("production_exception_approval_rejected", "production_exception_rejection_applied"),
			"rejected_end":                           handoff("production_exception_rejection_applied", ""),
		}
	}
	return nil
}

var customerProcessHandoffCommands = map[string]string{
	"submit_sales_order":                     ProcessDomainCommandSalesOrderSubmit,
	"activate_sales_order":                   ProcessDomainCommandSalesOrderActivate,
	"reject_sales_order":                     ProcessDomainCommandSalesOrderReject,
	"submit_purchase_order":                  ProcessDomainCommandPurchaseOrderSubmit,
	"approve_purchase_order":                 ProcessDomainCommandPurchaseOrderApprove,
	"reject_purchase_order":                  ProcessDomainCommandPurchaseOrderReject,
	"shipment_finance_release":               ProcessDomainCommandShipmentFinanceRelease,
	"shipment_finance_reject":                ProcessDomainCommandShipmentFinanceReject,
	"approve_finance_payment":                ProcessDomainCommandFinancePaymentApprove,
	"post_finance_payment":                   ProcessDomainCommandFinancePaymentPost,
	"reject_finance_payment":                 ProcessDomainCommandFinancePaymentReject,
	"submit_inventory_adjustment":            ProcessDomainCommandInventoryAdjustmentSubmit,
	"approve_inventory_adjustment":           ProcessDomainCommandInventoryAdjustmentApprove,
	"post_inventory_adjustment":              ProcessDomainCommandInventoryAdjustmentPost,
	"reject_inventory_adjustment":            ProcessDomainCommandInventoryAdjustmentReject,
	"approve_production_exception":           ProcessDomainCommandProductionExceptionApprove,
	"execute_production_exception":           ProcessDomainCommandProductionExceptionExecute,
	"execute_warehouse_production_exception": ProcessDomainCommandProductionExceptionExecute,
	"reject_production_exception":            ProcessDomainCommandProductionExceptionReject,
}

var customerProcessHandoffTaskPools = map[string]string{
	"engineering_data":               "engineering_data",
	"order_review":                   "order_review",
	"finance_payment_execution":      "finance",
	"inventory_adjustment_execution": WarehouseRoleKey,
	"production_exception_execution": "production",
	"warehouse_exception_execution":  WarehouseRoleKey,
}

func customerProcessHandoffNodeMatches(port processHandoffPorts, node ProcessNodeInstanceCreate) bool {
	actualCommand := getStringFromAnyMap(node.PolicySnapshot, "command_key")
	if command := customerProcessHandoffCommands[node.NodeKey]; command != "" {
		return node.NodeType == ProcessNodeTypeDomainCommand && actualCommand == command && node.RequiredCapabilityKey != nil
	}
	if actualCommand != "" {
		return false
	}
	if pool := customerProcessHandoffTaskPools[node.NodeKey]; pool != "" {
		return node.NodeType == ProcessNodeTypeHumanTask && node.OwnerPoolKey != nil && *node.OwnerPoolKey == pool &&
			node.RequiredCapabilityKey != nil && *node.RequiredCapabilityKey == PermissionWorkflowTaskComplete
	}
	if port.policy == "" {
		return node.NodeType == ProcessNodeTypeEnd
	}
	capability := PermissionWorkflowTaskApprove
	switch node.NodeKey {
	case "finance_payment_approval":
		capability = PermissionFinancePaymentApprove
	case "inventory_adjustment_approval":
		capability = PermissionWarehouseAdjustmentApprove
	case "production_exception_decision_approval":
		capability = PermissionProductionExceptionApprove
	}
	return node.NodeType == ProcessNodeTypeApproval && node.OwnerPoolKey != nil &&
		node.RequiredCapabilityKey != nil && *node.RequiredCapabilityKey == capability
}

// Compile the same successors as ProcessRuntime: terminal nodes stop, named
// branch policies choose targets, and other nodes continue in registration order.
// Evidence ports verify these edges without changing the frozen node definition.
func customerProcessHandoffs(contract customerProcessContract) ([]CustomerProcessHandoff, error) {
	ports := customerProcessPorts(contract.Selection)
	if len(contract.Nodes) == 0 {
		return nil, fmt.Errorf("%w: process has no entry node", ErrBadParam)
	}
	nodes := make(map[string]int, len(contract.Nodes))
	for index, node := range contract.Nodes {
		port, known := ports[node.NodeKey]
		_, duplicate := nodes[node.NodeKey]
		if !known || duplicate || (index == 0) != (port.in == "") || !customerProcessHandoffNodeMatches(port, node) {
			return nil, fmt.Errorf("%w: invalid process handoff node %s", ErrBadParam, node.NodeKey)
		}
		nodes[node.NodeKey] = index
	}
	branches := CanonicalProcessBranchTargets()
	out := []CustomerProcessHandoff{}
	incoming := make(map[string]bool, len(nodes))
	for index, node := range contract.Nodes {
		port := ports[node.NodeKey]
		policy := getStringFromAnyMap(node.PolicySnapshot, "branch_policy_key")
		var approvalCondition *ApprovalCondition
		if policy == ProcessBranchPolicySalesOrderRequirement || policy == ProcessBranchPolicyPurchaseOrderRequirement {
			rule, err := ApprovalConditionFromMap(node.PolicySnapshot["approval_condition"])
			if err != nil {
				return nil, err
			}
			normalized, err := NormalizeApprovalCondition(approvalSettingKeyForProcessKey(contract.Selection.ProcessKey), rule)
			if err != nil || normalized.Mode != ApprovalConditionAmount {
				return nil, fmt.Errorf("%w: missing amount approval condition for %s", ErrBadParam, node.NodeKey)
			}
			approvalCondition = &normalized
		}
		switch getStringFromAnyMap(node.PolicySnapshot, "command_key") {
		case ProcessDomainCommandFinancePaymentPost, ProcessDomainCommandInventoryAdjustmentPost, ProcessDomainCommandProductionExceptionExecute:
			if boolValueFromAny(node.PolicySnapshot["execute_after_approval"]) {
				return nil, fmt.Errorf("%w: facts require explicit execution at %s", ErrBadParam, node.NodeKey)
			}
		}
		if node.NodeType == ProcessNodeTypeEnd && policy == "" && port.out == "" && port.policy == "" {
			continue
		}
		targets := branches[policy]
		if policy == "" && port.out != "" && index+1 < len(contract.Nodes) {
			targets = []string{contract.Nodes[index+1].NodeKey}
		}
		if len(targets) == 0 || (policy != "" && policy != port.policy) || node.NodeType == ProcessNodeTypeEnd {
			return nil, fmt.Errorf("%w: invalid process outlet %s", ErrBadParam, node.NodeKey)
		}
		for _, target := range targets {
			evidence := port.out
			if policy != "" {
				evidence = port.targets[target]
			}
			if targetIndex, found := nodes[target]; !found || targetIndex <= index || evidence == "" || evidence != ports[target].in {
				return nil, fmt.Errorf("%w: incompatible business handoff %s -> %s (%s / %s)",
					ErrBadParam, node.NodeKey, target, evidence, ports[target].in)
			}
			incoming[target] = true
			connection := CustomerProcessHandoff{
				From: node.NodeKey, To: target, Evidence: string(evidence), BranchPolicy: policy,
				ApprovalCondition: approvalCondition,
			}
			if approvalCondition != nil {
				requiresApproval := evidence == port.out
				connection.RequiresApproval = &requiresApproval
			}
			out = append(out, connection)
		}
	}
	for _, node := range contract.Nodes[1:] {
		if !incoming[node.NodeKey] {
			return nil, fmt.Errorf("%w: unreachable process node %s", ErrBadParam, node.NodeKey)
		}
	}
	return out, nil
}

func CanonicalCustomerProcessHandoffs() (map[string][]CustomerProcessHandoff, error) {
	out := map[string][]CustomerProcessHandoff{}
	for _, contract := range builtinCustomerProcessContracts() {
		handoffs, err := customerProcessHandoffs(contract)
		if err != nil {
			return nil, err
		}
		out[contract.Selection.ProcessKey+"/"+contract.Selection.VariantKey] = handoffs
	}
	return out, nil
}

// CanonicalCustomerProcessNodePorts projects the same declared ports that
// validate publishing. Read-side tools can check edges against both ends.
func CanonicalCustomerProcessNodePorts() map[string]map[string]CustomerProcessNodePorts {
	out := map[string]map[string]CustomerProcessNodePorts{}
	for _, contract := range builtinCustomerProcessContracts() {
		ports := customerProcessPorts(contract.Selection)
		nodes := make(map[string]CustomerProcessNodePorts, len(contract.Nodes))
		for _, node := range contract.Nodes {
			port := ports[node.NodeKey]
			projected := CustomerProcessNodePorts{InputEvidence: port.in}
			if getStringFromAnyMap(node.PolicySnapshot, "branch_policy_key") != "" {
				projected.BranchOutputs = port.targets
			} else {
				projected.OutputEvidence = port.out
			}
			nodes[node.NodeKey] = projected
		}
		out[contract.Selection.ProcessKey+"/"+contract.Selection.VariantKey] = nodes
	}
	return out
}
