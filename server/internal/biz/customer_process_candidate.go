package biz

import (
	"fmt"
	"strings"
)

type CustomerProcessDraftCheck struct {
	NodeKeys          map[string][]string                 `json:"nodeKeys"`
	ProcessHandoffs   map[string][]CustomerProcessHandoff `json:"processHandoffs"`
	ApprovalEnabled   map[string]bool                     `json:"approvalEnabled"`
	ProcessContracts  map[string]CustomerProcessCandidate `json:"processContracts"`
	SupportedVariants []customerProcessSelection          `json:"supportedVariants"`
	Blocks            []CustomerProcessCandidateBlock     `json:"blocks"`
}

type CustomerProcessCandidate struct {
	customerProcessSelection
	RequiredModuleKeys   []string                       `json:"requiredModuleKeys"`
	ConfigurableApproval string                         `json:"configurableApproval,omitempty"`
	CanStart             bool                           `json:"canStart"`
	StartBlockedReasons  []string                       `json:"startBlockedReasons"`
	Nodes                []CustomerProcessCandidateNode `json:"nodes"`
}

type CustomerProcessCandidateNode struct {
	NodeKey               string                        `json:"nodeKey"`
	NodeType              string                        `json:"nodeType"`
	OwnerPoolKey          string                        `json:"ownerPoolKey,omitempty"`
	RequiredCapabilityKey string                        `json:"requiredCapabilityKey,omitempty"`
	RequiredCapabilities  []string                      `json:"requiredCapabilities,omitempty"`
	SourceReadRequiredAny []string                      `json:"sourceReadRequiredAny,omitempty"`
	CommandKey            string                        `json:"commandKey,omitempty"`
	CandidateRoleKeys     []string                      `json:"candidateRoleKeys"`
	Ports                 CustomerProcessCandidatePorts `json:"ports"`
}

type CustomerProcessCandidatePorts struct {
	Input   CustomerProcessCandidateInput `json:"input"`
	Outputs []CustomerProcessHandoff      `json:"outputs"`
}

type CustomerProcessCandidateInput struct {
	Kind     string `json:"kind"`
	Evidence string `json:"evidence,omitempty"`
}

type CustomerProcessCandidateBlock struct {
	Code                  string   `json:"code"`
	ProcessKey            string   `json:"processKey"`
	VariantKey            string   `json:"variantKey"`
	ModuleKey             string   `json:"moduleKey,omitempty"`
	NodeKey               string   `json:"nodeKey,omitempty"`
	OwnerPoolKey          string   `json:"ownerPoolKey,omitempty"`
	RequiredCapabilityKey string   `json:"requiredCapabilityKey,omitempty"`
	RequiredAny           []string `json:"requiredAny,omitempty"`
}

// CheckCustomerProcessDraft compiles the same registered graph as publication.
// Responsibility describes the candidate rows. Runtime still checks accounts
// and actor authority against the immutable revision of the running instance.
func CheckCustomerProcessDraft(in CustomerConfigPublishInput) (*CustomerProcessDraftCheck, error) {
	snapshot := in.CompiledSnapshot
	if _, suppliedGraph := snapshot["processDefinitions"]; suppliedGraph {
		return nil, fmt.Errorf("%w: customer config input cannot supply runtime process definitions", ErrBadParam)
	}
	selections, err := customerProcessSelectionsFromSnapshot(snapshot)
	if err != nil {
		return nil, err
	}
	if len(selections) > 0 && NormalizeCustomerKey(in.CustomerKey) == "" {
		return nil, ErrBadParam
	}
	compiled, err := compileCustomerProcessContracts(snapshot, selections)
	if err != nil {
		return nil, err
	}
	in.CompiledSnapshot = compiled
	out := &CustomerProcessDraftCheck{
		NodeKeys:         make(map[string][]string, len(selections)),
		ProcessHandoffs:  make(map[string][]CustomerProcessHandoff, len(selections)),
		ApprovalEnabled:  make(map[string]bool, len(selections)),
		ProcessContracts: make(map[string]CustomerProcessCandidate, len(selections)),
		Blocks:           []CustomerProcessCandidateBlock{},
	}
	for _, contract := range builtinCustomerProcessContracts() {
		out.SupportedVariants = append(out.SupportedVariants, contract.Selection)
	}
	var incomplete error
	for _, selection := range selections {
		process, handoffs, blocks, err := inspectCustomerProcessCandidate(in, selection)
		if err != nil {
			return nil, err
		}
		key := selection.ProcessKey + "/" + selection.VariantKey
		out.ProcessContracts[key] = process
		out.ProcessHandoffs[key] = handoffs
		for _, node := range process.Nodes {
			out.NodeKeys[selection.ProcessKey] = append(out.NodeKeys[selection.ProcessKey], node.NodeKey)
		}
		if enabled, exists := approvalSettingsEnabledMap(compiled)[process.ConfigurableApproval]; exists {
			out.ApprovalEnabled[key] = enabled
		}
		out.Blocks = append(out.Blocks, blocks...)
		for _, block := range blocks {
			switch block.Code {
			case "module_read_only":
				incomplete = ErrCustomerConfigModuleReadOnly
			case "module_missing", "module_disabled":
				incomplete = ErrCustomerConfigModuleDisabled
			case "owner_role_ambiguous":
				if incomplete == nil {
					incomplete = ErrProcessTaskOwnerRoleAmbiguous
				}
			default:
				if incomplete == nil {
					incomplete = ErrProcessTaskOwnerRoleNotFound
				}
			}
		}
	}
	if incomplete == nil {
		if err := validateApprovalSettingsPublishInput(in); err != nil {
			return nil, err
		}
	}
	return out, incomplete
}

// Publication must reject an enabled process that has no usable responsibility.
// Module-disabled/read-only definitions can remain in a package for later use.
func validateEnabledCustomerProcessCandidates(in CustomerConfigPublishInput) error {
	selections, err := customerProcessSelectionsFromSnapshot(in.CompiledSnapshot)
	if err != nil {
		return err
	}
	for _, selection := range selections {
		definition, err := customerConfigProcessDefinition(in.CompiledSnapshot, selection.ProcessKey)
		if err != nil {
			return err
		}
		if err := ensureCustomerConfigProcessModulesEnabledForStart(
			selection.ProcessKey, selection.BusinessRefType, definition, in.CompiledSnapshot, in.ModuleStates,
		); err != nil {
			continue
		}
		if approvalKey := approvalSettingKeyForProcessKey(selection.ProcessKey); approvalKey != "" &&
			!approvalSettingsEnabledMap(in.CompiledSnapshot)[approvalKey] {
			continue
		}
		_, _, blocks, err := inspectCustomerProcessCandidate(in, selection)
		if err != nil {
			return err
		}
		for _, block := range blocks {
			if block.NodeKey != "" {
				return fmt.Errorf("%w: %s/%s/%s: %s", ErrBadParam, block.ProcessKey, block.VariantKey, block.NodeKey, block.Code)
			}
		}
	}
	return nil
}

func inspectCustomerProcessCandidate(in CustomerConfigPublishInput, selection customerProcessSelection) (CustomerProcessCandidate, []CustomerProcessHandoff, []CustomerProcessCandidateBlock, error) {
	definition, err := customerConfigProcessDefinition(in.CompiledSnapshot, selection.ProcessKey)
	if err != nil {
		return CustomerProcessCandidate{}, nil, nil, err
	}
	nodes, err := processNodesFromCustomerConfigDefinition(selection.ProcessKey, definition)
	if err != nil {
		return CustomerProcessCandidate{}, nil, nil, err
	}
	if !currentCustomerConfigProcessStartShape(selection.ProcessKey, nodes) {
		return CustomerProcessCandidate{}, nil, nil, ErrCustomerConfigTransitionBlocked
	}
	handoffs, err := customerProcessHandoffs(customerProcessContract{Selection: selection, Nodes: nodes})
	if err != nil {
		return CustomerProcessCandidate{}, nil, nil, err
	}
	requiredModules := customerConfigModuleDependencyClosure(processDefinitionReferencedModuleKeys(
		selection.ProcessKey, selection.BusinessRefType, definition, in.CompiledSnapshot,
	))
	if len(requiredModules) == 0 {
		return CustomerProcessCandidate{}, nil, nil, ErrBadParam
	}
	out := CustomerProcessCandidate{
		customerProcessSelection: selection,
		RequiredModuleKeys:       requiredModules,
		ConfigurableApproval:     approvalSettingKeyForProcessKey(selection.ProcessKey),
		StartBlockedReasons:      []string{},
		Nodes:                    make([]CustomerProcessCandidateNode, 0, len(nodes)),
	}
	modules := customerConfigModuleStatesByKey(in.ModuleStates)
	blocks := []CustomerProcessCandidateBlock{}
	for _, key := range requiredModules {
		state := modules[key]
		if state == "enabled" {
			continue
		}
		code := "module_" + state
		if state == "" {
			code = "module_missing"
		} else if state != "read_only" {
			code = "module_disabled"
		}
		blocks = append(blocks, CustomerProcessCandidateBlock{
			Code: code, ProcessKey: selection.ProcessKey, VariantKey: selection.VariantKey, ModuleKey: key,
		})
	}
	enabled, configured := approvalSettingsEnabledMap(in.CompiledSnapshot)[out.ConfigurableApproval]
	approvalDisabled := configured && !enabled
	if out.ConfigurableApproval != "" {
		if !configured {
			out.StartBlockedReasons = append(out.StartBlockedReasons, "approval_setting_missing")
		} else if approvalDisabled {
			out.StartBlockedReasons = append(out.StartBlockedReasons, "approval_disabled")
		}
	}
	ports := customerProcessPorts(selection)
	outputs := make(map[string][]CustomerProcessHandoff, len(nodes))
	for _, handoff := range handoffs {
		outputs[handoff.From] = append(outputs[handoff.From], handoff)
	}
	for _, node := range nodes {
		input := CustomerProcessCandidateInput{Kind: "business_source"}
		if evidence := ports[node.NodeKey].in; evidence != "" {
			input = CustomerProcessCandidateInput{Kind: "handoff", Evidence: string(evidence)}
		}
		nodeOutput := CustomerProcessCandidateNode{
			NodeKey: node.NodeKey, NodeType: node.NodeType,
			OwnerPoolKey: processOptionalStringValue(node.OwnerPoolKey), RequiredCapabilityKey: processOptionalStringValue(node.RequiredCapabilityKey),
			CommandKey:        getStringFromAnyMap(node.PolicySnapshot, "command_key"),
			Ports:             CustomerProcessCandidatePorts{Input: input, Outputs: append([]CustomerProcessHandoff{}, outputs[node.NodeKey]...)},
			CandidateRoleKeys: []string{},
		}
		if nodeOutput.OwnerPoolKey != "" {
			nodeOutput.RequiredCapabilities = []string{nodeOutput.RequiredCapabilityKey}
			if node.NodeType == ProcessNodeTypeApproval || node.NodeType == ProcessNodeTypeHumanTask {
				sourceAccess := formalWorkflowTaskSourceAccessContract(selection.BusinessRefType)
				if !sourceAccess.Resolved {
					return CustomerProcessCandidate{}, nil, nil, fmt.Errorf("%w: unknown source read gate for %s", ErrBadParam, selection.BusinessRefType)
				}
				nodeOutput.RequiredCapabilities = append(nodeOutput.RequiredCapabilities, sourceAccess.RequiredAll...)
				nodeOutput.SourceReadRequiredAny = sourceAccess.RequiredAny
			}
			if selection.ProcessKey == ProcessKeySalesOrderAcceptance && node.NodeKey == "engineering_data" {
				nodeOutput.RequiredCapabilities = append(nodeOutput.RequiredCapabilities, PermissionSalesOrderEngineeringUpdate, PermissionBOMActivate)
			}
			roles, code, missingCapability := customerProcessCandidateOwnerRoles(in, nodeOutput)
			nodeOutput.CandidateRoleKeys = roles
			if !approvalDisabled && code != "" {
				blocks = append(blocks, CustomerProcessCandidateBlock{
					Code: code, ProcessKey: selection.ProcessKey, VariantKey: selection.VariantKey, NodeKey: node.NodeKey,
					OwnerPoolKey: nodeOutput.OwnerPoolKey, RequiredCapabilityKey: missingCapability,
					RequiredAny: nodeOutput.SourceReadRequiredAny,
				})
			}
		}
		out.Nodes = append(out.Nodes, nodeOutput)
	}
	for _, block := range blocks {
		out.StartBlockedReasons = append(out.StartBlockedReasons, block.Code)
	}
	out.StartBlockedReasons = sortedUniqueStrings(out.StartBlockedReasons)
	out.CanStart = len(out.StartBlockedReasons) == 0
	return out, handoffs, blocks, nil
}

func customerProcessCandidateOwnerRoles(in CustomerConfigPublishInput, node CustomerProcessCandidateNode) ([]string, string, string) {
	hasPool := false
	for _, pool := range in.WorkPools {
		if strings.TrimSpace(pool.PoolKey) == node.OwnerPoolKey {
			hasPool = true
			break
		}
	}
	if !hasPool {
		return []string{}, "owner_pool_missing", node.RequiredCapabilityKey
	}
	priorities := map[string]int{}
	for _, member := range in.WorkPoolMemberships {
		role := NormalizeRoleKey(member.RoleKey)
		if !member.Enabled || role == "" || strings.TrimSpace(member.PoolKey) != node.OwnerPoolKey {
			continue
		}
		priority := normalizedWorkflowPoolPriority(member.Priority)
		if current := priorities[role]; current == 0 || priority < current {
			priorities[role] = priority
		}
	}
	roleKeys := make([]string, 0, len(priorities))
	for role := range priorities {
		if builtinRoleAllowsPermission(role, node.RequiredCapabilityKey) {
			roleKeys = append(roleKeys, role)
		}
	}
	eligible := workflowEligibleRoleKeysWithCapabilities(roleKeys, in.RoleProfiles, in.AccessEntitlements,
		[]string{node.RequiredCapabilityKey}, in.CustomerKey)
	roles, _ := workflowOwnerRolesAtFirstPriority(sortedUniqueStrings(roleKeys), eligible, priorities)
	if node.NodeType == ProcessNodeTypeDomainCommand {
		capability := processDomainCommandRequiredPermission(node.CommandKey)
		authorized := workflowEligibleRoleKeysWithCapabilities(roles, in.RoleProfiles, in.AccessEntitlements,
			[]string{capability}, in.CustomerKey)
		allowed := []string{}
		for _, role := range roles {
			if _, valid := authorized[role]; valid && capability != "" && builtinRoleAllowsPermission(role, capability) {
				allowed = append(allowed, role)
			}
		}
		roles = allowed
	}
	if len(roles) == 0 {
		return []string{}, "owner_role_missing", node.RequiredCapabilityKey
	}
	if node.NodeType != ProcessNodeTypeDomainCommand && len(roles) != 1 {
		return roles, "owner_role_ambiguous", node.RequiredCapabilityKey
	}
	hasCapability := func(capability string) bool {
		authorized := workflowEligibleRoleKeysWithCapabilities(roles, in.RoleProfiles, in.AccessEntitlements,
			[]string{capability}, in.CustomerKey)
		_, ok := authorized[roles[0]]
		return ok && builtinRoleAllowsPermission(roles[0], capability)
	}
	for _, capability := range node.RequiredCapabilities[1:] {
		if !hasCapability(capability) {
			return roles, "owner_role_missing_source_capability", capability
		}
	}
	if len(node.SourceReadRequiredAny) > 0 {
		for _, capability := range node.SourceReadRequiredAny {
			if hasCapability(capability) {
				return roles, "", ""
			}
		}
		return roles, "owner_role_missing_source_permission_any", ""
	}
	return roles, "", ""
}
