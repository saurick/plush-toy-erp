import { positiveID } from './sourceDocumentValues.mjs'
import { OperationalFactStatus } from '../../common/consts/statuses.generated.mjs'

function normalizedUpperText(value) {
  return String(value || '')
    .trim()
    .toUpperCase()
}

export function resolveOperationalFactRouteRecord(
  records = [],
  {
    activeKey = '',
    factID = 0,
    sourceType = '',
    sourceID = 0,
    total = undefined,
    partyType = '',
  } = {}
) {
  const candidates = Array.isArray(records) ? records : []
  const rows = activeKey === 'finance' && partyType
    ? candidates.filter((row) => normalizedUpperText(row.counterparty_type) === partyType)
    : candidates
  const normalizedFactID = positiveID(factID)
  if (['production', 'finance'].includes(activeKey) && normalizedFactID) {
    return (
      rows.find((record) => positiveID(record?.id) === normalizedFactID &&
        (!sourceType || normalizedUpperText(record.source_type) === normalizedUpperText(sourceType)) &&
        (!sourceID || positiveID(record.source_id) === positiveID(sourceID))) || null
    )
  }

  const normalizedSourceType = normalizedUpperText(sourceType)
  const normalizedSourceID = positiveID(sourceID)
  if (
    activeKey !== 'finance' ||
    !normalizedSourceType ||
    !normalizedSourceID
  ) {
    return null
  }

  const sourceRows = rows.filter(
    (record) =>
      normalizedUpperText(record?.source_type) === normalizedSourceType &&
      positiveID(record?.source_id) === normalizedSourceID
  )
  const activeRows = sourceRows.filter(
    (record) => normalizedUpperText(record?.status) !== OperationalFactStatus.CANCELLED
  )
  if (activeRows.length === 1) return activeRows[0]
  if (activeRows.length > 1) return null
  const normalizedTotal = Number(total)
  const hasKnownTotal = Number.isSafeInteger(normalizedTotal) && normalizedTotal >= 0
  return sourceRows.length === 1 && (!hasKnownTotal || normalizedTotal === 1)
    ? sourceRows[0]
    : null
}
