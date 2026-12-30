import React, { useMemo } from 'react'
import { Typography } from 'antd'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { DevReferenceLink } from './DevReadingNavigation.jsx'
import { ChangeFiles } from './DevChangeFiles.jsx'
import DevTimestamp from './DevTimestamp.jsx'
import { isProductChangeReference } from '../config/devProductCoreChangeRecords.mjs'
import { alignDecisionAttachments, alignDecisionLines, decisionNumberChanges } from '../config/devProductCoreDecisionDiff.mjs'

const { Text } = Typography

export function DecisionVersionHeading({ version, label }) {
  return (
    <span className="erp-dev-product-changes-version-heading">
      <Text strong>{label ? `${label} · ` : ''}第 {version.decisionVersion} 版</Text>
      <DevTimestamp value={version.at} action="确认" />
    </span>
  )
}

export function ProductChangeReference({ value }) {
  if (!isProductChangeReference(value)) return value
  if (value.startsWith('/__dev/') && !value.startsWith('/__dev/api/')) return <DevReferenceLink to={value}>{value}</DevReferenceLink>
  return <a href={value} target="_blank" rel="noopener noreferrer">{value}</a>
}

function DecisionNumberText({ text, other }) {
  const marks = decisionNumberChanges(text, other)
  return (
    <>
      {marks.map(({ value, start }, index) => (
        <React.Fragment key={start}>
          {text.slice(index === 0 ? 0 : marks[index - 1].end, start)}
          <mark>{value}</mark>
        </React.Fragment>
      ))}
      {text.slice(marks.at(-1)?.end ?? 0)}
    </>
  )
}

function DecisionLine({ content, peer, side, changed, reference }) {
  if (content === null) return <Text type="secondary" aria-label="此版无该行">—</Text>
  if (typeof content === 'object') return <ChangeFiles files={[content]} />
  if (reference) content = <ProductChangeReference value={content} />
  if (!changed) return content
  const before = side === 'before'
  return (
    <>
      <Text strong aria-hidden="true" type={before ? 'danger' : 'success'}>{before ? '− ' : '+ '}</Text>
      <span className="erp-sr-only">
        {before ? '仅对比版有。' : '仅查看版有。'}{content === '' && '空行'}
      </span>
      {reference ? content : <DecisionNumberText text={content} other={peer} />}
    </>
  )
}

function compareField(key, before, after) {
  if (key === 'basisFiles') {
    const files = new Map([...(before || []), ...(after || [])].map((file) => [file.id, file]))
    const ids = (items) => items?.map(({ id }) => id).join('\n')
    return alignDecisionAttachments(ids(before), ids(after)).map((line) => ({
      ...line, before: files.get(line.before) ?? null, after: files.get(line.after) ?? null,
    }))
  }
  return (key === 'attachments' ? alignDecisionAttachments : alignDecisionLines)(before, after)
}

export default function DevProductCoreDecisionDiff({ comparison, viewed, fields, onlyChanges }) {
  const groups = useMemo(() => fields.map(({ key, label }) => ({
    key,
    label,
    lines: compareField(key, comparison.decision[key], viewed.decision[key])
      .map((line, lineIndex) => ({ ...line, lineIndex })),
  })), [comparison.decision, viewed.decision, fields])
  const visibleGroups = onlyChanges
    ? groups
      .map((group) => ({ ...group, lines: group.lines.filter(({ changed }) => changed) }))
      .filter(({ lines }) => lines.length > 0)
    : groups

  return (
    <AppReadTable className="erp-dev-product-changes-version-diff" aria-label="决定版本对比">
      <colgroup>
        <col className="erp-dev-product-changes-diff-label" />
        <col />
        <col />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">比较项</th>
          <th scope="col"><DecisionVersionHeading version={comparison} label="对比" /></th>
          <th scope="col"><DecisionVersionHeading version={viewed} label="查看" /></th>
        </tr>
      </thead>
      {visibleGroups.length === 0 && (
        <tbody><tr><td colSpan={3}>这两版的对比内容一致。</td></tr></tbody>
      )}
      {visibleGroups.map(({ key, label, lines }) => (
        <tbody key={key}>
          {lines.map(({ before, after, changed, lineIndex }, index) => (
            <tr key={lineIndex} data-changed={changed}>
              {index === 0 && <th scope="rowgroup" rowSpan={lines.length}>{label}</th>}
              <td data-difference={changed && before !== null ? 'removed' : undefined}>
                <DecisionLine side="before" content={before} peer={after} changed={changed} reference={key === 'diagram' || key === 'attachments'} />
              </td>
              <td data-difference={changed && after !== null ? 'added' : undefined}>
                <DecisionLine side="after" content={after} peer={before} changed={changed} reference={key === 'diagram' || key === 'attachments'} />
              </td>
            </tr>
          ))}
        </tbody>
      ))}
    </AppReadTable>
  )
}
