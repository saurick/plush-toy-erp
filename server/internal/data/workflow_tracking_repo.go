package data

import (
	"context"
	"sort"
	"strings"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/adminuser"
	"server/internal/data/model/ent/engineeringmaterialrequest"
	"server/internal/data/model/ent/predicate"
	"server/internal/data/model/ent/processinstance"
	"server/internal/data/model/ent/processnodeinstance"
	"server/internal/data/model/ent/workflowtask"
	"server/internal/data/model/ent/workflowtaskevent"

	entsql "entgo.io/ent/dialect/sql"
)

func trackingTaskParticipation(actorID int) predicate.WorkflowTask {
	return workflowtask.HasEventsWith(workflowtaskevent.ActorID(actorID), workflowtaskevent.EventTypeNotIn("created", "payload_refreshed"))
}

func trackingProcesses(client *ent.Client, q biz.WorkflowTrackingQuery) *ent.ProcessInstanceQuery {
	return client.ProcessInstance.Query().Where(trackingProcessPredicates(q)...)
}

func trackingProcessPredicates(q biz.WorkflowTrackingQuery) []predicate.ProcessInstance {
	if q.RecordType == "task" {
		return []predicate.ProcessInstance{func(s *entsql.Selector) { s.Where(entsql.ExprP("FALSE")) }}
	}
	started := processinstance.CreatedBy(q.ActorID)
	participated := processinstance.Or(
		processinstance.HasWorkflowTasksWith(trackingTaskParticipation(q.ActorID)),
		processinstance.HasNodesWith(processnodeinstance.Or(
			processnodeinstance.RoutingCompletedBy(q.ActorID),
			processnodeinstance.DomainCommandResultRecordedBy(q.ActorID),
			processnodeinstance.ResumedBy(q.ActorID),
		)),
	)
	visible := workflowTaskRevisionVisibilityPredicate(q.VisibilityScope, "")
	if visible == nil {
		visible = workflowtask.ID(0)
	}
	p := processinstance.Or(started, participated, processinstance.HasWorkflowTasksWith(visible))
	// Supervision also covers exempt processes which never produced a task,
	// but remains bound to the revisions authorized by the existing read scope.
	for _, revision := range q.VisibilityScope.RevisionRoleScopes {
		if revision.AllowAllOwnerRoles {
			p = processinstance.Or(p, processinstance.ConfigRevision(revision.ConfigRevision))
		}
	}
	if q.Scope == "started" {
		p = started
	}
	if q.Scope == "participated" {
		p = participated
	}
	filters := []predicate.ProcessInstance{p}
	if q.SourceType != "" {
		filters = append(filters, processinstance.BusinessRefTypeIn(trackingSourceTypes(q)...))
	}
	if q.SourceID > 0 {
		filters = append(filters, processinstance.BusinessRefID(q.SourceID))
	}
	if q.Keyword != "" {
		filters = append(filters, processinstance.Or(processinstance.BusinessRefNoContainsFold(q.Keyword), workflowProcessSourceIdentityKeywordPredicate(q.Keyword), processinstance.HasWorkflowTasksWith(workflowtask.TaskNameContainsFold(q.Keyword))))
	}
	switch q.Status {
	case "active":
		filters = append(filters, processinstance.StatusIn(biz.ProcessStatusActive, biz.ProcessStatusBlocked))
	case "completed":
		filters = append(filters, processinstance.StatusEQ(biz.ProcessStatusCompleted))
	}
	if q.OwnerRoleKey != "" || q.Attention != "" {
		current := processinstance.HasWorkflowTasksWith(workflowtask.And(trackingCurrentTaskFilter(q)...), workflowtask.HasProcessNodeInstanceWith(processnodeinstance.StatusIn(biz.ProcessNodeStatusActive, biz.ProcessNodeStatusBlocked)))
		if q.Attention == biz.WorkflowTaskAttentionBlocked && q.OwnerRoleKey == "" {
			current = processinstance.Or(current, processinstance.StatusEQ(biz.ProcessStatusBlocked))
		}
		filters = append(filters, processinstance.StatusNEQ(biz.ProcessStatusCompleted), current)
	}
	if q.DateFrom != nil {
		filters = append(filters, processinstance.StartedAtGTE(*q.DateFrom))
	}
	if q.DateTo != nil {
		filters = append(filters, processinstance.StartedAtLTE(*q.DateTo))
	}
	return filters
}

func trackingStandaloneTasks(client *ent.Client, q biz.WorkflowTrackingQuery) *ent.WorkflowTaskQuery {
	return client.WorkflowTask.Query().Where(trackingStandaloneTaskPredicates(q)...)
}

func trackingStandaloneTaskPredicates(q biz.WorkflowTrackingQuery) []predicate.WorkflowTask {
	if q.RecordType == "flow" {
		return []predicate.WorkflowTask{func(s *entsql.Selector) { s.Where(entsql.ExprP("FALSE")) }}
	}
	started, participated := workflowtask.CreatedBy(q.ActorID), trackingTaskParticipation(q.ActorID)
	visible := workflowTaskRevisionVisibilityPredicate(q.VisibilityScope, "")
	if visible == nil {
		visible = workflowtask.ID(0)
	}
	p := workflowtask.Or(started, participated, visible)
	if q.Scope == "started" {
		p = started
	}
	if q.Scope == "participated" {
		p = participated
	}
	filters := []predicate.WorkflowTask{p, workflowtask.ConfigRevisionIsNil(), workflowtask.ProcessInstanceIDIsNil(), workflowtask.ProcessNodeInstanceIDIsNil()}
	if q.SourceType != "" {
		filters = append(filters, workflowtask.SourceTypeIn(trackingSourceTypes(q)...))
	}
	if q.SourceID > 0 {
		filters = append(filters, workflowtask.SourceID(q.SourceID))
	}
	if q.Keyword != "" {
		filters = append(filters, workflowTaskKeywordPredicate(q.Keyword))
	}
	switch q.Status {
	case "active":
		filters = append(filters, workflowtask.TaskStatusKeyIn("ready", "blocked"))
	case "completed":
		filters = append(filters, workflowtask.TaskStatusKeyIn("done", "rejected", "withdrawn"))
	}
	if q.OwnerRoleKey != "" || q.Attention != "" {
		filters = append(filters, trackingCurrentTaskFilter(q)...)
	}
	if q.DateFrom != nil {
		filters = append(filters, workflowtask.CreatedAtGTE(*q.DateFrom))
	}
	if q.DateTo != nil {
		filters = append(filters, workflowtask.CreatedAtLTE(*q.DateTo))
	}
	return filters
}

func excludeMaterialTrackingTasks(task *entsql.Selector) {
	task.Where(entsql.Not(hasMaterialTrackingRequest(task)))
}

func trackingSourceTypes(q biz.WorkflowTrackingQuery) []string {
	// Type filters share the source identities used for display and search.
	// A specific document link retains its exact type and ID binding.
	if q.SourceID == 0 {
		for _, source := range workflowIdentitySearchSources {
			if source.kind == q.SourceType {
				values := make([]string, 0, len(source.types))
				for _, value := range source.types {
					values = append(values, value.(string))
				}
				return values
			}
		}
	}
	return []string{q.SourceType}
}

func trackingCurrentTaskFilter(q biz.WorkflowTrackingQuery) []predicate.WorkflowTask {
	filters := []predicate.WorkflowTask{workflowtask.TaskStatusKeyIn("ready", "blocked")}
	if q.OwnerRoleKey != "" {
		filters = append(filters, workflowtask.OwnerRoleKey(q.OwnerRoleKey))
	}
	if attention := workflowTaskAttentionPredicate(q.Attention, q.SnapshotAt); attention != nil {
		filters = append(filters, attention)
	}
	return filters
}

// Callers restrict the task scope to unfinished tasks before matching attention.
func workflowTaskAttentionPredicate(attention string, snapshotAt time.Time) predicate.WorkflowTask {
	switch attention {
	case biz.WorkflowTaskAttentionBlocked:
		return workflowtask.TaskStatusKeyEQ("blocked")
	case biz.WorkflowTaskAttentionOverdue:
		return workflowtask.DueAtLT(snapshotAt)
	default:
		return nil
	}
}

// Page all record kinds together before hydrating entities and their relations.
// The same predicates own list, count, detail access and the page subqueries.
func trackingPage(d string, q biz.WorkflowTrackingQuery) *entsql.Selector {
	builder := entsql.Dialect(d)
	p, t := builder.Table(processinstance.Table), builder.Table(workflowtask.Table)
	processes := builder.Select(p.C(processinstance.FieldID), p.C(processinstance.FieldStartedAt)).
		AppendSelectExprAs(entsql.Expr("'process'"), "kind").From(p)
	for _, filter := range trackingProcessPredicates(q) {
		filter(processes)
	}
	tasks := builder.Select(t.C(workflowtask.FieldID), entsql.As(t.C(workflowtask.FieldCreatedAt), "started_at")).
		AppendSelectExprAs(entsql.Expr("'task'"), "kind").From(t)
	for _, filter := range trackingStandaloneTaskPredicates(q) {
		filter(tasks)
	}
	excludeMaterialTrackingTasks(tasks)
	m := builder.Table(engineeringmaterialrequest.Table)
	materials := builder.Select(m.C(engineeringmaterialrequest.FieldID), entsql.As(m.C(engineeringmaterialrequest.FieldSubmittedAt), "started_at")).
		AppendSelectExprAs(entsql.Expr("'"+biz.WorkflowTrackingMaterialReviewKind+"'"), "kind").From(m)
	for _, filter := range trackingMaterialReviewPredicates(q) {
		filter(materials)
	}
	merged := processes.UnionAll(tasks).UnionAll(materials).As("tracking")
	startedOrder := entsql.Desc("started_at")
	if q.SortDirection == "asc" {
		startedOrder = entsql.Asc("started_at")
	}
	page := builder.Select("id", "kind").From(merged).
		OrderBy(startedOrder, entsql.Desc("kind"), entsql.Desc("id")).
		Limit(q.Limit).Offset(q.Offset).As("tracking_page")
	return builder.Select(page.C("id"), page.C("kind")).From(page)
}

func (r *workflowRepo) ListWorkflowTracking(ctx context.Context, q biz.WorkflowTrackingQuery) (*biz.WorkflowTrackingPage, error) {
	page := &biz.WorkflowTrackingPage{Items: []*biz.WorkflowTrackingEntry{}, StatusCounts: map[string]int{}}
	err := r.readWorkflowSnapshot(ctx, q.Keyword, func(client *ent.Client) error {
		facet := q
		facet.Status = ""
		processCounts, err := scanBusinessStatusCounts(ctx, trackingProcesses(client, facet).GroupBy(processinstance.FieldStatus).Aggregate(ent.Count()).Scan)
		if err != nil {
			return err
		}
		taskCounts, err := scanBusinessStatusCounts(ctx, trackingStandaloneTasks(client, facet).Where(excludeMaterialTrackingTasks).GroupBy(workflowtask.FieldTaskStatusKey).Aggregate(ent.Count()).Scan)
		if err != nil {
			return err
		}
		page.StatusCounts["active"] = processCounts[biz.ProcessStatusActive] + processCounts[biz.ProcessStatusBlocked] + taskCounts["ready"] + taskCounts["blocked"]
		page.StatusCounts["completed"] = processCounts[biz.ProcessStatusCompleted] + taskCounts["done"] + taskCounts["rejected"] + taskCounts["withdrawn"]
		if q.RecordType != "task" {
			materials := trackingMaterialReviews(client, facet)
			total, err := materials.Clone().Count(ctx)
			if err != nil {
				return err
			}
			if total > 0 {
				active, err := materials.Where(func(s *entsql.Selector) { s.Where(materialTrackingActive(s)) }).Count(ctx)
				if err != nil {
					return err
				}
				page.StatusCounts["active"] += active
				page.StatusCounts["completed"] += total - active
			}
		}
		for status, count := range page.StatusCounts {
			if q.Status == "" || q.Status == status {
				page.Total += count
			}
		}
		if q.Offset >= page.Total {
			return nil
		}
		var refs []struct {
			ID   int    `json:"id"`
			Kind string `json:"kind"`
		}
		if err := client.WorkflowTask.Query().Where(func(s *entsql.Selector) {
			selected := trackingPage(s.Dialect(), q).As("selected_tracking")
			s.From(selected).Select(selected.C("id"), selected.C("kind"))
		}).Select().Scan(ctx, &refs); err != nil {
			return err
		}
		processIDs, taskIDs, materialIDs := []int{}, []int{}, []int{}
		for _, ref := range refs {
			switch ref.Kind {
			case "process":
				processIDs = append(processIDs, ref.ID)
			case biz.WorkflowTrackingMaterialReviewKind:
				materialIDs = append(materialIDs, ref.ID)
			case "task":
				taskIDs = append(taskIDs, ref.ID)
			}
		}
		var ps []*ent.ProcessInstance
		var ts []*ent.WorkflowTask
		if len(processIDs) > 0 {
			ps, err = client.ProcessInstance.Query().Where(processinstance.IDIn(processIDs...)).All(ctx)
			if err != nil {
				return err
			}
		}
		if len(taskIDs) > 0 {
			ts, err = client.WorkflowTask.Query().Where(workflowtask.IDIn(taskIDs...)).All(ctx)
			if err != nil {
				return err
			}
		}
		for _, p := range ps {
			page.Items = append(page.Items, &biz.WorkflowTrackingEntry{Ref: biz.WorkflowTrackingRef{Kind: "process", ID: p.ID}, Instance: entProcessInstanceToBiz(p)})
		}
		for _, t := range ts {
			page.Items = append(page.Items, &biz.WorkflowTrackingEntry{Ref: biz.WorkflowTrackingRef{Kind: "task", ID: t.ID}, Task: entWorkflowTaskToBiz(t)})
		}
		if len(materialIDs) > 0 {
			materials, err := trackingMaterialReviewEntries(ctx, client.EngineeringMaterialRequest.Query().Where(engineeringmaterialrequest.IDIn(materialIDs...)))
			if err != nil {
				return err
			}
			page.Items = append(page.Items, materials...)
		}
		sort.Slice(page.Items, func(i, j int) bool {
			a, b := page.Items[i], page.Items[j]
			if !a.StartedAt().Equal(b.StartedAt()) {
				if q.SortDirection == "asc" {
					return a.StartedAt().Before(b.StartedAt())
				}
				return a.StartedAt().After(b.StartedAt())
			}
			if a.Ref.Kind != b.Ref.Kind {
				return a.Ref.Kind > b.Ref.Kind
			}
			return a.Ref.ID > b.Ref.ID
		})
		return loadTrackingRelations(ctx, client, page.Items)
	})
	return page, err
}

func (r *workflowRepo) GetWorkflowTracking(ctx context.Context, q biz.WorkflowTrackingQuery, ref biz.WorkflowTrackingRef, beforeEventID int) (*biz.WorkflowTrackingEntry, error) {
	entry := &biz.WorkflowTrackingEntry{Ref: ref}
	err := r.readWorkflowSnapshot(ctx, q.Keyword, func(client *ent.Client) error {
		switch ref.Kind {
		case "process":
			row, err := trackingProcesses(client, q).Where(processinstance.ID(ref.ID)).Only(ctx)
			if ent.IsNotFound(err) {
				return biz.ErrForbidden
			}
			if err != nil {
				return err
			}
			entry.Instance = entProcessInstanceToBiz(row)
		case biz.WorkflowTrackingMaterialReviewKind:
			rows, err := trackingMaterialReviewEntries(ctx, trackingMaterialReviews(client, q).Where(engineeringmaterialrequest.ID(ref.ID)))
			if err != nil {
				return err
			}
			if len(rows) != 1 {
				return biz.ErrForbidden
			}
			entry = rows[0]
		case "task":
			row, err := trackingStandaloneTasks(client, q).Where(workflowtask.ID(ref.ID)).Only(ctx)
			if ent.IsNotFound(err) {
				return biz.ErrForbidden
			}
			if err != nil {
				return err
			}
			entry.Task = entWorkflowTaskToBiz(row)
		default:
			return biz.ErrBadParam
		}
		if err := loadTrackingRelations(ctx, client, []*biz.WorkflowTrackingEntry{entry}); err != nil {
			return err
		}
		ids := []int{}
		for _, t := range entry.Tasks {
			ids = append(ids, t.ID)
		}
		if len(ids) == 0 {
			return nil
		}
		query := client.WorkflowTaskEvent.Query().Where(workflowtaskevent.TaskIDIn(ids...))
		if beforeEventID > 0 {
			query.Where(workflowtaskevent.IDLT(beforeEventID))
		}
		events, err := query.Order(ent.Desc(workflowtaskevent.FieldID)).Limit(biz.WorkflowTaskEventPageMaxLimit + 1).All(ctx)
		if err != nil {
			return err
		}
		entry.EventsTruncated = len(events) > biz.WorkflowTaskEventPageMaxLimit
		if entry.EventsTruncated {
			events = events[:biz.WorkflowTaskEventPageMaxLimit]
		}
		for _, event := range events {
			// Receipt payloads can contain full task snapshots. The tracking view
			// projects only the human result text from completion feedback.
			feedback, _ := event.Payload["feedback"].(string)
			reason := workflowEventResultText(event.EventType, stringValue(event.ToStatusKey), stringValue(event.Reason), feedback)
			entry.Events = append(entry.Events, &biz.WorkflowTaskEvent{ID: event.ID, TaskID: event.TaskID, TaskVersion: event.TaskVersion, EventType: event.EventType, FromStatusKey: event.FromStatusKey, ToStatusKey: event.ToStatusKey, ActorRoleKey: event.ActorRoleKey, ActorID: event.ActorID, Reason: stringPtrOrNil(reason), CreatedAt: event.CreatedAt})
		}
		return loadTrackingPeople(ctx, client, []*biz.WorkflowTrackingEntry{entry})
	})
	return entry, err
}

func loadTrackingRelations(ctx context.Context, client *ent.Client, entries []*biz.WorkflowTrackingEntry) error {
	byProcess := map[int]*biz.WorkflowTrackingEntry{}
	byMaterial := map[int]*biz.WorkflowTrackingEntry{}
	ids := []int{}
	for _, e := range entries {
		if e.Instance != nil {
			byProcess[e.Instance.ID] = e
			ids = append(ids, e.Instance.ID)
		} else if e.MaterialRequest != nil {
			byMaterial[e.MaterialRequest.ID] = e
		} else {
			e.Tasks = []*biz.WorkflowTask{e.Task}
		}
	}
	if err := loadTrackingMaterialTasks(ctx, client, byMaterial); err != nil {
		return err
	}
	if len(ids) > 0 {
		nodes, err := client.ProcessNodeInstance.Query().Where(processnodeinstance.ProcessInstanceIDIn(ids...)).Order(ent.Asc(processnodeinstance.FieldID)).All(ctx)
		if err != nil {
			return err
		}
		nodeMap := map[int]*ent.ProcessNodeInstance{}
		for _, n := range nodes {
			nodeMap[n.ID] = n
			e := byProcess[n.ProcessInstanceID]
			e.Nodes = append(e.Nodes, entProcessNodeInstanceToBiz(n))
		}
		tasks, err := client.WorkflowTask.Query().Where(workflowtask.ProcessInstanceIDIn(ids...)).Order(ent.Asc(workflowtask.FieldID)).All(ctx)
		if err != nil {
			return err
		}
		for _, t := range tasks {
			e := byProcess[*t.ProcessInstanceID]
			if t.ProcessNodeInstanceID == nil || t.ConfigRevision == nil {
				return biz.ErrBadParam
			}
			n := nodeMap[*t.ProcessNodeInstanceID]
			if n == nil || n.ProcessInstanceID != e.Instance.ID || *t.ConfigRevision != e.Instance.ConfigRevision || t.SourceType != e.Instance.BusinessRefType || t.SourceID != e.Instance.BusinessRefID {
				return biz.ErrBadParam
			}
			e.Tasks = append(e.Tasks, entWorkflowTaskToBiz(t))
		}
	}
	// Resolve one source binding per visible entry, including exempt processes
	// without tasks. The shared projection excludes prices and document payloads.
	bindings := make([]*biz.WorkflowTask, 0, len(entries))
	for _, entry := range entries {
		binding := entry.Task
		if p := entry.Instance; p != nil {
			binding = &biz.WorkflowTask{SourceType: p.BusinessRefType, SourceID: p.BusinessRefID, ProcessInstanceID: &p.ID}
		}
		bindings = append(bindings, binding)
	}
	if err := hydrateWorkflowTaskDisplayContexts(ctx, client, bindings); err != nil {
		return err
	}
	for i, entry := range entries {
		entry.DisplayContext = bindings[i].DisplayContext
	}
	if err := loadTrackingInitiators(ctx, client, entries); err != nil {
		return err
	}
	return loadTrackingPeople(ctx, client, entries)
}

func loadTrackingPeople(ctx context.Context, client *ent.Client, entries []*biz.WorkflowTrackingEntry) error {
	ids := []int{}
	add := func(id *int) {
		if id != nil && *id > 0 {
			ids = append(ids, *id)
		}
	}
	for _, e := range entries {
		if e.Instance != nil {
			add(e.Instance.CreatedBy)
		}
		if request := e.MaterialRequest; request != nil {
			add(&request.SubmittedBy)
			add(request.BossReviewedBy)
			add(request.FinanceReviewedBy)
			add(request.RejectedBy)
		}
		for _, node := range e.Nodes {
			add(node.DomainCommandResultRecordedBy)
		}
		for _, task := range e.Tasks {
			add(task.AssigneeID)
			add(task.CreatedBy)
		}
		for _, event := range e.Events {
			add(event.ActorID)
		}
	}
	people := map[int]string{}
	if len(ids) > 0 {
		rows, err := client.AdminUser.Query().Where(adminuser.IDIn(ids...)).Select(adminuser.FieldID, adminuser.FieldUsername, adminuser.FieldDisplayName).All(ctx)
		if err != nil {
			return err
		}
		for _, row := range rows {
			name := strings.TrimSpace(stringValue(row.DisplayName))
			if name == "" {
				name = row.Username
			}
			people[row.ID] = name
		}
	}
	for _, e := range entries {
		e.People = people
		for _, event := range e.Events {
			if event.ActorID != nil {
				event.ActorDisplayName = people[*event.ActorID]
				if event.ActorDisplayName == "" {
					event.ActorDisplayName = "人员信息未记录"
				}
			}
		}
	}
	return nil
}
