package biz

import (
	"context"
	"slices"
	"strings"
)

const (
	QualityGroupAll     = "ALL"
	QualityGroupProcess = "PROCESS"
	QualityGroupFinal   = "FINAL"
)

// Group is a read dimension. A shipment inspection and a handwork inspection
// can refer to the same product, but have different sources and permissions.
func QualityWorklistGroup(inspectionType, gate string) string {
	if inspectionType != QualityInspectionTypeProductionStage {
		return inspectionType
	}
	if gate == ProductionWIPQualityGateCutPiece || gate == ProductionWIPQualityGateShell {
		return QualityGroupProcess
	}
	return QualityGroupFinal
}

type QualityWorklistCounter interface {
	QualityWorklistPending(context.Context, []string) (map[string]int, error)
}

func (uc *QualityInspectionUsecase) ListQualityWorklist(ctx context.Context, f QualityInspectionFilter, groups []string, group string, counts bool) ([]*QualityInspection, int, map[string]int, map[string]int, error) {
	if uc == nil || uc.repo == nil || len(groups) == 0 {
		return nil, 0, nil, nil, ErrForbidden
	}
	if group != QualityGroupAll && !slices.Contains(groups, group) {
		return nil, 0, nil, nil, ErrForbidden
	}
	f.Keyword = strings.TrimSpace(f.Keyword)
	if f.Status != "" && !IsValidQualityInspectionStatus(f.Status) ||
		f.Result != "" && !IsValidQualityInspectionResult(f.Result) ||
		f.DateFrom != nil && f.DateTo != nil && f.DateFrom.After(*f.DateTo) ||
		f.GateCode != "" && (!isProductionWIPQualityGate(f.GateCode) || QualityWorklistGroup(QualityInspectionTypeProductionStage, f.GateCode) != group) ||
		(f.SupplierID != 0 && group != QualityInspectionTypeIncoming && group != QualityInspectionTypeOutsourcingReturn) ||
		(f.PurchaseReceiptID != 0 || f.MaterialID != 0) && group != QualityInspectionTypeIncoming ||
		(f.WarehouseID != 0 || f.InventoryLotID != 0) && group != QualityInspectionTypeIncoming && group != QualityInspectionTypeOutsourcingReturn && group != QualityInspectionTypeFinishedGoods {
		return nil, 0, nil, nil, ErrBadParam
	}
	f.Limit = NormalizeBusinessListLimit(f.Limit)
	f.Offset = max(0, f.Offset)
	f.WorklistGroups = groups
	if group != QualityGroupAll {
		f.WorklistGroups = []string{group}
	}
	items, total, err := uc.repo.ListQualityInspections(ctx, f)
	if err != nil || !counts {
		return items, total, nil, nil, err
	}
	counter, ok := uc.repo.(interface {
		QualityInspectionsStatusCounter
		QualityWorklistCounter
	})
	if !ok {
		return nil, 0, nil, nil, ErrBadParam
	}
	statuses, err := counter.CountQualityInspectionsByStatus(ctx, f)
	if err != nil {
		return nil, 0, nil, nil, err
	}
	pending, err := counter.QualityWorklistPending(ctx, groups)
	return items, total, statuses, pending, err
}

// Check all source modules against the same revision, including their dependencies.
func (uc *CustomerConfigUsecase) QualityReadableModules(ctx context.Context, key string, keys []string) (map[string]bool, error) {
	if uc == nil || uc.repo == nil {
		return nil, ErrBadParam
	}
	active, err := uc.repo.GetActiveCustomerConfigRevision(ctx, key)
	if err != nil {
		return nil, err
	}
	modules, err := uc.repo.ListDeploymentModuleStates(ctx, key, active.Revision)
	if err != nil {
		return nil, err
	}
	result := make(map[string]bool, len(keys))
	for _, name := range keys {
		result[name] = ensureCustomerConfigModuleKeysInStates([]string{"quality_inspections", name}, modules, []string{"enabled", "read_only"}) == nil
	}
	return result, nil
}
