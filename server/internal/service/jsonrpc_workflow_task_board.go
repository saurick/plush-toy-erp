package service

import (
	"math"
	v1 "server/api/jsonrpc/v1"
	"server/internal/biz"
	"server/internal/errcode"
	"strings"
	"unicode/utf8"
)

const (
	workflowTaskBoardMaxOffset       = 2_147_483_647
	workflowTaskBoardKeywordMaxRunes = 200
)

func getWorkflowTaskBoardQuery(pm map[string]any) (biz.WorkflowTaskBoardQuery, *v1.JsonrpcResult) {
	document, documentRes := parseWorkflowTaskDocumentQuery(pm)
	if documentRes != nil {
		return biz.WorkflowTaskBoardQuery{}, documentRes
	}
	progress, failure := getOptionalWorkflowTaskBoardString(pm, "progress_view", 16)
	if failure != nil {
		return biz.WorkflowTaskBoardQuery{}, failure
	}
	anchor, ok := getOptionalWorkflowTaskBoardInteger(pm, "progress_anchor", 0, 1)
	if !ok {
		return biz.WorkflowTaskBoardQuery{}, &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: "progress_anchor 必须是正整数"}
	}
	calendar, calendarRes := parseWorkflowTaskCalendar(pm)
	if calendarRes != nil {
		return biz.WorkflowTaskBoardQuery{}, calendarRes
	}
	discovery, discoveryRes := getWorkflowTaskDiscoveryFilter(pm)
	if discoveryRes != nil {
		return biz.WorkflowTaskBoardQuery{}, discoveryRes
	}
	keyword, res := getOptionalWorkflowTaskBoardString(pm, "keyword", workflowTaskBoardKeywordMaxRunes)
	if res != nil {
		return biz.WorkflowTaskBoardQuery{}, res
	}
	status, res := getOptionalWorkflowTaskBoardString(pm, "status", 32)
	if res != nil {
		return biz.WorkflowTaskBoardQuery{}, res
	}
	ownerRoleKey, res := getOptionalWorkflowTaskBoardString(pm, "owner_role_key", 32)
	if res != nil {
		return biz.WorkflowTaskBoardQuery{}, res
	}
	due, res := getOptionalWorkflowTaskBoardString(pm, "due", 32)
	if res != nil {
		return biz.WorkflowTaskBoardQuery{}, res
	}
	sourceType, res := getOptionalWorkflowTaskBoardString(pm, "source_type", 64)
	if res != nil {
		return biz.WorkflowTaskBoardQuery{}, res
	}
	sourceSection, res := getOptionalWorkflowTaskBoardString(pm, "source_section", 32)
	if res != nil {
		return biz.WorkflowTaskBoardQuery{}, res
	}
	laneKey, res := getOptionalWorkflowTaskBoardString(pm, "lane_key", 32)
	if res != nil {
		return biz.WorkflowTaskBoardQuery{}, res
	}
	sortKey, res := getOptionalWorkflowTaskBoardString(pm, "sort", 32)
	if res != nil {
		return biz.WorkflowTaskBoardQuery{}, res
	}
	approvalOnly := false
	if raw, exists := pm["approval_only"]; exists {
		value, ok := raw.(bool)
		if !ok {
			return biz.WorkflowTaskBoardQuery{}, &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: "approval_only 必须是布尔值"}
		}
		approvalOnly = value
	}
	todoOnly := false
	if raw, exists := pm["todo_only"]; exists {
		value, ok := raw.(bool)
		if !ok {
			return biz.WorkflowTaskBoardQuery{}, &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: "todo_only 必须是布尔值"}
		}
		todoOnly = value
	}
	limit, ok := getOptionalWorkflowTaskBoardInteger(pm, "limit", biz.WorkCenterDefaultLimit, 1)
	if !ok {
		return biz.WorkflowTaskBoardQuery{}, &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: "limit 必须是正整数"}
	}
	if limit > biz.WorkCenterMaxLimit {
		limit = biz.WorkCenterMaxLimit
	}
	offset, ok := getOptionalWorkflowTaskBoardInteger(pm, "offset", 0, 0)
	if !ok || offset > workflowTaskBoardMaxOffset {
		return biz.WorkflowTaskBoardQuery{}, &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: "offset 必须是非负整数"}
	}
	var period, dateFrom, dateTo, dueDateFrom, dueDateTo string
	for key, target := range map[string]*string{"period": &period, "date_from": &dateFrom, "date_to": &dateTo, "due_date_from": &dueDateFrom, "due_date_to": &dueDateTo} {
		value, failure := getOptionalWorkflowTaskBoardString(pm, key, 10)
		if failure != nil {
			return biz.WorkflowTaskBoardQuery{}, failure
		}
		*target = value
	}
	return biz.WorkflowTaskBoardQuery{
		Document:     document,
		ProgressView: progress, ProgressAnchor: anchor,
		Period: period, DateFrom: dateFrom, DateTo: dateTo,
		DueDateFrom: dueDateFrom, DueDateTo: dueDateTo,
		Calendar:                    calendar,
		WorkflowTaskDiscoveryFilter: discovery,
		Keyword:                     keyword,
		Status:                      status,
		OwnerRoleKey:                ownerRoleKey,
		Due:                         due,
		SourceType:                  sourceType,
		SourceSection:               sourceSection,
		LaneKey:                     laneKey,
		Sort:                        sortKey,
		ApprovalOnly:                approvalOnly,
		TodoOnly:                    todoOnly,
		Limit:                       limit,
		Offset:                      offset,
	}, nil
}

func parseWorkflowTaskDocumentQuery(pm map[string]any) (biz.WorkflowTaskDocumentQuery, *v1.JsonrpcResult) {
	view, res := getOptionalWorkflowTaskBoardString(pm, "document_view", 16)
	if res != nil {
		return biz.WorkflowTaskDocumentQuery{}, res
	}
	anchor, anchorOK := getOptionalWorkflowTaskBoardInteger(pm, "document_anchor", 0, 1)
	offset, offsetOK := getOptionalWorkflowTaskBoardInteger(pm, "document_offset", 0, 0)
	query := biz.WorkflowTaskDocumentQuery{View: view, Anchor: anchor, Offset: offset}
	if !anchorOK || !offsetOK || offset > workflowTaskBoardMaxOffset || !query.Valid() ||
		(view == "" && (pm["document_view"] != nil || pm["document_offset"] != nil)) {
		return biz.WorkflowTaskDocumentQuery{}, &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: "单据任务汇总查询条件无效"}
	}
	return query, nil
}

func getOptionalWorkflowTaskBoardString(pm map[string]any, key string, maxRunes int) (string, *v1.JsonrpcResult) {
	raw, exists := pm[key]
	if !exists {
		return "", nil
	}
	value, ok := raw.(string)
	if !ok || !utf8.ValidString(value) {
		return "", &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: key + " 必须是字符串"}
	}
	value = strings.TrimSpace(value)
	if utf8.RuneCountInString(value) > maxRunes {
		return "", &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: key + " 超出长度限制"}
	}
	return value, nil
}

func getOptionalWorkflowTaskBoardInteger(pm map[string]any, key string, fallback int, minimum int) (int, bool) {
	raw, exists := pm[key]
	if !exists {
		return fallback, true
	}
	const maxJSONSafeInteger = float64(9007199254740991)
	switch value := raw.(type) {
	case float64:
		if value < float64(minimum) || value > maxJSONSafeInteger || math.Trunc(value) != value {
			return 0, false
		}
		return int(value), true
	case int:
		if value < minimum || float64(value) > maxJSONSafeInteger {
			return 0, false
		}
		return value, true
	default:
		return 0, false
	}
}

func getWorkflowWorkbenchQuery(pm map[string]any) (biz.WorkflowWorkbenchQuery, *v1.JsonrpcResult) {
	queueKey, queueKeyRes := getOptionalWorkflowTaskBoardString(pm, "queue_key", 32)
	if queueKeyRes != nil {
		return biz.WorkflowWorkbenchQuery{}, queueKeyRes
	}
	if queueKey == "" {
		queueKey = biz.WorkflowWorkbenchQueueActionable
	}
	if _, ok := (biz.WorkflowWorkbenchCounts{}).QueueTotal(queueKey); !ok {
		return biz.WorkflowWorkbenchQuery{}, &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: "queue_key 不是有效的工作概览队列"}
	}
	keyword, res := getOptionalWorkflowTaskBoardString(pm, "keyword", workflowTaskBoardKeywordMaxRunes)
	if res != nil {
		return biz.WorkflowWorkbenchQuery{}, res
	}
	routeRole, res := getOptionalWorkflowTaskBoardString(pm, "route_role", 64)
	if res != nil {
		return biz.WorkflowWorkbenchQuery{}, res
	}
	attention, res := getOptionalWorkflowTaskBoardString(pm, "attention", 32)
	if res != nil {
		return biz.WorkflowWorkbenchQuery{}, res
	}
	sortKey, res := getOptionalWorkflowTaskBoardString(pm, "sort", 32)
	if res != nil {
		return biz.WorkflowWorkbenchQuery{}, res
	}
	limit, ok := getOptionalWorkflowTaskBoardInteger(pm, "limit", biz.WorkCenterDefaultLimit, 1)
	if !ok {
		return biz.WorkflowWorkbenchQuery{}, &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: "limit 必须是正整数"}
	}
	if limit > biz.WorkCenterMaxLimit {
		limit = biz.WorkCenterMaxLimit
	}
	offset, ok := getOptionalWorkflowTaskBoardInteger(pm, "offset", 0, 0)
	if !ok || offset > workflowTaskBoardMaxOffset {
		return biz.WorkflowWorkbenchQuery{}, &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: "offset 必须是非负整数"}
	}
	return biz.WorkflowWorkbenchQuery{
		QueueKey:  queueKey,
		Keyword:   keyword,
		Attention: attention,
		RouteRole: routeRole,
		Sort:      sortKey,
		Limit:     limit,
		Offset:    offset,
	}, nil
}

func workflowWorkbenchToMap(workbench *biz.WorkflowWorkbenchPage) map[string]any {
	if workbench == nil {
		return nil
	}
	response := map[string]any{
		"snapshot_at": workbench.SnapshotAt.Unix(),
		"queue_key":   workbench.QueueKey,
		"total":       workbench.Total,
		"limit":       workbench.Limit,
		"offset":      workbench.Offset,
		"items":       workflowTasksToAny(workbench.Items),
		"counts": map[string]any{
			"actionable": workbench.Counts.Actionable,
			"risk":       workbench.Counts.Risk,
			"approval":   workbench.Counts.Approval,
		},
	}
	if workbench.QueueKey == biz.WorkflowWorkbenchQueueRisk {
		response["attention_counts"] = map[string]any{
			"overdue": workbench.AttentionCounts.Overdue,
			"blocked": workbench.AttentionCounts.Blocked,
		}
	}
	return response
}

func workflowTaskBoardToMap(board *biz.WorkflowTaskBoard) map[string]any {
	if board == nil {
		return nil
	}
	if board.Document != nil {
		return workflowTaskDocumentPageToMap(board.Document)
	}
	if page := board.Progress; page != nil {
		rows := make([]any, 0, len(page.Rows))
		for _, row := range page.Rows {
			rows = append(rows, map[string]any{"task": workflowTaskToMap(row.Task), "task_count": row.Count, "date": optionalTimeUnix(row.Date)})
		}
		return map[string]any{"snapshot_at": board.SnapshotAt.Unix(), "total": page.Total, "rows": rows,
			"counts":    map[string]any{"open": page.Counts["open"], "due": page.Counts["due"], "exception": page.Counts["exception"], "unassigned": page.Counts["unassigned"], "finished": page.Counts["finished"]},
			"assignees": workflowTaskPeopleToAny(board.Assignees)}

	}
	if board.Calendar != nil {
		return workflowTaskCalendarToMap(board.Calendar)
	}
	lanes := make([]any, 0, len(board.Lanes))
	for _, lane := range board.Lanes {
		lanes = append(lanes, map[string]any{
			"key":    lane.Key,
			"total":  lane.Total,
			"limit":  lane.Limit,
			"offset": lane.Offset,
			"tasks":  workflowTasksToAny(lane.Tasks),
		})
	}
	return map[string]any{
		"snapshot_at": board.SnapshotAt.Unix(),
		"total":       board.Total,
		"counts": map[string]any{
			"actionable": board.Counts.Actionable,
			"exception":  board.Counts.Exception,
			"due":        board.Counts.Due,
			"finished":   board.Counts.Finished,
		},
		"lanes":           lanes,
		"source_types":    toAnySliceString(board.SourceTypes),
		"owner_role_keys": toAnySliceString(board.OwnerRoleKeys),
		"assignees":       workflowTaskPeopleToAny(board.Assignees),
	}
}

func workflowTaskDocumentPageToMap(page *biz.WorkflowTaskDocumentPage) map[string]any {
	rows := make([]any, 0, len(page.Rows))
	for _, row := range page.Rows {
		rows = append(rows, map[string]any{
			"task":       workflowTaskToMap(row.Task),
			"task_count": row.Count,
		})
	}
	return map[string]any{"snapshot_at": page.SnapshotAt.Unix(), "total": page.Total, "rows": rows}
}
