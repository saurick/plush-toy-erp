const splitLines = (text) => text ? text.split(/\r\n|\r|\n/u) : []
const numberPattern = /[¥￥]?\d+(?:[,，]\d{3})*(?:\.\d+)?(?:\s*(?:亿元|万元|元|%|％))?/gu

function alignDecisionSequence(oldLines, newLines) {
  const matches = Array.from(
    { length: oldLines.length + 1 },
    () => new Uint16Array(newLines.length + 1)
  )

  // Keep matching lines aligned, even when another line is inserted or removed above them.
  for (let oldIndex = oldLines.length - 1; oldIndex >= 0; oldIndex -= 1) {
    for (let newIndex = newLines.length - 1; newIndex >= 0; newIndex -= 1) {
      matches[oldIndex][newIndex] = oldLines[oldIndex] === newLines[newIndex]
        ? matches[oldIndex + 1][newIndex + 1] + 1
        : Math.max(matches[oldIndex + 1][newIndex], matches[oldIndex][newIndex + 1])
    }
  }

  const rows = []
  const removed = []
  const added = []
  let oldIndex = 0
  let newIndex = 0

  function appendChanges() {
    for (let index = 0; index < Math.max(removed.length, added.length); index += 1) {
      rows.push({ before: removed[index] ?? null, after: added[index] ?? null, changed: true })
    }
    removed.length = 0
    added.length = 0
  }

  while (oldIndex < oldLines.length || newIndex < newLines.length) {
    if (oldIndex < oldLines.length && newIndex < newLines.length && oldLines[oldIndex] === newLines[newIndex]) {
      appendChanges()
      rows.push({ before: oldLines[oldIndex], after: newLines[newIndex], changed: false })
      oldIndex += 1
      newIndex += 1
    } else if (newIndex === newLines.length ||
      (oldIndex < oldLines.length && matches[oldIndex + 1][newIndex] >= matches[oldIndex][newIndex + 1])) {
      removed.push(oldLines[oldIndex])
      oldIndex += 1
    } else {
      added.push(newLines[newIndex])
      newIndex += 1
    }
  }

  appendChanges()
  return rows
}

export function alignDecisionLines(before, after) {
  return alignDecisionSequence(splitLines(before), splitLines(after))
}

export function alignDecisionAttachments(before, after) {
  const older = [...new Set(splitLines(before).filter(Boolean))]
  const newer = new Set(splitLines(after).filter(Boolean))
  const rows = older.map((value) => {
    const present = newer.delete(value)
    return { before: value, after: present ? value : null, changed: !present }
  })
  return rows.concat([...newer].map((value) => ({ before: null, after: value, changed: true })))
}

function numberContext(text) {
  const numbers = []
  const anchors = []
  let end = 0
  for (const match of text.matchAll(numberPattern)) {
    const [value] = match
    anchors.push(text.slice(end, match.index))
    end = match.index + value.length
    numbers.push({ value, start: match.index, end })
  }
  anchors.push(text.slice(end))
  return { numbers, anchors }
}

export function decisionNumberChanges(text, other) {
  const current = numberContext(text)
  if (!current.numbers.length) return []
  const peer = numberContext(other ?? '')
  const changed = []
  let start = 0
  let peerStart = 0
  let end = 0
  let peerEnd = 0

  function compareRange() {
    const numbers = current.numbers.slice(start, end)
    const peers = peer.numbers.slice(peerStart, peerEnd)
    if (numbers.length === peers.length) {
      changed.push(...numbers.filter(({ value }, index) => value !== peers[index].value))
    } else {
      const values = (items) => items.map(({ value }) => value)
      let index = 0
      for (const row of alignDecisionSequence(values(numbers), values(peers))) {
        if (row.before === null) continue
        if (row.changed) changed.push(numbers[index])
        index += 1
      }
    }
    start = end
    peerStart = peerEnd
  }

  // Match the wording around amounts before comparing values inside each clause.
  for (const row of alignDecisionSequence(current.anchors, peer.anchors)) {
    if (!row.changed) compareRange()
    if (row.before !== null) end += 1
    if (row.after !== null) peerEnd += 1
  }
  compareRange()
  return changed
}
