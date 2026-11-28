import { useLayoutEffect, useRef, useState } from 'react'
import { Button, Tag } from 'antd'
import { ArrowRightOutlined } from '@ant-design/icons'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import Pagination from '@/common/components/pagination/AppPagination'
import SearchInput from '@/common/components/SearchInput'
import { DEV_TESTING_PROJECT_MAP_API } from '../config/devTestingProjectReader.mjs'
import useDevTestingProjectRead from '../hooks/useDevTestingProjectRead.mjs'
import DevSourceReferences from './DevSourceReferences.jsx'
import DevTimestamp from './DevTimestamp.jsx'
import { WorkbenchNotice, WorkbenchSection, WorkbenchToolbar } from './WorkbenchPattern.jsx'
import '../styles/dev-testing-process-map.css'

const MAP_DETAIL = 'project-testing-process-detail'
const TREE_WIDTH = 680
const EMPTY_SELECTION = { group: '', process: '', step: '' }
const TREE_ROOT = 'root'
const branchLabels = { group: '验证分类', process: '流程或专题', step: '验证步骤' }
const orderLabels = {
  sequence: '按登记顺序执行',
  flow: '按分支条件、依赖与并行关系执行',
  related: '按本次验证范围选用',
}

function groupCount({ id, stepCount, scenarioCount }) {
  if (id === 'business') return `${stepCount - scenarioCount} 步 · ${scenarioCount} 个场景`
  if (id === 'rules') return `${stepCount} 项用例关联`
  return `${stepCount} 个步骤`
}

function MapReference({ link, onRead }) {
  if (link.localOnly && import.meta.env.PLUSH_STANDALONE_WORKBENCH) return null
  return link.mode === 'link' ? (
    <Button type="link" href={link.to} target="_blank" rel="noopener noreferrer">{link.label}<ArrowRightOutlined aria-hidden="true" /></Button>
  ) : (
    <Button type="link" aria-haspopup="dialog" onClick={(event) => onRead(link.to, link.label, event.currentTarget)}>
      {link.label}<ArrowRightOutlined aria-hidden="true" />
    </Button>
  )
}

function StepEntries({ values }) {
  return values.length ? (
    <ul>{values.map((value, index) => <li key={`${index}-${value}`}>{value}</li>)}</ul>
  ) : <p>该项未单独登记。</p>
}

function ProcessStep({ item, items, onRelatedStep, onRead, heading }) {
  const associations = items.filter(({ id }) => item.targets.includes(id))
  const receipts = item.receipts.filter(({ localOnly }) => !localOnly || !import.meta.env.PLUSH_STANDALONE_WORKBENCH)
  return (
    <div className="erp-dev-testing-process-map__step">
      <h4 ref={heading} tabIndex={-1}>{item.title}</h4>
      {item.parallel ? <Tag>并行阶段</Tag> : null}
      <dl>
        <dt>前置条件</dt><dd><StepEntries values={item.before} /></dd>
        <dt>操作</dt><dd><StepEntries values={item.actions} /></dd>
        <dt>预期结果</dt><dd><StepEntries values={item.expected} /></dd>
        <dt>对应回执</dt>
        <dd className="erp-dev-testing-process-map__references">
          {receipts.length ? receipts.map((link) => <MapReference key={`${link.to}-${link.label}`} link={link} onRead={onRead} />)
            : <p>该项尚无登记的回执入口。</p>}
        </dd>
        {item.references.length ? (
          <>
            <dt>阅读依据</dt>
            <dd className="erp-dev-testing-process-map__references">
              {item.references.map((link) => <MapReference key={`${link.to}-${link.label}`} link={link} onRead={onRead} />)}
            </dd>
          </>
        ) : null}
      </dl>
      {item.note ? <p>{item.note}</p> : null}
      {associations.length ? (
        <div className="erp-dev-testing-process-map__references" aria-label="关联步骤与场景">
          {associations.map(({ id, title }) => <Button type="link" key={id} onClick={() => onRelatedStep(id)}>{title}</Button>)}
        </div>
      ) : null}
      <DevSourceReferences references={item.sources} />
    </div>
  )
}

const nodeKey = (level, id) => `${level}:${id}`
const branchId = (level) => `project-testing-map-${level}`

function findTreeNode(tree, key) {
  const nodes = tree?.querySelectorAll('[data-map-node]') ?? []
  return Array.from(nodes).find(({ dataset }) => dataset.mapNode === key)
}

function revealTreeNode(tree, key, focus = false) {
  const node = findTreeNode(tree, key)
  if (!node) return
  if (focus) node.focus({ preventScroll: true })
  node.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

function revealStepPath(tree, group, process, step) {
  revealTreeNode(tree, nodeKey('group', group))
  revealTreeNode(tree, nodeKey('process', process))
  revealTreeNode(tree, nodeKey('step', step), true)
}

function TreeBranch({ level, parent, nodes, active, onSelect, children }) {
  const childId = level === 'step' ? MAP_DETAIL : branchId(level === 'group' ? 'process' : 'step')
  return (
    <ul
      id={branchId(level)}
      className="erp-dev-testing-process-map__branches"
      aria-label={branchLabels[level]}
      data-map-branch={level}
    >
      {nodes.map(({ id, title, description }) => {
        const selected = id === active
        return (
          <li key={id}>
            <div className="erp-dev-testing-process-map__node">
              <Button
                aria-label={title}
                aria-expanded={level === 'step' ? undefined : selected}
                aria-pressed={level === 'step' ? selected : undefined}
                aria-controls={selected ? childId : undefined}
                data-map-node={nodeKey(level, id)}
                data-map-parent={parent}
                data-map-level={level}
                data-map-active={selected}
                onClick={() => onSelect(id)}
              >
                <span>{title}</span>
                {description ? <small>{description}</small> : null}
              </Button>
            </div>
            {selected ? children : null}
          </li>
        )
      })}
    </ul>
  )
}

function visibleNodeBox(node) {
  const box = node.getBoundingClientRect()
  const clip = node.closest('[data-map-branch]')?.getBoundingClientRect()
  const center = (box.top + box.bottom) / 2
  return {
    left: box.left,
    right: box.right,
    y: clip ? Math.max(clip.top, Math.min(clip.bottom, center)) : center,
    visible: !clip || (box.bottom > clip.top && box.top < clip.bottom),
  }
}

function measureConnectors(graph) {
  const surface = graph.getBoundingClientRect()
  const nodes = new Map([...graph.querySelectorAll('[data-map-node]')]
    .map((node) => [node.dataset.mapNode, { ...visibleNodeBox(node), ...node.dataset }]))
  const paths = []
  for (const [key, node] of nodes) {
    const parent = nodes.get(node.mapParent)
    if (!parent || !node.visible) continue
    const left = parent.right - surface.left
    const right = node.left - surface.left
    const from = parent.y - surface.top
    const to = node.y - surface.top
    const middle = (left + right) / 2
    const radius = Math.min(8, Math.abs(to - from) / 2, Math.max(0, (right - left) / 4))
    const direction = Math.sign(to - from)
    const d = `M ${left} ${from} H ${middle - radius} Q ${middle} ${from} ${middle} ${from + radius * direction} V ${to - radius * direction} Q ${middle} ${to} ${middle + radius} ${to} H ${right}`
    paths.push({ key, d, level: node.mapLevel, active: node.mapActive === 'true' })
  }
  return paths.sort((a, b) => Number(a.active) - Number(b.active))
}

function TreeConnections({ tree, groups, group, process, step }) {
  const [paths, setPaths] = useState([])
  useLayoutEffect(() => {
    const graph = tree.current
    if (!graph) return undefined
    let frame
    const draw = () => {
      frame = undefined
      setPaths(measureConnectors(graph))
    }
    const schedule = () => {
      if (frame === undefined) frame = requestAnimationFrame(draw)
    }
    const resize = new ResizeObserver(schedule)
    resize.observe(graph)
    graph.querySelectorAll('[data-map-node], [data-map-branch]').forEach((node) => resize.observe(node))
    graph.addEventListener('scroll', schedule, true)
    draw()
    return () => {
      resize.disconnect()
      graph.removeEventListener('scroll', schedule, true)
      if (frame !== undefined) cancelAnimationFrame(frame)
    }
  }, [tree, groups, group, process, step])

  return (
    <svg className="erp-dev-testing-process-map__connections" aria-hidden="true" focusable="false">
      {paths.map(({ key, d, level, active }) => <path key={key} d={d} data-connection-level={level} data-active={active} />)}
    </svg>
  )
}

function ProcessTree({ tree, groups, group, process, selection, busy, onGroup, onProcess, onStep, onReset }) {
  const [narrow, setNarrow] = useState(false)
  useLayoutEffect(() => {
    const graph = tree.current
    const measure = () => setNarrow(graph.clientWidth < TREE_WIDTH)
    const resize = new ResizeObserver(measure)
    resize.observe(graph)
    measure()
    return () => resize.disconnect()
  }, [tree])

  const stepBranch = process ? (
    <TreeBranch
      key={process.id}
      level="step"
      parent={nodeKey('process', process.id)}
      nodes={process.steps.map((step, index) => ({
        id: step.id,
        title: process.chain && index >= process.chain.stepCount ? `场景 · ${step.title}` : step.title,
      }))}
      active={selection.step}
      onSelect={onStep}
    />
  ) : null
  const processBranch = group ? (
    <TreeBranch
      key={group.id}
      level="process"
      parent={nodeKey('group', group.id)}
      nodes={group.processes.map(({ id, label }) => ({ id, title: label }))}
      active={process?.id}
      onSelect={onProcess}
    >
      {narrow ? stepBranch : null}
    </TreeBranch>
  ) : null

  return (
    <div ref={tree} className="erp-dev-testing-process-map__graph" role="group" aria-label="测试流程脑图" aria-busy={busy} data-layout={narrow ? 'narrow' : 'wide'}>
      {!narrow ? <TreeConnections tree={tree} groups={groups} group={group} process={process} step={selection.step} /> : null}
      <div className="erp-dev-testing-process-map__root">
        <Button type="primary" data-map-node={TREE_ROOT} onClick={onReset}>测试流程总览</Button>
      </div>
      <TreeBranch
        level="group"
        parent={TREE_ROOT}
        nodes={groups.map((entry) => ({ id: entry.id, title: entry.label, description: groupCount(entry) }))}
        active={selection.group}
        onSelect={onGroup}
      >
        {narrow ? processBranch : null}
      </TreeBranch>
      {!narrow ? processBranch : null}
      {!narrow ? stepBranch : null}
    </div>
  )
}

export default function DevTestingProcessMap({ onRead, initialContext, coverage, onCoverageReload }) {
  const [requested, setSelection] = useState(initialContext?.selection ?? null)
  const [query, setQuery] = useState(initialContext?.query || '')
  const [resultPage, setResultPage] = useState(1)
  const [searchReset, setSearchReset] = useState(0)
  const tree = useRef(null)
  const stepHeading = useRef(null)
  const searchInput = useRef(null)
  const focusRequest = useRef(null)
  const overview = useDevTestingProjectRead(DEV_TESTING_PROJECT_MAP_API)
  const groups = overview.data?.groups || []
  const groupId = requested?.group ?? groups[0]?.id ?? ''
  const groupResult = useDevTestingProjectRead(DEV_TESTING_PROJECT_MAP_API, new URLSearchParams({ group: groupId }).toString(), Boolean(groupId))
  const results = useDevTestingProjectRead(DEV_TESTING_PROJECT_MAP_API, new URLSearchParams({ q: query, page: String(resultPage) }).toString(), Boolean(query))
  const detail = groupResult.data?.group
  const process = detail?.processes.find(({ id }) => id === requested?.process)
    || (requested?.step && !requested.process ? detail?.processes.find(({ steps }) => steps.some(({ id }) => id === requested.step)) : null)
    || (requested === null ? detail?.processes[0] : null)
  const item = process?.steps.find(({ id }) => id === requested?.step)
  const selection = { group: groupId, process: process?.id || '', step: item?.id || '' }
  const matches = results.data?.matches || []

  useLayoutEffect(() => {
    if (!item || !focusRequest.current) return
    const target = focusRequest.current
    focusRequest.current = null
    if (target === 'node') {
      revealStepPath(tree.current, groupId, process.id, item.id)
    } else {
      stepHeading.current?.focus({ preventScroll: true })
      stepHeading.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [groupId, item, process])

  const search = (value) => {
    setQuery(value)
    setResultPage(1)
  }
  const clearSearch = () => {
    search('')
    setSearchReset((value) => value + 1)
  }
  const clearOverview = () => {
    clearSearch()
    focusRequest.current = null
    setSelection(null)
    revealTreeNode(tree.current, TREE_ROOT, true)
  }
  const returnToStep = () => {
    if (item) revealStepPath(tree.current, groupId, process.id, item.id)
  }
  const selectStep = (id) => {
    if (id === item?.id) {
      setSelection({ ...selection, step: '' })
    } else {
      focusRequest.current = 'detail'
      setSelection({ ...selection, step: id })
    }
  }
  const chooseMatch = (entry) => {
    if (entry.group === groupId && entry.process === process?.id && entry.step === item?.id) {
      returnToStep()
      return
    }
    focusRequest.current = 'node'
    setSelection({ group: entry.group, process: entry.process, step: entry.step })
  }
  const read = (to, label, element) => onRead(to, label, element, { selection, query })
  const guide = { label: '测试指引', to: '/__dev/testing?view=guide' }
  const coverageLink = coverage.source ? {
    label: '本地覆盖报告',
    to: `/__dev/testing?view=coverage${coverage.source === 'snapshot' ? '&reportSource=snapshot' : ''}`,
  } : null

  return (
    <WorkbenchSection
      title="全项目测试流程"
      className="erp-dev-testing-process-map"
      aria-busy={overview.loading}
      actions={overview.data ? <><MapReference link={guide} onRead={read} /><MapReference link={overview.data.sources} onRead={read} /></> : null}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing || (!query && !requested?.group)) return
        event.stopPropagation()
        if (query) {
          clearSearch()
          searchInput.current?.focus({ preventScroll: true })
        } else if (item) {
          returnToStep()
          setSelection({ ...selection, step: '' })
        } else clearOverview()
      }}
    >
      {overview.loading ? <WorkbenchNotice tone="loading" title="正在读取测试流程登记" /> : null}
      {overview.error ? <WorkbenchNotice tone="error" title={overview.error.message} action={<Button onClick={overview.reload}>重新读取</Button>} /> : null}
      {groups.length ? (
        <WorkbenchToolbar>
          <SearchInput
            ref={searchInput}
            allowClear
            resetKey={searchReset}
            value={query}
            maxLength={200}
            onSearch={search}
            aria-label="搜索项目测试流程"
            placeholder="搜流程、步骤或用例"
          />
        </WorkbenchToolbar>
      ) : null}
      {query ? (
        <section aria-label="测试流程搜索结果" className="erp-dev-testing-process-map__matches" aria-busy={results.loading}>
          {results.loading ? <WorkbenchNotice tone="loading" title="正在匹配测试流程" /> : null}
          {results.error ? <WorkbenchNotice tone="error" title={results.error.message} action={<Button onClick={results.reload}>重新读取</Button>} /> : null}
          {results.data && !matches.length ? <Empty description="没有匹配的测试步骤" /> : null}
          {matches.length ? (
            <>
              <ul>
                {matches.map((entry) => (
                  <li key={`${entry.group}-${entry.process}-${entry.step}`}>
                    <Button type="link" onClick={() => chooseMatch(entry)}>
                      {entry.groupLabel} · {entry.processLabel} · {entry.label}
                    </Button>
                  </li>
                ))}
              </ul>
              <Pagination
                current={results.data.page}
                pageSize={results.data.pageSize}
                total={results.data.total}
                showSizeChanger={false}
                hideOnSinglePage
                onChange={setResultPage}
              />
            </>
          ) : null}
        </section>
      ) : null}
      {groups.length ? (
        <ProcessTree
          tree={tree}
          groups={groups}
          group={detail}
          process={process}
          selection={selection}
          busy={groupResult.loading}
          onGroup={(id) => setSelection({ ...EMPTY_SELECTION, group: id === groupId ? '' : id })}
          onProcess={(id) => setSelection({ group: groupId, process: id === process?.id ? '' : id, step: '' })}
          onStep={selectStep}
          onReset={clearOverview}
        />
      ) : null}
      {groupResult.loading ? <WorkbenchNotice tone="loading" title="正在读取选中流程" /> : null}
      {groupResult.error ? <WorkbenchNotice tone="error" title={groupResult.error.message} action={<Button onClick={groupResult.reload}>重新读取</Button>} /> : null}
      {detail?.id === 'rules' && coverage.label ? (
        <div className="erp-dev-testing-process-map__context" aria-live="polite">
          <Tag color={coverage.color}>{coverage.label}</Tag>
          {coverage.generatedAt ? <DevTimestamp value={coverage.generatedAt} /> : null}
          {coverageLink ? <MapReference link={coverageLink} onRead={read} /> : null}
          {coverage.color === 'error' ? <Button type="link" onClick={onCoverageReload}>重新读取本地报告</Button> : null}
        </div>
      ) : null}
      {process ? (
        <div className="erp-dev-testing-process-map__context">
          <span>{orderLabels[process.order]}</span>
          {process.description ? <p>{process.description}</p> : null}
        </div>
      ) : null}
      <div id={MAP_DETAIL} hidden={!item}>
        {item ? (
          <WorkbenchSection
            flat
            className="erp-dev-testing-process-map__detail"
            aria-label="步骤详情"
            tools={<Button size="small" onClick={returnToStep}>返回选中步骤</Button>}
          >
            <ProcessStep item={item} items={process.steps} heading={stepHeading} onRead={read} onRelatedStep={selectStep} />
          </WorkbenchSection>
        ) : null}
      </div>
    </WorkbenchSection>
  )
}
