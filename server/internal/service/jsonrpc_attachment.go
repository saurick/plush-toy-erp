package service

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"maps"
	"math"
	"slices"
	"strings"

	v1 "server/api/jsonrpc/v1"
	"server/internal/biz"
	"server/internal/errcode"

	"google.golang.org/protobuf/types/known/structpb"
)

func (d *jsonrpcDispatcher) handleBusinessAttachment(
	ctx context.Context,
	method, id string,
	params *structpb.Struct,
) (string, *v1.JsonrpcResult, error) {
	pm := map[string]any{}
	if params != nil {
		pm = params.AsMap()
	}
	if _, res := d.requireAdmin(ctx); res != nil {
		return id, res, nil
	}
	if d.attachmentUC == nil {
		return id, &v1.JsonrpcResult{Code: errcode.Internal.Code, Message: errcode.Internal.Message}, nil
	}

	switch method {
	case "list_document_product_previews":
		return id, d.listDocumentProductPreviews(ctx, pm), nil
	case "list_product_image_references":
		if res := d.requireBusinessAttachmentOwnerPermission(ctx, biz.BusinessAttachmentOwnerProduct, false); res != nil {
			return id, res, nil
		}
		ids, ok := businessAttachmentImageReferenceIDs(pm["product_ids"])
		if !ok {
			return id, d.mapBusinessAttachmentError(ctx, biz.ErrBadParam), nil
		}
		refs, err := d.attachmentUC.ListProductImageReferences(ctx, ids)
		if err != nil {
			return id, d.mapBusinessAttachmentError(ctx, err), nil
		}
		items := make([]any, 0, len(refs))
		for productID, attachmentID := range refs {
			items = append(items, map[string]any{"product_id": productID, "image_attachment_id": attachmentID})
		}
		return id, &v1.JsonrpcResult{Code: errcode.OK.Code, Message: errcode.OK.Message, Data: newDataStruct(map[string]any{"images": items})}, nil
	case "list_material_image_references":
		if res := d.requireBusinessAttachmentOwnerPermission(ctx, biz.BusinessAttachmentOwnerMaterial, false); res != nil {
			return id, res, nil
		}
		ids, ok := businessAttachmentImageReferenceIDs(pm["material_ids"])
		if !ok {
			return id, d.mapBusinessAttachmentError(ctx, biz.ErrBadParam), nil
		}
		refs, err := d.attachmentUC.ListMaterialImageReferences(ctx, ids)
		if err != nil {
			return id, d.mapBusinessAttachmentError(ctx, err), nil
		}
		items := make([]any, 0, len(refs))
		for _, materialID := range slices.Sorted(maps.Keys(refs)) {
			items = append(items, map[string]any{"material_id": materialID, "image_attachment_id": refs[materialID]})
		}
		return id, &v1.JsonrpcResult{Code: errcode.OK.Code, Message: errcode.OK.Message, Data: newDataStruct(map[string]any{"images": items})}, nil
	case "list_attachments":
		ownerType := biz.NormalizeBusinessAttachmentOwnerType(getString(pm, "owner_type"))
		ownerID := getInt(pm, "owner_id", 0)
		if res := d.requireBusinessAttachmentOwnerAccess(ctx, ownerType, ownerID, false); res != nil {
			return id, res, nil
		}
		if _, res := d.authorizeWorkflowAttachmentTaskAccess(ctx, ownerType, ownerID, 0, false); res != nil {
			return id, res, nil
		}
		items, err := d.attachmentUC.ListBusinessAttachments(ctx, ownerType, ownerID)
		if err != nil {
			return id, d.mapBusinessAttachmentError(ctx, err), nil
		}
		return id, &v1.JsonrpcResult{Code: errcode.OK.Code, Message: errcode.OK.Message, Data: newDataStruct(map[string]any{
			"attachments": businessAttachmentsToAny(items, false),
		})}, nil
	case "upload_attachment":
		ownerType := biz.NormalizeBusinessAttachmentOwnerType(getString(pm, "owner_type"))
		ownerID := getInt(pm, "owner_id", 0)
		expectedVersion, expectedVersionOK := positiveSafeIntegerParam(pm, "expected_version")
		if ownerType == biz.BusinessAttachmentOwnerWorkflowTask && !expectedVersionOK {
			return id, &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: errcode.InvalidParam.Message}, nil
		}
		if res := d.requireBusinessAttachmentOwnerAccess(ctx, ownerType, ownerID, true); res != nil {
			return id, res, nil
		}
		if res := d.requireBusinessAttachmentOwnerModuleEnabled(ctx, getString(pm, "customer_key"), ownerType); res != nil {
			return id, res, nil
		}
		workflowGuard, accessRes := d.authorizeWorkflowAttachmentTaskAccess(ctx, ownerType, ownerID, expectedVersion, true)
		if accessRes != nil {
			return id, accessRes, nil
		}
		uploadedBy := 0
		uploadedByUsername := ""
		uploadedByDisplayName := ""
		if workflowGuard != nil {
			uploadedBy = workflowGuard.ActorID
			uploadedByUsername = workflowGuard.ActorUsername
			uploadedByDisplayName = workflowGuard.ActorDisplayName
		} else {
			admin, res := d.CurrentAdmin(ctx)
			if res != nil {
				return id, res, nil
			}
			uploadedBy = admin.ID
			uploadedByUsername = admin.Username
			uploadedByDisplayName = admin.DisplayName
		}
		item, err := d.attachmentUC.UploadBusinessAttachment(ctx, &biz.BusinessAttachmentUploadInput{
			OwnerType:      ownerType,
			OwnerID:        ownerID,
			AttachmentType: getString(pm, "attachment_type"),
			SlotKey:        optionalStringFromParams(pm, "slot_key"),
			FileName:       getString(pm, "file_name"),
			MimeType:       getString(pm, "mime_type"),
			ContentBase64:  getString(pm, "content_base64"),
			UploadedBy:     &uploadedBy,
			Note:           optionalStringFromParams(pm, "note"),
			WorkflowGuard:  workflowGuard,
		})
		if err != nil {
			return id, d.mapBusinessAttachmentError(ctx, err), nil
		}
		if item != nil && item.UploadedBy != nil && *item.UploadedBy == uploadedBy {
			if username := strings.TrimSpace(uploadedByUsername); username != "" {
				item.UploadedByUsername = &username
			}
			if displayName := strings.TrimSpace(uploadedByDisplayName); displayName != "" {
				item.UploadedByDisplayName = &displayName
			}
		}
		return id, &v1.JsonrpcResult{Code: errcode.OK.Code, Message: errcode.OK.Message, Data: newDataStruct(map[string]any{
			"attachment": businessAttachmentToAny(item, false),
		})}, nil
	case "clear_product_image":
		if res := d.requireBusinessAttachmentOwnerPermission(ctx, biz.BusinessAttachmentOwnerProduct, true); res != nil {
			return id, res, nil
		}
		if res := d.requireBusinessAttachmentOwnerModuleEnabled(ctx, getString(pm, "customer_key"), biz.BusinessAttachmentOwnerProduct); res != nil {
			return id, res, nil
		}
		attachmentID := 0
		if _, present := pm["id"]; present {
			var ok bool
			attachmentID, ok = positiveSafeIntegerParam(pm, "id")
			if !ok {
				return id, &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: errcode.InvalidParam.Message}, nil
			}
		}
		if err := d.attachmentUC.ClearProductImage(ctx, getInt(pm, "owner_id", 0), getString(pm, "slot_key"), attachmentID); err != nil {
			return id, d.mapBusinessAttachmentError(ctx, err), nil
		}
		return id, &v1.JsonrpcResult{Code: errcode.OK.Code, Message: errcode.OK.Message, Data: newDataStruct(map[string]any{
			"cleared": true,
		})}, nil
	case "clear_material_image":
		if res := d.requireBusinessAttachmentOwnerPermission(ctx, biz.BusinessAttachmentOwnerMaterial, true); res != nil {
			return id, res, nil
		}
		if res := d.requireBusinessAttachmentOwnerModuleEnabled(ctx, getString(pm, "customer_key"), biz.BusinessAttachmentOwnerMaterial); res != nil {
			return id, res, nil
		}
		materialID, materialOK := positiveSafeIntegerParam(pm, "material_id")
		attachmentID, attachmentOK := positiveSafeIntegerParam(pm, "id")
		if !materialOK || !attachmentOK {
			return id, d.mapBusinessAttachmentError(ctx, biz.ErrBadParam), nil
		}
		if err := d.attachmentUC.ClearMaterialImage(ctx, materialID, attachmentID); err != nil {
			return id, d.mapBusinessAttachmentError(ctx, err), nil
		}
		return id, &v1.JsonrpcResult{Code: errcode.OK.Code, Message: errcode.OK.Message, Data: newDataStruct(map[string]any{
			"cleared": true,
		})}, nil
	case "withdraw_attachment":
		attachmentID, attachmentIDOK := positiveSafeIntegerParam(pm, "id")
		if !attachmentIDOK {
			return id, &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: errcode.InvalidParam.Message}, nil
		}
		item, err := d.attachmentUC.GetBusinessAttachmentMetadata(ctx, attachmentID)
		if err != nil {
			return id, d.mapBusinessAttachmentError(ctx, err), nil
		}
		rawWithdrawalReason, reasonIsString := pm["reason"].(string)
		if !reasonIsString {
			return id, d.mapBusinessAttachmentError(ctx, biz.ErrBusinessAttachmentWithdrawalReasonInvalid), nil
		}
		withdrawalReason, err := biz.NormalizeBusinessAttachmentWithdrawalReason(rawWithdrawalReason)
		if err != nil {
			return id, d.mapBusinessAttachmentError(ctx, err), nil
		}
		if item.WithdrawnAt != nil {
			if res := d.requireBusinessAttachmentOwnerAccess(ctx, item.OwnerType, item.OwnerID, false); res != nil {
				return id, res, nil
			}
			if _, res := d.authorizeWorkflowAttachmentTaskAccess(ctx, item.OwnerType, item.OwnerID, 0, false); res != nil {
				return id, res, nil
			}
			admin, res := d.CurrentAdmin(ctx)
			if res != nil {
				return id, res, nil
			}
			if item.WithdrawnBy == nil || *item.WithdrawnBy != admin.ID ||
				item.WithdrawalReason == nil || *item.WithdrawalReason != withdrawalReason {
				return id, d.mapBusinessAttachmentError(ctx, biz.ErrBusinessAttachmentWithdrawn), nil
			}
			if username := strings.TrimSpace(admin.Username); username != "" {
				item.WithdrawnByUsername = &username
			}
			if displayName := strings.TrimSpace(admin.DisplayName); displayName != "" {
				item.WithdrawnByDisplayName = &displayName
			}
			return id, &v1.JsonrpcResult{Code: errcode.OK.Code, Message: errcode.OK.Message, Data: newDataStruct(map[string]any{
				"attachment": businessAttachmentToAny(item, false),
			})}, nil
		}
		expectedVersion, expectedVersionOK := positiveSafeIntegerParam(pm, "expected_version")
		if item.OwnerType == biz.BusinessAttachmentOwnerWorkflowTask && !expectedVersionOK {
			return id, &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: errcode.InvalidParam.Message}, nil
		}
		if res := d.requireBusinessAttachmentWithdrawalAccess(ctx, item.OwnerType, item.OwnerID); res != nil {
			return id, res, nil
		}
		if res := d.requireBusinessAttachmentOwnerModuleEnabled(ctx, getString(pm, "customer_key"), item.OwnerType); res != nil {
			return id, res, nil
		}
		workflowGuard, accessRes := d.authorizeWorkflowAttachmentTaskAccess(
			ctx,
			item.OwnerType,
			item.OwnerID,
			expectedVersion,
			true,
		)
		if accessRes != nil {
			return id, accessRes, nil
		}
		withdrawnBy := 0
		withdrawnByUsername := ""
		withdrawnByDisplayName := ""
		if workflowGuard != nil {
			withdrawnBy = workflowGuard.ActorID
			withdrawnByUsername = workflowGuard.ActorUsername
			withdrawnByDisplayName = workflowGuard.ActorDisplayName
		} else {
			admin, res := d.CurrentAdmin(ctx)
			if res != nil {
				return id, res, nil
			}
			withdrawnBy = admin.ID
			withdrawnByUsername = admin.Username
			withdrawnByDisplayName = admin.DisplayName
		}
		item, err = d.attachmentUC.WithdrawBusinessAttachment(ctx, &biz.BusinessAttachmentWithdrawInput{
			Attachment:    item,
			Reason:        withdrawalReason,
			WithdrawnBy:   withdrawnBy,
			WorkflowGuard: workflowGuard,
		})
		if err != nil {
			return id, d.mapBusinessAttachmentError(ctx, err), nil
		}
		if username := strings.TrimSpace(withdrawnByUsername); username != "" {
			item.WithdrawnByUsername = &username
		}
		if displayName := strings.TrimSpace(withdrawnByDisplayName); displayName != "" {
			item.WithdrawnByDisplayName = &displayName
		}
		return id, &v1.JsonrpcResult{Code: errcode.OK.Code, Message: errcode.OK.Message, Data: newDataStruct(map[string]any{
			"attachment": businessAttachmentToAny(item, false),
		})}, nil
	case "download_attachment":
		variant := getString(pm, "variant")
		if raw, exists := pm["variant"]; exists {
			if _, ok := raw.(string); !ok {
				return id, &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: "图片查看方式无效"}, nil
			}
		}
		if variant != "" && variant != "thumbnail" {
			return id, &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: "图片查看方式无效"}, nil
		}
		item, err := d.attachmentUC.GetBusinessAttachmentMetadata(ctx, getInt(pm, "id", 0))
		if err != nil {
			return id, d.mapBusinessAttachmentError(ctx, err), nil
		}
		if res := d.requireBusinessAttachmentOwnerAccess(ctx, item.OwnerType, item.OwnerID, false); res != nil {
			return id, res, nil
		}
		if _, res := d.authorizeWorkflowAttachmentTaskAccess(ctx, item.OwnerType, item.OwnerID, 0, false); res != nil {
			return id, res, nil
		}
		if variant == "thumbnail" && !biz.IsBusinessAttachmentReferenceImage(item.OwnerType, item.AttachmentType) {
			return id, d.mapBusinessAttachmentError(ctx, biz.ErrBadParam), nil
		}
		content, err := d.attachmentUC.GetBusinessAttachmentContent(ctx, item)
		if err != nil {
			return id, d.mapBusinessAttachmentError(ctx, err), nil
		}
		if variant == "thumbnail" {
			thumbnail, err := biz.BusinessAttachmentImageThumbnail(item, content)
			if err != nil {
				if item.OwnerType == biz.BusinessAttachmentOwnerMaterial {
					err = biz.ErrBusinessAttachmentContentInvalid
				}
				return id, d.mapBusinessAttachmentError(ctx, err), nil
			}
			return id, &v1.JsonrpcResult{Code: errcode.OK.Code, Message: errcode.OK.Message, Data: newDataStruct(map[string]any{
				"attachment": map[string]any{"id": item.ID, "owner_type": item.OwnerType, "owner_id": item.OwnerID, "mime_type": "image/png", "content_base64": base64.StdEncoding.EncodeToString(thumbnail)},
			})}, nil
		}
		if res := d.auditSensitiveRead(ctx, biz.AuditAttachmentDownload, item.ID, 1); res != nil {
			return id, res, nil
		}
		item.Content = content
		return id, &v1.JsonrpcResult{Code: errcode.OK.Code, Message: errcode.OK.Message, Data: newDataStruct(map[string]any{
			"attachment": businessAttachmentToAny(item, true),
		})}, nil
	default:
		return id, &v1.JsonrpcResult{
			Code:    errcode.UnknownMethod.Code,
			Message: fmt.Sprintf("未知 attachment 接口 method=%s", method),
		}, nil
	}
}

func businessAttachmentImageReferenceIDs(raw any) ([]int, bool) {
	values, ok := raw.([]any)
	if !ok || len(values) == 0 || len(values) > 80 {
		return nil, false
	}
	ids := make([]int, 0, len(values))
	for _, value := range values {
		id, valid := positiveSafeIntegerParam(map[string]any{"id": value}, "id")
		if !valid {
			return nil, false
		}
		ids = append(ids, id)
	}
	return ids, true
}

func positiveSafeIntegerParam(pm map[string]any, key string) (int, bool) {
	raw, ok := pm[key]
	if !ok {
		return 0, false
	}
	value, ok := raw.(float64)
	if !ok || value <= 0 || value > float64(1<<53-1) || math.Trunc(value) != value {
		return 0, false
	}
	return int(value), true
}

func (d *jsonrpcDispatcher) authorizeWorkflowAttachmentTaskAccess(
	ctx context.Context,
	ownerType string,
	ownerID int,
	expectedVersion int,
	write bool,
) (*biz.WorkflowAttachmentWriteGuard, *v1.JsonrpcResult) {
	if ownerType != biz.BusinessAttachmentOwnerWorkflowTask {
		return nil, nil
	}
	if d.workflowUC == nil || ownerID <= 0 || (write && expectedVersion <= 0) {
		return nil, &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: errcode.InvalidParam.Message}
	}
	requiredPermission := biz.PermissionWorkflowTaskRead
	if write {
		requiredPermission = biz.PermissionWorkflowTaskUpdate
	}
	if res := d.RequireAdminRBACPermission(ctx, requiredPermission); res != nil {
		return nil, res
	}
	task, err := d.workflowUC.GetTask(ctx, ownerID)
	if err != nil {
		return nil, d.mapWorkflowError(ctx, err)
	}
	admin, res := d.CurrentAdmin(ctx)
	if res != nil {
		return nil, res
	}

	scopeAdmin := admin
	if write && admin.IsSuperAdmin {
		regularAdmin := *admin
		regularAdmin.IsSuperAdmin = false
		scopeAdmin = &regularAdmin
	}
	visibility := d.workflowTaskRoleVisibilityForTask(ctx, scopeAdmin, task, requiredPermission)
	if !visibility.Valid || !workflowAdminCanViewTask(admin, task, visibility.RoleKeys) {
		return nil, &v1.JsonrpcResult{Code: errcode.PermissionDenied.Code, Message: errcode.PermissionDenied.Message}
	}
	if !write {
		return nil, nil
	}
	if !workflowAdminCanWriteTaskAttachment(scopeAdmin, task, visibility.RoleKeys) {
		return nil, &v1.JsonrpcResult{Code: errcode.PermissionDenied.Code, Message: errcode.PermissionDenied.Message}
	}
	return &biz.WorkflowAttachmentWriteGuard{
		ExpectedVersion:      expectedVersion,
		ActorID:              admin.ID,
		ActorUsername:        admin.Username,
		ActorDisplayName:     admin.DisplayName,
		VisibleOwnerRoleKeys: append([]string(nil), visibility.RoleKeys...),
	}, nil
}

// workflowAdminCanWriteTaskAttachment checks the task's writable row scope without
// coupling attachment evidence mutations to a workflow status transition.
func workflowAdminCanWriteTaskAttachment(admin *biz.AdminUser, task *biz.WorkflowTask, visibleOwnerRoleKeys []string) bool {
	if admin == nil || admin.Disabled || task == nil ||
		!biz.IsKnownWorkflowTaskState(task.TaskStatusKey) ||
		biz.IsTerminalWorkflowTaskStatus(task.TaskStatusKey) {
		return false
	}
	if task.AssigneeID != nil {
		return *task.AssigneeID == admin.ID &&
			workflowAssignedRuntimeTaskScopeMatched(task, visibleOwnerRoleKeys)
	}
	if workflowReleasedAssigneeFallbackMatched(admin, task, visibleOwnerRoleKeys) {
		return true
	}
	return workflowOwnerRoleVisible(task.OwnerRoleKey, visibleOwnerRoleKeys)
}

func optionalStringFromParams(pm map[string]any, key string) *string {
	text := getString(pm, key)
	if text == "" {
		return nil
	}
	return &text
}

func (d *jsonrpcDispatcher) requireBusinessAttachmentOwnerModuleEnabled(ctx context.Context, customerKey string, ownerType string) *v1.JsonrpcResult {
	moduleKeys := businessAttachmentOwnerModuleKeys(ownerType)
	if len(moduleKeys) == 0 {
		return &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: errcode.InvalidParam.Message}
	}
	return d.requireCustomerConfigModulesEnabled(ctx, customerKey, moduleKeys...)
}

func (d *jsonrpcDispatcher) requireBusinessAttachmentOwnerAccess(ctx context.Context, ownerType string, ownerID int, write bool) *v1.JsonrpcResult {
	if ownerType != biz.BusinessAttachmentOwnerFinanceFact {
		if res := d.requireBusinessAttachmentOwnerPermission(ctx, ownerType, write); res != nil {
			return res
		}
		return d.requireBusinessAttachmentWarehouseAccess(ctx, ownerType, ownerID)
	}
	if d.financeFactUC == nil {
		return &v1.JsonrpcResult{Code: errcode.Internal.Code, Message: errcode.Internal.Message}
	}
	var scope biz.FinanceFactAccessScope
	var res *v1.JsonrpcResult
	if write {
		scope, res = d.financeFactConfirmAccessScope(ctx)
	} else {
		scope, res = d.financeFactReadAccessScope(ctx)
	}
	if res != nil {
		return res
	}
	return d.requireFinanceFactAccess(ctx, ownerID, scope)
}

func (d *jsonrpcDispatcher) requireBusinessAttachmentWarehouseAccess(ctx context.Context, ownerType string, ownerID int) *v1.JsonrpcResult {
	if ownerType != biz.BusinessAttachmentOwnerPurchaseReceipt {
		return nil
	}
	if d.inventoryUC == nil {
		return &v1.JsonrpcResult{Code: errcode.Internal.Code, Message: errcode.Internal.Message}
	}
	scope, res := d.currentWarehouseDataScope(ctx)
	if res != nil {
		return res
	}
	if _, err := d.inventoryUC.GetPurchaseReceiptForAccess(ctx, ownerID, scope); err != nil {
		return d.mapPurchaseError(ctx, err)
	}
	return nil
}

func (d *jsonrpcDispatcher) requireBusinessAttachmentOwnerPermission(ctx context.Context, ownerType string, write bool) *v1.JsonrpcResult {
	if !biz.IsBusinessAttachmentOwnerTypeAllowed(ownerType) {
		return &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: errcode.InvalidParam.Message}
	}
	// Finance attachments require the persisted owner's type, not a permission union.
	if ownerType == biz.BusinessAttachmentOwnerFinanceFact {
		return financeFactPermissionDeniedResult()
	}
	if ownerType == biz.BusinessAttachmentOwnerWorkflowTask {
		permission := biz.PermissionWorkflowTaskRead
		if write {
			permission = biz.PermissionWorkflowTaskUpdate
		}
		return d.RequireAdminRBACPermission(ctx, permission)
	}
	if write {
		return d.RequireAdminAnyPermission(ctx, businessAttachmentWritePermissions(ownerType)...)
	}
	return d.RequireAdminAnyPermission(ctx, businessAttachmentReadPermissions(ownerType)...)
}

func businessAttachmentOwnerModuleKeys(ownerType string) []string {
	switch ownerType {
	case biz.BusinessAttachmentOwnerSalesOrder:
		return []string{"sales_orders"}
	case biz.BusinessAttachmentOwnerPurchaseOrder:
		return []string{"purchase_orders"}
	case biz.BusinessAttachmentOwnerOutsourcingOrder, biz.BusinessAttachmentOwnerOutsourcingFact:
		return []string{"outsourcing_orders"}
	case biz.BusinessAttachmentOwnerPurchaseReceipt:
		return []string{"purchase_receipts"}
	case biz.BusinessAttachmentOwnerQualityInspection:
		return []string{"quality_inspections"}
	case biz.BusinessAttachmentOwnerShipment:
		return []string{"shipments"}
	case biz.BusinessAttachmentOwnerFinancePayment:
		return []string{"finance", "finance_payments"}
	case biz.BusinessAttachmentOwnerFinanceFact:
		return []string{"finance"}
	case biz.BusinessAttachmentOwnerProductionFact:
		return []string{"production"}
	case biz.BusinessAttachmentOwnerProduct:
		return []string{"products"}
	case biz.BusinessAttachmentOwnerMaterial:
		return []string{masterDataModuleKeyMaterials}
	case biz.BusinessAttachmentOwnerProductSKU:
		return []string{"products"}
	case biz.BusinessAttachmentOwnerBOMHeader:
		return []string{"material_bom"}
	case biz.BusinessAttachmentOwnerWorkflowTask:
		return []string{"workflow_tasks"}
	default:
		return nil
	}
}

func businessAttachmentReadPermissions(ownerType string) []string {
	switch ownerType {
	case biz.BusinessAttachmentOwnerFinancePayment:
		return []string{biz.PermissionFinancePaymentRead}
	case biz.BusinessAttachmentOwnerSalesOrder:
		return []string{biz.PermissionSalesOrderRead}
	case biz.BusinessAttachmentOwnerPurchaseOrder:
		return []string{biz.PermissionPurchaseOrderRead}
	case biz.BusinessAttachmentOwnerOutsourcingOrder:
		return []string{biz.PermissionOutsourcingOrderRead}
	case biz.BusinessAttachmentOwnerPurchaseReceipt:
		return []string{biz.PermissionPurchaseReceiptRead, biz.PermissionWarehouseInboundRead}
	case biz.BusinessAttachmentOwnerQualityInspection:
		return []string{biz.PermissionQualityInspectionRead}
	case biz.BusinessAttachmentOwnerShipment:
		return []string{biz.PermissionShipmentRead}
	case biz.BusinessAttachmentOwnerProductionFact:
		return []string{biz.PermissionProductionFactRead}
	case biz.BusinessAttachmentOwnerOutsourcingFact:
		return []string{biz.PermissionOutsourcingOrderRead}
	case biz.BusinessAttachmentOwnerProduct:
		return []string{biz.PermissionProductRead}
	case biz.BusinessAttachmentOwnerMaterial:
		return []string{biz.PermissionMaterialRead}
	case biz.BusinessAttachmentOwnerProductSKU:
		return []string{biz.PermissionProductSKURead, biz.PermissionProductRead}
	case biz.BusinessAttachmentOwnerBOMHeader:
		return []string{biz.PermissionBOMRead}
	case biz.BusinessAttachmentOwnerWorkflowTask:
		return []string{biz.PermissionWorkflowTaskRead}
	default:
		return []string{}
	}
}

func (d *jsonrpcDispatcher) requireBusinessAttachmentWithdrawalAccess(ctx context.Context, ownerType string, ownerID int) *v1.JsonrpcResult {
	if ownerType == biz.BusinessAttachmentOwnerFinanceFact || ownerType == biz.BusinessAttachmentOwnerWorkflowTask {
		return d.requireBusinessAttachmentOwnerAccess(ctx, ownerType, ownerID, true)
	}
	permissions := businessAttachmentWritePermissions(ownerType)
	withdrawalPermissions := make([]string, 0, len(permissions))
	for _, permission := range permissions {
		if !strings.HasSuffix(permission, ".create") {
			withdrawalPermissions = append(withdrawalPermissions, permission)
		}
	}
	if len(withdrawalPermissions) == 0 {
		return &v1.JsonrpcResult{Code: errcode.PermissionDenied.Code, Message: errcode.PermissionDenied.Message}
	}
	if res := d.RequireAdminAnyPermission(ctx, withdrawalPermissions...); res != nil {
		return res
	}
	return d.requireBusinessAttachmentWarehouseAccess(ctx, ownerType, ownerID)
}

func businessAttachmentWritePermissions(ownerType string) []string {
	switch ownerType {
	case biz.BusinessAttachmentOwnerFinancePayment:
		return []string{biz.PermissionFinancePaymentCreate, biz.PermissionFinancePaymentPost}
	case biz.BusinessAttachmentOwnerSalesOrder:
		return []string{biz.PermissionSalesOrderCreate, biz.PermissionSalesOrderUpdate}
	case biz.BusinessAttachmentOwnerPurchaseOrder:
		return []string{biz.PermissionPurchaseOrderCreate, biz.PermissionPurchaseOrderUpdate}
	case biz.BusinessAttachmentOwnerOutsourcingOrder:
		return []string{biz.PermissionOutsourcingOrderCreate, biz.PermissionOutsourcingOrderUpdate}
	case biz.BusinessAttachmentOwnerPurchaseReceipt:
		return []string{biz.PermissionPurchaseReceiptCreate, biz.PermissionWarehouseInboundConfirm}
	case biz.BusinessAttachmentOwnerQualityInspection:
		return []string{biz.PermissionQualityInspectionCreate, biz.PermissionQualityInspectionUpdate, biz.PermissionQualityExceptionHandle}
	case biz.BusinessAttachmentOwnerShipment:
		return []string{biz.PermissionShipmentCreate, biz.PermissionShipmentUpdate, biz.PermissionShipmentShip}
	case biz.BusinessAttachmentOwnerProductionFact:
		return []string{biz.PermissionProductionCompletionCreate, biz.PermissionProductionFactPost, biz.PermissionProductionFactCancel}
	case biz.BusinessAttachmentOwnerOutsourcingFact:
		return []string{biz.PermissionOutsourcingOrderCreate, biz.PermissionOutsourcingOrderUpdate}
	case biz.BusinessAttachmentOwnerProduct:
		return []string{biz.PermissionProductUpdate}
	case biz.BusinessAttachmentOwnerMaterial:
		return []string{biz.PermissionMaterialUpdate}
	case biz.BusinessAttachmentOwnerProductSKU:
		return []string{biz.PermissionProductSKUCreate, biz.PermissionProductSKUUpdate}
	case biz.BusinessAttachmentOwnerBOMHeader:
		return []string{biz.PermissionBOMCreate, biz.PermissionBOMUpdate}
	case biz.BusinessAttachmentOwnerWorkflowTask:
		return []string{biz.PermissionWorkflowTaskCreate, biz.PermissionWorkflowTaskUpdate, biz.PermissionWorkflowTaskComplete, biz.PermissionWorkflowTaskReject}
	default:
		return []string{}
	}
}

func businessAttachmentToAny(item *biz.BusinessAttachment, includeContent bool) map[string]any {
	if item == nil {
		return map[string]any{}
	}
	out := map[string]any{
		"id":                        item.ID,
		"owner_type":                item.OwnerType,
		"owner_id":                  item.OwnerID,
		"attachment_type":           item.AttachmentType,
		"slot_key":                  optionalStringValue(item.SlotKey),
		"file_name":                 item.FileName,
		"mime_type":                 item.MimeType,
		"file_size":                 item.FileSize,
		"sha256":                    item.SHA256,
		"uploaded_by":               optionalIntValue(item.UploadedBy),
		"uploaded_by_username":      optionalStringValue(item.UploadedByUsername),
		"uploaded_by_display_name":  optionalStringValue(item.UploadedByDisplayName),
		"note":                      optionalStringValue(item.Note),
		"withdrawn_at":              optionalTimeUnix(item.WithdrawnAt),
		"withdrawn_by":              optionalIntValue(item.WithdrawnBy),
		"withdrawn_by_username":     optionalStringValue(item.WithdrawnByUsername),
		"withdrawn_by_display_name": optionalStringValue(item.WithdrawnByDisplayName),
		"withdrawal_reason":         optionalStringValue(item.WithdrawalReason),
		"created_at":                item.CreatedAt.Unix(),
	}
	if includeContent {
		out["content_base64"] = base64.StdEncoding.EncodeToString(item.Content)
	}
	return out
}

func businessAttachmentsToAny(items []*biz.BusinessAttachment, includeContent bool) []any {
	out := make([]any, 0, len(items))
	for _, item := range items {
		out = append(out, businessAttachmentToAny(item, includeContent))
	}
	return out
}

func (d *jsonrpcDispatcher) mapBusinessAttachmentError(ctx context.Context, err error) *v1.JsonrpcResult {
	if result := canceledRequestResult(ctx, err); result != nil {
		return result
	}
	if err == nil {
		return &v1.JsonrpcResult{Code: errcode.OK.Code, Message: errcode.OK.Message}
	}
	switch {
	case errors.Is(err, biz.ErrBusinessAttachmentStorageUnavailable):
		return &v1.JsonrpcResult{Code: errcode.Internal.Code, Message: "文件存储暂不可用，请稍后重试；重复上传前请先查看附件列表"}
	case errors.Is(err, biz.ErrBusinessAttachmentProductImageTooLarge):
		return &v1.JsonrpcResult{Code: errcode.PayloadTooLarge.Code, Message: "产品图片超过 5MB，请更换或压缩后重试"}
	case errors.Is(err, biz.ErrBusinessAttachmentProductImageSupplementalLimit):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: fmt.Sprintf("每款最多 %d 张补充图片。请重新读取后，移除不需要的图片再添加。", biz.BusinessAttachmentProductImageSupplementalMaxCount)}
	case errors.Is(err, biz.ErrBusinessAttachmentTooLarge):
		return &v1.JsonrpcResult{Code: errcode.PayloadTooLarge.Code, Message: fmt.Sprintf("附件超过 %dMB，请压缩后再上传", biz.BusinessAttachmentMaxBytes/(1024*1024))}
	case errors.Is(err, biz.ErrBusinessAttachmentReferenced):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "图片已用于订单样品记录，不能替换或清空；请保留原图"}
	case errors.Is(err, biz.ErrBusinessAttachmentIntegrity):
		d.log.WithContext(ctx).Errorf("business attachment integrity verification failed: %v", err)
		return &v1.JsonrpcResult{Code: errcode.Internal.Code, Message: "附件内容校验失败，请联系管理员"}
	case errors.Is(err, biz.ErrBusinessAttachmentWithdrawnContentUnavailable):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "附件已撤销，不能预览或下载"}
	case errors.Is(err, biz.ErrBusinessAttachmentWithdrawn):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "附件已撤销，请刷新后查看撤销记录"}
	case errors.Is(err, biz.ErrBusinessAttachmentWithdrawalReasonInvalid):
		return &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: "请填写撤销原因，最多 255 个字"}
	case errors.Is(err, biz.ErrBusinessAttachmentProductImageWithdrawalUnsupported):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "产品图片请使用替换或清空，不支持撤销"}
	case errors.Is(err, biz.ErrBusinessAttachmentProductImageMimeNotAllowed):
		return &v1.JsonrpcResult{
			Code:    errcode.InvalidParam.Code,
			Message: "产品图片仅支持 PNG、JPG/JPEG 或 WebP 格式，请重新选择图片",
		}
	case errors.Is(err, biz.ErrBusinessAttachmentProductImageDimensionsInvalid):
		return &v1.JsonrpcResult{
			Code: errcode.InvalidParam.Code,
			Message: fmt.Sprintf(
				"产品图片尺寸过大，请将宽高压缩至 %d 像素以内且总像素不超过 %d 万",
				biz.BusinessAttachmentProductImageMaxWidth,
				biz.BusinessAttachmentProductImageMaxPixels/10_000,
			),
		}
	case errors.Is(err, biz.ErrBusinessAttachmentProductImageContentInvalid):
		return &v1.JsonrpcResult{
			Code:    errcode.InvalidParam.Code,
			Message: "无法识别产品图片内容，请确认文件未损坏，且实际格式与文件扩展名一致",
		}
	case errors.Is(err, biz.ErrBadParam),
		errors.Is(err, biz.ErrBusinessAttachmentOwnerInvalid),
		errors.Is(err, biz.ErrBusinessAttachmentContentInvalid),
		errors.Is(err, biz.ErrBusinessAttachmentMimeNotAllowed):
		return &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: errcode.InvalidParam.Message}
	case errors.Is(err, biz.ErrBusinessAttachmentNotFound),
		errors.Is(err, biz.ErrBusinessAttachmentOwnerNotFound):
		return &v1.JsonrpcResult{Code: errcode.ResourceNotFound.Code, Message: "附件或所属业务记录不存在"}
	case errors.Is(err, biz.ErrWorkflowTaskConflict), errors.Is(err, biz.ErrWorkflowTaskSettled):
		return d.mapWorkflowError(ctx, err)
	case errors.Is(err, biz.ErrForbidden):
		return &v1.JsonrpcResult{Code: errcode.PermissionDenied.Code, Message: errcode.PermissionDenied.Message}
	default:
		d.log.WithContext(ctx).Errorf("business attachment error: %v", err)
		return &v1.JsonrpcResult{Code: errcode.Internal.Code, Message: errcode.Internal.Message}
	}
}
