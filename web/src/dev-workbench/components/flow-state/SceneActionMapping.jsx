import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Flex } from 'antd'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import SearchInput from '@/common/components/SearchInput.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import { useTableStickyToolbar } from '@/common/components/table/TableStickyHeader.jsx'
import TableScrollRegion from '@/common/components/table/TableScrollRegion.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import { readChainAuditReport, readChainVerificationBatches } from '../../config/devBusinessChainVerification.mjs'
import { chainAuditStepKeysWithEvidence } from '../../config/devBusinessChainAudit.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../../config/devFlowStateCatalog.mjs'
import { PRODUCTION_SCENE } from '../../config/devBusinessScenes.mjs'
import { CYCLE_ACTION, FLOW_API } from '../../config/devFlowProposal.mjs'
import { requestWorkbenchJson } from '../../config/devWorkbenchRequest.mjs'
import { bindCycleOccurrences } from '../../config/devProductionCycleEvidence.mjs'
import { ChainActionFacts } from './BusinessChainReadingDetails.jsx'
import { businessChainActionFacts } from '../../config/devBusinessChainProjection.mjs'
import { auditMappingRows, sceneActionMapping } from '../../config/devSceneActionMapping.mjs'

const read = (path, signal) => requestWorkbenchJson(fetch, path, { method: 'GET', signal })
const date = (at) => new Date(at).toLocaleString('zh-CN', { hour12: false })

async function readEvidence(option, scene, mappings, signal) {
  if (!option.run) {
    const audit = await readChainAuditReport({ batch: option.value, signal })
    const checked = chainAuditStepKeysWithEvidence(audit.report, audit.files)
    return {
      note: audit.freshness === 'historical' ? '历史批次 · 当前版本需复验' : '归档批次 · 未确认与当前版本一致',
      evidence: auditMappingRows(audit, mappings, checked),
    }
  }
  const { plan, run } = option
  const value = await read(`${FLOW_API}/${plan}/${run}`, signal)
  const { receipt, operation } = value
  if (value.id !== plan || operation?.id !== run || !receipt) throw new Error('回执不匹配')
  if (!value.current || !receipt.current || operation.status !== 'completed') {
    return { note: '历史整单 · 请在整单案例中查看原回执，当前版本需复验。' }
  }
  const evidence = new Map()
  for (const { actions, step } of bindCycleOccurrences(scene.sections, receipt.steps)) {
    if (!step.orderID || step.orderID !== receipt.orderID || (!step.operations.length && !step.blocked)) continue
    for (const [row, status] of actions) {
      if (!evidence.has(row)) evidence.set(row, [])
      evidence.get(row).push({
        label: `第 ${step.sequence} 步 · ${status || (actions.size > 1 ? row.label : step.label)}`,
        detail: status && status !== '无库存读权' ? step.label : '',
        hasProof: true,
      })
    }
  }
  return { note: `同版整单 · 模拟生产单 ${receipt.order}`, evidence }
}

function useEvidence(scene, mappings) {
  const [revision, setRevision] = useState(0)
  const [directory, setDirectory] = useState(null)
  const [batch, setBatch] = useState('')
  const [result, setResult] = useState(null)
  const option = directory?.options.find((item) => item.value === batch)
  useEffect(() => {
    const job = new AbortController()
    const { signal } = job
    const chains = new Set([...mappings.values()].flatMap(({ steps }) => steps.map(({ chain }) => chain)))
    const archive = readChainVerificationBatches({ signal }).then((items) => items
      .filter((item) => item.status === 'ready' && item.chainKeys.some((key) => chains.has(key)))
      .map((item) => ({ value: item.id, label: `${item.title} · ${date(item.generatedAt)}` })))
    const requests = [archive]
    if (scene.key === PRODUCTION_SCENE) {
      requests.push(read(`${FLOW_API}/${CYCLE_ACTION}`, signal).then(({ runs }) =>
        runs.map(({ plan, run, finishedAt }) => ({ plan, run, value: `cycle:${run}`, label: `生产整单试跑回执 · ${date(finishedAt)}` }))))
    }
    Promise.allSettled(requests).then((results) => {
      if (signal.aborted) return
      const options = results.flatMap((item) => item.value || [])
      const errors = results.flatMap((item, index) => item.status === 'rejected'
        ? [index ? '本机整单清单不可用' : '链路批次读取失败'] : [])
      setDirectory({ options, errors })
    })
    return () => job.abort()
  }, [scene, mappings, revision])
  useEffect(() => {
    if (!option) return
    const job = new AbortController()
    readEvidence(option, scene, mappings, job.signal).then((data) => {
      if (!job.signal.aborted) setResult({ option, ...data })
    }).catch(() => {
      if (!job.signal.aborted) setResult({ option, error: '无法核对该批次，请重新读取。' })
    })
    return () => job.abort()
  }, [option, scene, mappings])
  const selected = option && result?.option === option ? result : null
  return {
    directory,
    batch,
    selected,
    change: (key) => { setResult(null); setBatch(key || '') },
    refresh: () => { setDirectory(null); setResult(null); setBatch(''); setRevision((r) => r + 1) },
  }
}

function Identifier({ value }) {
  return <div>{value.split(/(?<=[._:])/u).map((part, i) => <React.Fragment key={i}>{part}<wbr /></React.Fragment>)}</div>
}

function Implementation({ mapping, result, allCalls }) {
  const { interfaces, commands, kind } = mapping
  const keys = commands.filter((key) => !interfaces.some((rpc) => rpc.key.endsWith(`.${key}`) || rpc.calls.includes(key)))
  return (
    <>
      <small>{kind}{keys.length > 0 && ' · 登记命令'}</small>
      {mapping.issues.map((issue) => <strong key={issue}>{issue}</strong>)}
      {keys.map((key) => <Identifier key={key} value={key} />)}
      {mapping.taskAction && (
        <div>
          <small>派发后办理任务 · 不代表过账</small>
          <Identifier value={mapping.taskAction} />
        </div>
      )}
      {!interfaces.length && !keys.length && (kind === '结果读回' ? result : '待核对')}
      {interfaces.map(({ key, registered, calls, targets, sources }) => (
        <div key={key}>
          <small>{registered ? '接口' : '接口待核对'}{interfaces.length > 1 && ` · ${sources.join('、')}`}</small>
          <Identifier value={key} />
          <small>{allCalls ? '全部静态调用' : '对应调用'}</small>
          {calls.filter((call) => allCalls || targets.includes(call)).map((call) => <Identifier key={call} value={call} />)}
        </div>
      ))}
    </>
  )
}

export default function SceneActionMapping({ scene, composition, section, row, select, detailId }) {
  const mappings = useMemo(() => sceneActionMapping(scene, composition, catalog), [scene, composition])
  const facts = useMemo(() => new Map([...mappings].map(([action, mapping]) => {
    // 履约工序可借用场景上下文，只有明确绑定的登记步骤能说明状态。
    const steps = mapping.steps.map(({ chain, key }) => {
      const definition = catalog.businessChains.find((item) => item.key === chain)
      return businessChainActionFacts(catalog, definition, definition.steps.find((step) => step.key === key))
    })
    return [action, steps]
  })), [mappings])
  const { directory, batch, selected, change, refresh } = useEvidence(scene, mappings)
  const toolbar = useRef(null)
  useTableStickyToolbar(toolbar, true)
  const [query, setQuery] = useState('')
  const [names, showNames] = useState(false)
  const [kind, setKind] = useState('')
  const [allCalls, setAllCalls] = useState(false)
  const categories = [...new Set([...mappings.values()].map((item) => item.kind))]
  const [onlyMissing, setOnlyMissing] = useState(false)
  const evidence = selected?.evidence
  const rows = scene.sections.flatMap((item) => item.rows.flatMap((action) => {
    const mapping = mappings.get(action)
    if (kind && mapping.kind !== kind) return []
    const { interfaces, commands, rules, decisions } = mapping
    const notes = evidence?.get(action)
    const missing = mapping.issues.length > 0 || (evidence && !notes?.some((note) => note.hasProof))
    const keywords = [item.title, action.label, mapping.kind, mapping.taskAction, ...mapping.issues, ...action.roles, ...commands, ...decisions,
      ...facts.get(action).flatMap((item) => item.keywords),
      ...interfaces.flatMap(({ key, calls, targets }) => [key, ...(allCalls ? calls : targets)]),
      ...rules.flatMap((rule) => [rule.label, ...rule.tests.map((test) => test.name)])]
    if ((onlyMissing && !missing) || !keywords.join(' ').toLowerCase().includes(query.toLowerCase())) return []
    return [{ item, action, mapping, notes }]
  }))
  return (
    <>
      <div className="erp-scene__mapping-tools" ref={toolbar}>
        <FixedFilterPicker
          label="办理方式"
          value={kind}
          emptyLabel="全部方式"
          options={categories.map((value) => ({ value, label: value }))}
          onChange={setKind}
        />
        <SearchInput className="erp-scene__mapping-search" aria-label="搜索动作对应表" placeholder="动作、状态、入口、规则或用例" value={query} allowClear submitOnClear onSearch={(q) => setQuery(q.trim())} />
        <ToolbarButton aria-pressed={onlyMissing} onClick={() => setOnlyMissing(!onlyMissing)}>{onlyMissing ? '显示全部' : '只看缺项'}</ToolbarButton>
        <ToolbarButton aria-pressed={names} onClick={() => showNames(!names)}>{names ? '显示用例数' : '显示用例名'}</ToolbarButton>
        <strong role="status">{rows.length} / {mappings.size} 项</strong>
      </div>
      <Flex gap="small" wrap align="center">
        <AppSelect
          className="erp-scene__mapping-batch"
          label="实测批次"
          aria-label="动作对应实测批次"
          placeholder="选择实测批次"
          value={batch || undefined}
          onChange={change}
          options={directory?.options || []}
        />
        <ToolbarButton onClick={refresh}>重新读取</ToolbarButton>
        <ToolbarButton aria-pressed={allCalls} onClick={() => setAllCalls(!allCalls)}>{allCalls ? '只看对应调用' : '显示全部调用'}</ToolbarButton>
        {!directory ? '读取批次清单…' : directory.errors.join('、') || (!directory.options.length && '暂无可查批次')}
        {batch && <span role={selected?.error ? 'alert' : 'status'}>{selected?.error || selected?.note || '正在核对批次…'}</span>}
      </Flex>
      <span>
        当前列表有 {rows.filter(({ mapping }) => mapping.interfaces.length).length} 项关联接口，
        {rows.filter(({ mapping }) => mapping.issues.length).length} 项登记待核对。静态调用和用例登记不代表已执行。选行回到对应环节。
        {batch && '所属步骤的结果不代表每个子动作都已执行。'}
      </span>
      <TableScrollRegion useToolbar stickyHeader className="erp-scene__scroll" role="region" tabIndex={0} aria-label="场景动作对应关系">
        <AppReadTable className="erp-scene__grid erp-scene__model erp-scene__mapping">
          <thead>
            <tr>
              <th scope="col">环节与动作{batch && ' · 本批记录'}</th>
              <th scope="col">实现入口</th>
              <th scope="col">对象状态与接续动作</th>
              <th scope="col">决策、验证规则与用例</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ item, action, mapping, notes }) => (
              <tr
                key={item.key + action.id}
                data-active={item === section && row === action}
                aria-controls={detailId}
                {...recordRowAction(() => select(item, action), { popup: false, title: `定位到${item.title} · ${action.label}` })}
              >
                <th scope="row">
                  <small>{item.title}</small>{action.label}<small>{action.roles.join('、')}</small>
                  {batch && (
                    <div className="erp-scene__mapping-proof">
                      {notes?.map(({ label, detail }, index) => (
                        <div key={index}>{label}<small>{detail}</small></div>
                      )) || (evidence ? '本批未见' : '待核对')}
                    </div>
                  )}
                </th>
                <td><Implementation mapping={mapping} result={action.result} allCalls={allCalls} /></td>
                <td>
                  {facts.get(action).length ? facts.get(action).map((item) => (
                    <ChainActionFacts key={item.step.key} facts={item} />
                  )) : '未绑定链路动作'}
                </td>
                <td>
                  {mapping.decisions.map((label) => <small key={label}>决策 · {label}</small>)}
                  {mapping.rules.map(({ id, label, tests }) => (
                    <div key={id}>
                      {label} · {tests.length} 项
                      {names && tests.map((test) => <small key={test.name}>{test.name}</small>)}
                    </div>
                  ))}
                  {mapping.missingRules.length > 0 && <strong>规则引用待核对</strong>}
                  {!mapping.rules.length && '未登记规则'}
                </td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={4}>没有匹配的动作</td></tr>}
          </tbody>
        </AppReadTable>
      </TableScrollRegion>
    </>
  )
}
