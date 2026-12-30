const DEFAULT_AUDIT_LOG_LIMIT = 20

function normalizeString(value) {
  return String(value || '').trim()
}

export function buildAuditLogParams({
  focus = '',
  source = '',
  eventKey = '',
  eventType = '',
  keyword = '',
  actorKey = '',
  targetKey = '',
  documentType = '',
  documentID,
  riskLevel = 'all',
  createdFrom = '',
  createdTo = '',
  pageSize = DEFAULT_AUDIT_LOG_LIMIT,
  offset = 0,
} = {}) {
  const params = {
    limit: Number(pageSize) > 0 ? Number(pageSize) : DEFAULT_AUDIT_LOG_LIMIT,
    offset: Number(offset) >= 0 ? Number(offset) : 0,
  }

  if (normalizeString(focus)) params.focus = normalizeString(focus)
  const normalizedSource = normalizeString(source)
  if (normalizedSource) {
    params.source = normalizedSource
  }

  const normalizedEventKey = normalizeString(eventKey)
  if (normalizedEventKey) {
    params.event_key = normalizedEventKey
  }
  const normalizedEventType = normalizeString(eventType)
  if (normalizedEventType) {
    params.event_type = normalizedEventType
  }

  if (normalizeString(actorKey)) params.actor_key = normalizeString(actorKey)
  if (riskLevel && riskLevel !== 'all') params.risk_level = riskLevel
  if (normalizedSource === 'business') {
    if (documentType) params.target_type = documentType
    if (documentType && documentID) params.document_id = documentID
    if (normalizeString(targetKey)) params.target_key = normalizeString(targetKey)
  }

  const normalizedKeyword = normalizeString(keyword)
  if (normalizedKeyword) {
    params.keyword = normalizedKeyword
  }

  const normalizedCreatedFrom = normalizeString(createdFrom)
  if (normalizedCreatedFrom) {
    params.created_from = /^\d{4}-\d{2}-\d{2}$/u.test(normalizedCreatedFrom)
      ? `${normalizedCreatedFrom}T00:00:00+08:00`
      : normalizedCreatedFrom
  }

  const normalizedCreatedTo = normalizeString(createdTo)
  if (normalizedCreatedTo) {
    params.created_to = /^\d{4}-\d{2}-\d{2}$/u.test(normalizedCreatedTo)
      ? `${normalizedCreatedTo}T23:59:59.999999999+08:00`
      : normalizedCreatedTo
  }

  return params
}
