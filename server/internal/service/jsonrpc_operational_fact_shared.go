package service

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	v1 "server/api/jsonrpc/v1"
	"server/internal/biz"
	"server/internal/errcode"
)

func operationalFactMutationFromParams(pm map[string]any) (*biz.OperationalFactMutation, bool) {
	quantity, ok := getRequiredJSONRPCNumeric20Scale6(pm, "quantity")
	if !ok {
		return nil, false
	}
	occurredAt, ok := getOptionalJSONRPCTime(pm, "occurred_at")
	if !ok {
		return nil, false
	}
	return &biz.OperationalFactMutation{
		FactNo:         getString(pm, "fact_no"),
		FactType:       getString(pm, "fact_type"),
		SubjectType:    getString(pm, "subject_type"),
		SubjectID:      getInt(pm, "subject_id", 0),
		ProductSkuID:   getOptionalInt(pm, "product_sku_id"),
		WarehouseID:    getInt(pm, "warehouse_id", 0),
		UnitID:         getInt(pm, "unit_id", 0),
		LotID:          getOptionalInt(pm, "lot_id"),
		Quantity:       quantity,
		SupplierID:     getOptionalInt(pm, "supplier_id"),
		SupplierName:   getWorkflowStringPtr(pm, "supplier_name"),
		SourceType:     getWorkflowStringPtr(pm, "source_type"),
		SourceID:       getOptionalInt(pm, "source_id"),
		SourceLineID:   getOptionalInt(pm, "source_line_id"),
		IdempotencyKey: getString(pm, "idempotency_key"),
		OccurredAt:     optionalTimeValue(occurredAt),
		Note:           getWorkflowStringPtr(pm, "note"),
	}, true
}

func operationalFactFilterFromParams(pm map[string]any) (biz.OperationalFactFilter, bool) {
	dateFrom, ok := getOptionalJSONRPCDateFilter(pm, "date_from")
	if !ok {
		return biz.OperationalFactFilter{}, false
	}
	dateTo, ok := getOptionalJSONRPCDateFilter(pm, "date_to")
	if !ok {
		return biz.OperationalFactFilter{}, false
	}
	return biz.OperationalFactFilter{
		Status:         getString(pm, "status"),
		FactType:       getString(pm, "fact_type"),
		Keyword:        getString(pm, "keyword"),
		DateField:      getString(pm, "date_field"),
		DateFrom:       dateFrom,
		DateTo:         dateTo,
		SubjectType:    getString(pm, "subject_type"),
		SubjectID:      getInt(pm, "subject_id", 0),
		WarehouseID:    getInt(pm, "warehouse_id", 0),
		LotID:          getInt(pm, "lot_id", 0),
		SourceType:     getString(pm, "source_type"),
		SourceID:       getInt(pm, "source_id", 0),
		CustomerID:     getInt(pm, "customer_id", 0),
		ProductID:      getInt(pm, "product_id", 0),
		ProductSkuID:   getInt(pm, "product_sku_id", 0),
		CounterpartyID: getInt(pm, "counterparty_id", 0),
		Limit:          getInt(pm, "limit", 50),
		Offset:         getInt(pm, "offset", 0),
	}, true
}

func operationalFactShipmentFilterFromParams(pm map[string]any) (biz.OperationalFactFilter, bool) {
	filter, ok := operationalFactFilterFromParams(pm)
	if !ok {
		return biz.OperationalFactFilter{}, false
	}
	filter.SortBy, ok = productionOrderOptionalExactString(pm, "sort_by")
	if !ok {
		return biz.OperationalFactFilter{}, false
	}
	filter.SortDirection, ok = productionOrderOptionalExactString(pm, "sort_direction")
	return filter, ok
}

func getOptionalInt(pm map[string]any, key string) *int {
	value := getInt(pm, key, 0)
	if value <= 0 {
		return nil
	}
	return &value
}

func getOptionalNonNegativeInt(pm map[string]any, key string) *int {
	if _, ok := pm[key]; !ok {
		return nil
	}
	value := getInt(pm, key, -1)
	if value < 0 {
		return nil
	}
	return &value
}

func optionalTimeValue(value *time.Time) time.Time {
	if value == nil {
		return time.Time{}
	}
	return *value
}

func invalidParamResult() *v1.JsonrpcResult {
	return &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: errcode.InvalidParam.Message}
}

func okData(data map[string]any) *v1.JsonrpcResult {
	payload := newDataStruct(data)
	if payload == nil {
		return &v1.JsonrpcResult{Code: errcode.Internal.Code, Message: errcode.Internal.Message}
	}
	return &v1.JsonrpcResult{Code: errcode.OK.Code, Message: errcode.OK.Message, Data: payload}
}

func operationalFactStatusMutationFromParams(
	pm map[string]any,
	actorID int,
	requireReason bool,
) (*biz.OperationalFactStatusMutation, bool) {
	id, ok := getRequiredJSONRPCPositiveInt(pm, "id")
	if !ok {
		return nil, false
	}
	expectedVersion, ok := getRequiredJSONRPCPositiveInt(pm, "expected_version")
	if !ok || actorID <= 0 {
		return nil, false
	}
	reason := ""
	if requireReason {
		value, exists := pm["reason"]
		raw, stringOK := value.(string)
		reason = strings.TrimSpace(raw)
		if !exists || !stringOK || reason == "" || len([]rune(reason)) > 255 {
			return nil, false
		}
	}
	return &biz.OperationalFactStatusMutation{
		ID:              id,
		ExpectedVersion: expectedVersion,
		ActorID:         actorID,
		Reason:          reason,
	}, true
}

func unknownOperationalFactResult(method string) *v1.JsonrpcResult {
	return &v1.JsonrpcResult{Code: errcode.UnknownMethod.Code, Message: fmt.Sprintf("未知业务事实接口 method=%s", method)}
}

func (d *jsonrpcDispatcher) mapOperationalFactError(ctx context.Context, err error) *v1.JsonrpcResult {
	if result := canceledRequestResult(ctx, err); result != nil {
		return result
	}
	if result := d.operationalFactErrorResult(ctx, err); result != nil {
		return result
	}
	d.log.WithContext(ctx).Errorf("[operational_fact] internal err=%v", err)
	return &v1.JsonrpcResult{Code: errcode.Internal.Code, Message: errcode.Internal.Message}
}

func (d *jsonrpcDispatcher) operationalFactErrorResult(ctx context.Context, err error) *v1.JsonrpcResult {
	if result := productionMaterialUsageErrorResult(err); result != nil {
		return result
	}
	if result := unitQuantityErrorResult(err); result != nil {
		return result
	}
	if result := warehouseClassificationError(err); result != nil {
		return result
	}
	l := d.log.WithContext(ctx)
	switch {
	case errors.Is(err, biz.ErrDataScopeForbidden):
		return &v1.JsonrpcResult{Code: errcode.PermissionDenied.Code, Message: "无权办理该仓库的业务记录"}
	case errors.Is(err, biz.ErrProcessRuntimeRequired):
		l.Warnf("[operational_fact] process runtime required err=%v", err)
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该动作必须通过业务流程任务办理，请刷新流程状态"}
	case errors.Is(err, biz.ErrProcessSourceLifecycleDependency):
		l.Warnf("[operational_fact] linked process blocks source lifecycle change err=%v", err)
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该单据仍有未收口的业务流程，请先在任务中心完成或驳回流程后再操作"}
	case errors.Is(err, biz.ErrIdempotencyConflict):
		l.Warnf("[operational_fact] idempotency payload conflict err=%v", err)
		return &v1.JsonrpcResult{Code: errcode.IdempotencyConflict.Code, Message: errcode.IdempotencyConflict.Message}
	case errors.Is(err, biz.ErrFinanceFactSourceConflict):
		l.Warnf("[operational_fact] active finance fact source conflict err=%v", err)
		return &v1.JsonrpcResult{Code: errcode.ResourceConflict.Code, Message: "该业务来源已生成同类型的有效财务记录"}
	case errors.Is(err, biz.ErrOperationalFactVersionConflict):
		l.Warnf("[operational_fact] lifecycle version conflict err=%v", err)
		return &v1.JsonrpcResult{Code: errcode.ResourceVersionConflict.Code, Message: "业务记录版本已变化，请刷新后重试"}
	case errors.Is(err, biz.ErrBadParam):
		l.Warnf("[operational_fact] invalid param err=%v", err)
		return invalidParamResult()
	case errors.Is(err, biz.ErrInventoryInsufficientStock):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "库存不足"}
	case errors.Is(err, biz.ErrInventoryLotStatusBlocked):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "批次状态不允许扣减"}
	case errors.Is(err, biz.ErrOperationalInboundLotRequired):
		return &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: "请选择已有批次或填写新批次号"}
	case errors.Is(err, biz.ErrCustomerNotFound):
		return &v1.JsonrpcResult{Code: errcode.ResourceNotFound.Code, Message: "所选客户不存在，请刷新后重新选择"}
	case errors.Is(err, biz.ErrCustomerInactive):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该客户已停用，不能用于新业务；历史单据仍保留原引用"}
	case errors.Is(err, biz.ErrMaterialNotFound):
		return &v1.JsonrpcResult{Code: errcode.ResourceNotFound.Code, Message: "所选材料不存在，请刷新后重新选择"}
	case errors.Is(err, biz.ErrMaterialInactive):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该材料已停用，不能新增引用；历史事实仍保留原引用"}
	case errors.Is(err, biz.ErrProductNotFound):
		return &v1.JsonrpcResult{Code: errcode.ResourceNotFound.Code, Message: "所选产品不存在，请刷新后重新选择"}
	case errors.Is(err, biz.ErrProductInactive):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该产品已停用，不能用于新业务；历史单据仍保留原引用"}
	case errors.Is(err, biz.ErrProductSKUNotFound):
		return &v1.JsonrpcResult{Code: errcode.ResourceNotFound.Code, Message: "所选产品规格不存在，请刷新后重新选择"}
	case errors.Is(err, biz.ErrProductSKUInactive):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该 SKU 已停用，不能用于新业务；历史单据仍保留原引用"}
	case errors.Is(err, biz.ErrSupplierNotFound):
		return &v1.JsonrpcResult{Code: errcode.ResourceNotFound.Code, Message: "所选供应商不存在，请刷新后重新选择"}
	case errors.Is(err, biz.ErrSupplierInactive):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该供应商已停用，不能用于新业务；历史单据仍保留原引用"}
	case errors.Is(err, biz.ErrUnitNotFound):
		return &v1.JsonrpcResult{Code: errcode.ResourceNotFound.Code, Message: "所选单位不存在，请刷新后重新选择"}
	case errors.Is(err, biz.ErrUnitInactive):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该单位已停用，不能新增引用；历史单据仍保留原引用"}
	case errors.Is(err, biz.ErrWarehouseNotFound):
		return &v1.JsonrpcResult{Code: errcode.ResourceNotFound.Code, Message: "所选仓库不存在，请刷新后重新选择"}
	case errors.Is(err, biz.ErrWarehouseInactive):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该仓库已停用，不能用于新业务"}
	case errors.Is(err, biz.ErrProductionFactNotFound):
		return &v1.JsonrpcResult{Code: errcode.ResourceNotFound.Code, Message: "生产事实不存在"}
	case errors.Is(err, biz.ErrProductionExceptionNotFound):
		return &v1.JsonrpcResult{Code: errcode.ResourceNotFound.Code, Message: "生产异常审批不存在"}
	case errors.Is(err, biz.ErrProductionExceptionConflict):
		return &v1.JsonrpcResult{Code: errcode.ResourceConflict.Code, Message: "生产异常申请重复或审批状态已变化，请刷新后核对已有申请"}
	case errors.Is(err, biz.ErrProductionExceptionInvalidState):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "生产异常审批当前状态不允许此操作，请刷新后核对"}
	case errors.Is(err, biz.ErrProductionExceptionSourceInvalid), errors.Is(err, biz.ErrProductionExceptionApprovalAmount):
		return &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: "生产异常来源或批准数量不符合当前业务状态"}
	case errors.Is(err, biz.ErrProductionExceptionSelfApproval):
		return &v1.JsonrpcResult{Code: errcode.PermissionDenied.Code, Message: "申请人不能审批或驳回自己的生产异常，请交由其他有权岗位办理"}
	case errors.Is(err, biz.ErrProductionExceptionCancelOwner):
		return &v1.JsonrpcResult{Code: errcode.PermissionDenied.Code, Message: "只有生产异常申请人可以撤回尚未审批的申请"}
	case errors.Is(err, biz.ErrProductionExceptionWIPDependency):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该在制批次已有返工或下游批次，不能再执行或撤销本次异常处置"}
	case errors.Is(err, biz.ErrProductionExceptionFactDependency):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该在制批次已支撑完工入库，请先取消相关完工事实后再撤销让步"}
	case errors.Is(err, biz.ErrProductionExceptionAllowanceUsed):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该超领额度已被领料使用；请先冲正超出原计划的领料记录后再撤销额度"}
	case errors.Is(err, biz.ErrProductionOrderNotFound):
		return &v1.JsonrpcResult{Code: errcode.ResourceNotFound.Code, Message: "生产订单不存在"}
	case errors.Is(err, biz.ErrProductionOrderFactSourceInvalid):
		return &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: "生产订单明细与完工来源不一致，请刷新订单后重试"}
	case errors.Is(err, biz.ErrProductionOrderMaterialRequirementNotFound):
		return &v1.JsonrpcResult{Code: errcode.ResourceNotFound.Code, Message: "生产订单物料需求不存在，请刷新订单后重试"}
	case errors.Is(err, biz.ErrProductionOrderMaterialRequirementInvalid):
		return &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: "生产订单物料需求与订单、材料或单位不一致，请刷新订单后重试"}
	case errors.Is(err, biz.ErrProductionOrderMaterialRequirementsNeedReview):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该历史生产订单缺少完整的物料需求快照，请复核后再领料"}
	case errors.Is(err, biz.ErrProductionOrderInvalidState):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "生产订单当前状态不允许登记或确认生产记录"}
	case errors.Is(err, biz.ErrProductionWIPInvalidTransition):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "在制批次尚未检验放行或状态已变化，不能办理成品收仓，请刷新后核对检验结果"}
	case errors.Is(err, biz.ErrProductionOrderQuantityExceeded):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "本次完工将超过生产订单明细剩余可完工数量"}
	case errors.Is(err, biz.ErrProductionReworkSourceInvalid):
		return &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: "返工来源与原完工记录不一致，请刷新后重试"}
	case errors.Is(err, biz.ErrProductionReworkHandover):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "请由仓库核对原仓、批次和实物数量，再由另一位生产人员确认返工"}
	case errors.Is(err, biz.ErrProductionReworkHandoverLocked):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "仓库已核对实物，需要修改请先取消返工草稿，再重新发起"}
	case errors.Is(err, biz.ErrProductionReworkSourceState):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "原完工记录尚未过账或已取消，不能办理返工"}
	case errors.Is(err, biz.ErrProductionReworkQuantityExceeded):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "本次返工数量将超过来源完工批次剩余可返工数量"}
	case errors.Is(err, biz.ErrProductionReworkDependency):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该完工记录已有未取消的返工，请先取消返工后再撤销完工"}
	case errors.Is(err, biz.ErrProductionReworkExecutionDependency):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "返工批次已经开始、拆分、流转、质检或补完工，不能再取消；请按当前返工进度继续办理"}
	case errors.Is(err, biz.ErrOutsourcingFactNotFound):
		return &v1.JsonrpcResult{Code: errcode.ResourceNotFound.Code, Message: "委外事实不存在"}
	case errors.Is(err, biz.ErrOutsourcingDispositionNotFound):
		return &v1.JsonrpcResult{Code: errcode.ResourceNotFound.Code, Message: "委外回货异常处置不存在"}
	case errors.Is(err, biz.ErrOutsourcingDispositionConflict):
		return &v1.JsonrpcResult{Code: errcode.ResourceConflict.Code, Message: "委外回货异常处置已被其他人处理，请刷新后重试"}
	case errors.Is(err, biz.ErrOutsourcingDispositionState):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "委外回货异常处置状态已变化，请刷新后重试"}
	case errors.Is(err, biz.ErrOutsourcingDispositionSourceInvalid):
		return &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: "委外回货、质检或返工批次来源不一致"}
	case errors.Is(err, biz.ErrOutsourcingOrderNotFound), errors.Is(err, biz.ErrOutsourcingOrderItemNotFound):
		return &v1.JsonrpcResult{Code: errcode.ResourceNotFound.Code, Message: "委外合同或明细不存在"}
	case errors.Is(err, biz.ErrOutsourcingOrderFactSourceInvalid):
		return &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: "委外记录与合同明细不一致，请刷新来源后重试"}
	case errors.Is(err, biz.ErrOutsourcingOrderFactInvalidState):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "委外合同或明细当前状态不允许登记或确认"}
	case errors.Is(err, biz.ErrOutsourcingOrderFactQuantityExceeded):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "本次数量将超过委外合同明细剩余可办理数量"}
	case errors.Is(err, biz.ErrProductionWIPOutsourcingSourceDependency):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该外发发料已用于在制生产，撤销后将不足，不能取消"}
	case errors.Is(err, biz.ErrOutsourcingReturnQualityDependency):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该委外回货已有未取消的质检单，请先完成或取消质检后再撤销回货"}
	case errors.Is(err, biz.ErrOutsourcingReturnFinanceDependency):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该委外回货已有未取消的应付记录，请先取消应付后再撤销回货"}
	case errors.Is(err, biz.ErrOutsourcingStageReturnRequired):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "工序委外请在对应生产批次办理回货，加工费从已验收的合同生成应付"}
	case errors.Is(err, biz.ErrOutsourcingStageNotAccepted):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该合同的委外工序尚未全部验收，请先完成工序回货与质检"}
	case errors.Is(err, biz.ErrOutsourcingReturnQualityPending):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该委外回货尚未完成合格或让步接收判定，不能生成应付"}
	case errors.Is(err, biz.ErrOutsourcingReturnQualityRejected):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该委外回货质检不合格，请先完成返工、退回等质量处置"}
	case errors.Is(err, biz.ErrShipmentNotFound), errors.Is(err, biz.ErrShipmentItemNotFound):
		return &v1.JsonrpcResult{Code: errcode.ResourceNotFound.Code, Message: "出货单或出货行不存在"}
	case errors.Is(err, biz.ErrShipmentSourceMismatch):
		return &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: "出货来源与销售订单、客户或订单行不一致，请刷新来源后重试"}
	case errors.Is(err, biz.ErrShipmentOrderNotActive):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "销售订单尚未生效或已关闭，不能确认出货"}
	case errors.Is(err, biz.ErrShipmentQuantityExceeded):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "本次出货将超过销售订单行剩余可出货数量"}
	case errors.Is(err, biz.ErrShipmentReservationSplit):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "本次出货小于对应的原子预留数量，请先释放并按本次出货数量重建预留"}
	case errors.Is(err, biz.ErrShipmentFinanceDependency):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该出货单已有未取消的应收或发票记录，请先取消相关财务记录"}
	case errors.Is(err, biz.ErrShipmentDraftDependency):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该出货草稿已进入质检或出货审批流程，内容已冻结；请取消后重新登记"}
	case errors.Is(err, biz.ErrShipmentQualityPending):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该出货单已有待检或在检的出货前成品检验，请先完成检验判定"}
	case errors.Is(err, biz.ErrShipmentQualityRejected):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该出货单的出货前成品检验不合格，请先完成质量处置"}
	case errors.Is(err, biz.ErrShipmentPackingPending):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "本次出货超过可发数量，请先完成对应成品的检验、查货和包装"}
	case errors.Is(err, biz.ErrShipmentFinanceReleaseRequired):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "出货财务审批尚未通过，不能确认出货"}
	case errors.Is(err, biz.ErrShipmentFinanceReleaseConflict):
		return &v1.JsonrpcResult{Code: errcode.ResourceVersionConflict.Code, Message: "出货财务审批版本已变化，请刷新后重试"}
	case errors.Is(err, biz.ErrShipmentReleaseRequired):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "请先在出货单提交出货放行，再确认出货"}
	case errors.Is(err, biz.ErrShipmentReleasePending):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "出货放行任务尚未完成，请先完成或解除阻塞"}
	case errors.Is(err, biz.ErrShipmentReleaseRejected):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "出货放行任务已退回，请取消当前出货单后重新登记"}
	case errors.Is(err, biz.ErrShipmentCancellationProcessActive):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该出货单仍有进行中的成品出货流程，请先完成流程后再取消"}
	case errors.Is(err, biz.ErrShipmentCancellationTaskActive):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "出货放行任务尚未结束，请先完成或退回放行待办，再取消出货单"}
	case errors.Is(err, biz.ErrProductionExceptionTaskRequired):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该返工记录缺少来源生成的异常协同任务，请联系管理员核对"}
	case errors.Is(err, biz.ErrProductionExceptionTaskActive):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "请先完成或退回生产异常任务，再取消已确认的返工记录"}
	case errors.Is(err, biz.ErrStockReservationNotFound):
		return &v1.JsonrpcResult{Code: errcode.ResourceNotFound.Code, Message: "库存预留不存在"}
	case errors.Is(err, biz.ErrStockReservationSourceMismatch):
		return &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: "库存预留与销售订单或订单行不一致，请刷新来源后重试"}
	case errors.Is(err, biz.ErrStockReservationQuantityExceeded):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "预留数量与已出货数量合计超过销售订单行数量"}
	case errors.Is(err, biz.ErrFinanceFactNotFound):
		return &v1.JsonrpcResult{Code: errcode.ResourceNotFound.Code, Message: "财务事实不存在"}
	case errors.Is(err, biz.ErrFinanceFactSourceInvalid):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "财务记录缺少有效业务来源，不能过账或结清"}
	case errors.Is(err, biz.ErrFinanceFactShipmentAmountInvalid):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "出货金额快照不完整或币种不一致，不能生成财务记录"}
	case errors.Is(err, biz.ErrFinanceFactPaymentTermMissing):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "销售订单未填写账期天数，请先补齐后再生成应收"}
	case errors.Is(err, biz.ErrFinanceFactInvoiceCategoryMissing):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "请选择发票类别"}
	case errors.Is(err, biz.ErrFinanceFactSourceAmountInvalid):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "来源单据金额不完整或有效金额不大于零，不能生成财务记录"}
	case errors.Is(err, biz.ErrPurchaseReceiptInboundIncomplete):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "收货单仍有未入库或未处置的明细，请完成后再生成应付"}
	case errors.Is(err, biz.ErrPurchaseReceiptNotFound):
		return d.purchaseErrorResult(ctx, err)
	case errors.Is(err, biz.ErrPurchaseReceiptFinanceDependency):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该采购入库已有未取消的应付记录，请先取消应付后再更正或撤销来源"}
	case errors.Is(err, biz.ErrFinanceReconciliationDependency):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该财务记录已有未取消的单笔核对，请先取消核对记录"}
	case errors.Is(err, biz.ErrFinanceAllocationDependency):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该财务记录已有未冲正的收付款核销，请先冲正对应收付款"}
	case errors.Is(err, biz.ErrFinanceCreditNoteDependency):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该财务记录已有未反向的贷项或红冲，请先完成反向处理"}
	case errors.Is(err, biz.ErrFinanceReconciliationSourceInvalid):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该财务记录当前不能生成单笔核对，请确认已过账且往来方和金额完整"}
	case errors.Is(err, biz.ErrFinanceFactSettlementNotAllowed):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该类财务记录不支持结清操作"}
	default:
		return nil
	}
}

func optionalIntToAny(value *int) any {
	if value == nil {
		return nil
	}
	return *value
}

func optionalStringToAny(value *string) any {
	if value == nil {
		return nil
	}
	return *value
}

func productionMaterialUsageErrorResult(err error) *v1.JsonrpcResult {
	switch {
	case errors.Is(err, biz.ErrProductionSchedulingRejected):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "排产已退回，不能继续投入。请联系计划员核对生产订单并撤回未执行的安排"}
	case errors.Is(err, biz.ErrProductionOrderSchedulingTaskRequired):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "生产订单缺少有效排产任务，请先核对下达记录"}
	case errors.Is(err, biz.ErrProductionOrderMaterialIssueQuantityExceeded):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "普通领料与委外发料合计超过可领数量，请核对已发数量或先办理超领审批"}
	case errors.Is(err, biz.ErrProductionMaterialReturnSource):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "原领料缺少有效的已过账出库凭证或原出库批次，无法退仓"}
	case errors.Is(err, biz.ErrProductionMaterialReturnNotReady):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该生产行尚未全部完成手工工序，或仍有在制批次需要用料，请完成后再退仓"}
	case errors.Is(err, biz.ErrProductionMaterialReturnQuantity):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "退仓数量超过原领料可退量，请核对已登记的退仓记录"}
	case errors.Is(err, biz.ErrProductionMaterialReturnLinked):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "原领料已有有效退仓记录，请先处理关联退仓，再冲正原领料"}
	default:
		return nil
	}
}
