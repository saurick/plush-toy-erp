import { useLayoutEffect, useRef, useState } from 'react'
import { useNavigationType } from 'react-router-dom'
import { Button, Tag } from 'antd'
import { ArrowRightOutlined } from '@ant-design/icons'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { DevReferenceLink } from './DevReadingNavigation.jsx'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { createBusinessTablePagination, DEFAULT_BUSINESS_PAGE_SIZE } from '@/common/utils/pagination.mjs'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { downloadDiagramCanvas } from '@/common/components/diagram/downloadDiagramCanvas.js'
import { alignedTrack } from '@/common/components/diagram/diagramRouting.mjs'
import { WorkbenchDiagramCanvas } from './WorkbenchDiagramCanvas.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import Pagination from '@/common/components/pagination/AppPagination'
import SearchInput from '@/common/components/SearchInput'
import Select from '@/common/components/select/AppSelect.jsx'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import DevTestingProcessRoute, { ChangeAdvice, ChangePicker } from './DevTestingProcessRoute.jsx'
import { DEV_TESTING_PROJECT_MAP_API, testingDetailTarget } from '../config/devTestingProjectReader.mjs'
import useDevTestingProjectRead from '../hooks/useDevTestingProjectRead.mjs'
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
  return !testingDetailTarget(link.to) ? (
    <DevReferenceLink buttonType="default" to={link.to}>{link.label}</DevReferenceLink>
  ) : (
    <ToolbarButton size="small" aria-haspopup="dialog" onClick={(event) => onRead(link.to, link.label, event.currentTarget)}>
      {link.label}<ArrowRightOutlined aria-hidden="true" />
    </ToolbarButton>
  )
}

function StepEntries({ values }) {
  return values.length ? (
    <ul>{values.map((value, index) => <li key={`${index}-${value}`}>{value}</li>)}</ul>
  ) : <p>该项未单独登记。</p>
}

function ProcessStep({ item, items, onRelatedStep, onRead }) {
  const associations = items.filter(({ id }) => item.targets.includes(id))
  const receipts = item.receipts.filter(({ localOnly }) => !localOnly || !import.meta.env.PLUSH_STANDALONE_WORKBENCH)
  return (
    <div className="erp-dev-testing-process-map__step">
      <dl>
        <div><dt>前置条件</dt><dd><StepEntries values={item.before} /></dd></div>
        <div><dt>操作</dt><dd><StepEntries values={item.actions} /></dd></div>
        <div><dt>预期结果</dt><dd><StepEntries values={item.expected} /></dd></div>
        {item.note ? <div><dt>缺口与处理</dt><dd>{item.note}</dd></div> : null}
        <div>
          <dt>对应回执</dt>
          <dd className="erp-dev-testing-process-map__references">
            {receipts.length ? receipts.map((link) => <MapReference key={`${link.to}-${link.label}`} link={link} onRead={onRead} />)
              : <p>该项尚无登记的回执入口。</p>}
          </dd>
        </div>
        {item.references.length ? (
          <div>
            <dt>阅读依据</dt>
            <dd className="erp-dev-testing-process-map__references">
              {item.references.map((link) => <MapReference key={`${link.to}-${link.label}`} link={link} onRead={onRead} />)}
            </dd>
          </div>
        ) : null}
      </dl>
      {associations.length ? (
        <div className="erp-dev-testing-process-map__references" aria-label="关联步骤与场景">
          {associations.map(({ id, title }) => <ToolbarButton size="small" key={id} onClick={() => onRelatedStep(id)}>{title}</ToolbarButton>)}
        </div>
      ) : null}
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
                onClick={(event) => onSelect(id, event.currentTarget)}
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

function measureConnectors(graph, svg) {
  // 节点测量使用屏幕坐标，滚动和展开分支时须还原到画布坐标。
  const transform = svg.getScreenCTM()
  if (!transform?.a || !transform.d) return []
  const nodes = new Map([...graph.querySelectorAll('[data-map-node]')]
    .map((node) => [node.dataset.mapNode, { ...visibleNodeBox(node), ...node.dataset }]))
  const paths = []
  for (const [key, node] of nodes) {
    const parent = nodes.get(node.mapParent)
    if (!parent || !node.visible) continue
    const left = (parent.right - transform.e) / transform.a
    const right = (node.left - transform.e) / transform.a
    const from = (parent.y - transform.f) / transform.d
    const to = (node.y - transform.f) / transform.d
    const track = alignedTrack(from, to, 0, graph.clientHeight)
    const middle = (left + right) / 2
    const radius = Math.min(8, Math.abs(to - from) / 2, Math.max(0, (right - left) / 4))
    const direction = Math.sign(to - from)
    const d = track !== null
      ? `M ${left} ${track} H ${right}`
      : `M ${left} ${from} H ${middle - radius} Q ${middle} ${from} ${middle} ${from + radius * direction} V ${to - radius * direction} Q ${middle} ${to} ${middle + radius} ${to} H ${right}`
    paths.push({ key, d, level: node.mapLevel, active: node.mapActive === 'true' })
  }
  return paths.sort((a, b) => Number(a.active) - Number(b.active))
}

// 在同一容器中量取展开后的分支，避免导出时滚动屏幕或漏掉视口外的步骤。
function downloadProcessTree(sheet, title) {
  const copy = sheet.cloneNode(true)
  copy.inert = true
  copy.style.transform = 'none'
  copy.style.left = '-100000px'
  // 查阅提示不属于图源，导出副本仅给实际展开的层级分配空间。
  const hint = copy.querySelector('.erp-dev-testing-process-map__hint-slot')
  if (hint) {
    const graph = hint.parentElement
    const levels = [TREE_ROOT, ...Array.from(graph.querySelectorAll('[data-map-branch]'), (branch) => branch.dataset.mapBranch)]
    hint.remove()
    graph.style.gridTemplateAreas = `"${levels.join(' ')}"`
    graph.style.gridTemplateColumns = `repeat(${levels.length}, minmax(0, 1fr))`
    graph.style.gridTemplateRows = 'auto'
  }
  for (const branch of copy.querySelectorAll('[data-map-branch]')) {
    branch.style.maxBlockSize = 'none'
    branch.style.overflow = 'visible'
  }
  sheet.after(copy)
  try {
    const svg = copy.querySelector('.erp-dev-testing-process-map__connections')
    if (svg) {
      const paths = measureConnectors(svg.parentElement, svg)
      svg.replaceChildren(...paths.map(({ d, level, active }) => {
        const path = document.createElementNS(svg.namespaceURI, 'path')
        path.setAttribute('d', d)
        path.dataset.connectionLevel = level
        path.dataset.active = active
        return path
      }))
    }
    downloadDiagramCanvas(copy, title)
  } finally {
    copy.remove()
  }
}

function TreeConnections({ groups, group, process, step }) {
  const connectors = useRef(null)
  const [paths, setPaths] = useState([])
  useLayoutEffect(() => {
    // 从地图切到已加载的目录时，子组件布局先于父级 ref 绑定。
    const graph = connectors.current.parentElement
    let frame
    const draw = () => {
      frame = undefined
      setPaths(measureConnectors(graph, connectors.current))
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
  }, [groups, group, process, step])

  return (
    <svg ref={connectors} className="erp-dev-testing-process-map__connections" aria-hidden="true" focusable="false">
      {paths.map(({ key, d, level, active }) => <path key={key} d={d} data-connection-level={level} data-active={active} />)}
    </svg>
  )
}

function ProcessTree({ tree, groups, group, process, selection, busy, onGroup, onProcess, onStep, onReset }) {
  const [narrow, setNarrow] = useState(false)
  const anchor = useRef(null)
  const selectBranch = (select) => (id, button) => {
    if (narrow) anchor.current = { button, top: button.getBoundingClientRect().top }
    select(id)
  }
  useLayoutEffect(() => {
    // 纵向目录换项会收起前面的子树。只在本次切换补偿位移，不在网络返回时拉回滚动位置。
    const previous = anchor.current
    anchor.current = null
    if (!narrow || !previous?.button.isConnected) return
    const delta = previous.button.getBoundingClientRect().top - previous.top
    if (Math.abs(delta) < 1) return
    const area = tree.current.closest('.erp-diagram-canvas')
    const scroller = area.scrollHeight > area.clientHeight ? area : window
    scroller.scrollBy({ top: delta, behavior: 'instant' })
  }, [tree, narrow, selection.group, selection.process])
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
      onSelect={selectBranch(onProcess)}
    >
      {narrow ? stepBranch : null}
    </TreeBranch>
  ) : null

  return (
    <div ref={tree} className="erp-dev-testing-process-map__graph" role="group" aria-label="测试流程脑图" aria-busy={busy} data-layout={narrow ? 'narrow' : 'wide'}>
      {!narrow ? <TreeConnections groups={groups} group={group} process={process} step={selection.step} /> : null}
      <div className="erp-dev-testing-process-map__root">
        <Button type="primary" data-map-node={TREE_ROOT} onClick={onReset}>测试流程总览</Button>
      </div>
      <TreeBranch
        level="group"
        parent={TREE_ROOT}
        nodes={groups.map((entry) => ({ id: entry.id, title: entry.label, description: groupCount(entry) }))}
        active={selection.group}
        onSelect={selectBranch(onGroup)}
      >
        {narrow ? processBranch : null}
      </TreeBranch>
      {!narrow ? processBranch : null}
      {!narrow ? stepBranch : null}
      {narrow && busy && <WorkbenchNotice tone="loading" title="正在读取选中流程" />}
      {!narrow && !stepBranch && (
        <div className="erp-dev-testing-process-map__hint-slot">
          <div className="erp-dev-testing-process-map__hint" data-map-hint={group ? 'step' : 'process'} role="status">
            {busy ? '正在读取流程…' : group ? '选择流程或专题，查看验证步骤' :
              selection.group ? '流程暂时不可用' : '选择验证分类，查看流程和步骤'}
          </div>
        </div>
      )}
    </div>
  )
}

export default function DevTestingProcessMap({ navigation: pageTabs, guide, onRead, context, onContextChange, coverage, onCoverageReload }) {
  const { choice, update } = guide
  const directory = choice.directory === true
  const requested = context?.selection ?? null
  const query = context?.query || ''
  const resultPage = context?.resultPage || 1
  const resultSize = context?.resultSize || DEFAULT_BUSINESS_PAGE_SIZE
  const [searchReset, setSearchReset] = useState(0)
  const tree = useRef(null)
  const stepHeading = useRef(null)
  const searchInput = useRef(null)
  const focusRequest = useRef(null)
  const overview = useDevTestingProjectRead(DEV_TESTING_PROJECT_MAP_API)
  const groups = overview.data?.groups || []
  const groupId = directory && requested?.group === '' ? '' : requested?.group || groups[0]?.id || ''
  const groupResult = useDevTestingProjectRead(DEV_TESTING_PROJECT_MAP_API, new URLSearchParams({ group: groupId }).toString(), Boolean(groupId))
  const results = useDevTestingProjectRead(DEV_TESTING_PROJECT_MAP_API, new URLSearchParams({ q: query, page: String(resultPage), pageSize: String(resultSize) }).toString(), Boolean(query))
  const detail = groupResult.data?.group
  const process = detail?.processes.find(({ id }) => id === requested?.process)
    || (requested?.step && !requested.process ? detail?.processes.find(({ steps }) => steps.some(({ id }) => id === requested.step)) : null)
    || (!directory || requested === null ? detail?.processes[0] : null)
  const item = process?.steps.find(({ id }) => id === requested?.step) ||
    (!directory && !requested?.step ? process?.steps[0] : null)
  const selection = { group: groupId, process: process?.id || '', step: item?.id || '' }
  const matches = results.data?.matches || []

  const focusSelection = () => {
    if (!item || !focusRequest.current) return
    if (focusRequest.current === 'node' && !findTreeNode(tree.current, nodeKey('step', item.id))) return
    const target = focusRequest.current
    focusRequest.current = null
    if (target === 'node') {
      revealStepPath(tree.current, groupId, process.id, item.id)
    } else {
      stepHeading.current?.focus({ preventScroll: true })
      stepHeading.current?.scrollIntoView({ block: 'nearest' })
    }
  }
  useLayoutEffect(focusSelection)

  const navigation = useNavigationType()
  const previousStep = useRef(null)
  useLayoutEffect(() => {
    const previous = previousStep.current
    previousStep.current = directory ? item?.id : null
    if (directory && navigation === 'POP' && previous && !item && process?.steps.some(({ id }) => id === previous)) {
      revealStepPath(tree.current, groupId, process.id, previous)
    }
  }, [directory, navigation, item, groupId, process])

  const setSelection = (value) => onContextChange(
    { selection: value, query, resultPage, resultSize },
    { openStep: directory && Boolean(value.step) && !item }
  )
  const search = (value) => {
    onContextChange({ selection: requested, query: value, resultPage: 1, resultSize })
  }
  const clearSearch = () => {
    search('')
    setSearchReset((value) => value + 1)
  }
  const clearOverview = () => {
    focusRequest.current = null
    setSearchReset((value) => value + 1)
    onContextChange({ selection: null, query: '' })
    revealTreeNode(tree.current, TREE_ROOT, true)
  }
  const returnToStep = () => {
    if (item) revealStepPath(tree.current, groupId, process.id, item.id)
  }
  const selectStep = async (id) => {
    if (directory && id === item?.id) {
      setSelection({ ...selection, step: '' })
    } else if (id !== item?.id) {
      if (directory && document.fullscreenElement?.contains(tree.current)) {
        await document.exitFullscreen()
      }
      if (directory || item?.targets.includes(id)) focusRequest.current = 'detail'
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
  const coverageLink = coverage.source ? {
    label: '本地覆盖报告',
    to: `/__dev/testing?view=coverage${coverage.source === 'snapshot' ? '&reportSource=snapshot' : ''}`,
  } : null

  const selectedContent = (
    <>
      {groupResult.loading && !directory ? <WorkbenchNotice tone="loading" title="正在读取选中流程" /> : null}
      {groupResult.error ? <WorkbenchNotice tone="error" title={getActionErrorMessage(groupResult.error, '读取所选流程')} action={<Button onClick={groupResult.reload}>重新读取</Button>} /> : null}
      {detail?.id === 'rules' && coverage.label ? (
        <div className="erp-dev-testing-process-map__context" aria-live="polite">
          <Tag color={coverage.color}>{coverage.label}</Tag>
          {coverage.generatedAt ? <DevTimestamp value={coverage.generatedAt} /> : null}
          {coverageLink ? <MapReference link={coverageLink} onRead={onRead} /> : null}
          {coverage.color === 'error' ? <ToolbarButton onClick={onCoverageReload}>重新读取本地报告</ToolbarButton> : null}
        </div>
      ) : null}
      {directory && process ? (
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
          >
            <WorkbenchToolbar>
              <h4 ref={stepHeading} tabIndex={-1}>{item.title}</h4>
              {item.parallel ? <Tag>并行阶段</Tag> : null}
            </WorkbenchToolbar>
            <ProcessStep item={item} items={process.steps} onRead={onRead} onRelatedStep={selectStep} />
          </WorkbenchSection>
        ) : null}
      </div>
    </>
  )
  const controls = (
    <WorkbenchToolbar className="erp-dev-testing-map-tools">
      {pageTabs}
      {groups.length ? (
        <>
          <Segmented
            aria-label="指引读法"
            options={[{ label: '流程地图', value: 'map' }, { label: '按改动选测', value: 'change' }]}
            value={choice.mode || 'map'}
            onChange={(mode) => update({ mode, directory: false })}
          />
          {!directory && <ToolbarButton onClick={() => update({ directory: true })}>目录脑图</ToolbarButton>}
          {!directory && choice.mode === 'change' && <ChangePicker guide={guide} />}
          {!directory && detail ? (
            <div className="erp-dev-test-route__topic">
              <label htmlFor="testing-process">{detail.label}</label>
              <Select
                id="testing-process"
                showSearch
                optionFilterProp="label"
                allowClear={false /* 不可清空：步骤和回执必须对应已选专题。 */}
                value={process?.id}
                options={detail.processes.map(({ id, label }) => ({ value: id, label }))}
                onChange={(id) => setSelection({ group: groupId, process: id, step: '' })}
              />
            </div>
          ) : null}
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
        </>
      ) : null}
    </WorkbenchToolbar>
  )
  return (
    <WorkbenchSection
      flat={!pageTabs}
      controls={pageTabs ? controls : null}
      aria-label="全项目测试流程"
      className="erp-dev-testing-process-map"
      aria-busy={overview.loading}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || document.fullscreenElement || event.nativeEvent.isComposing || (!query && !requested?.group)) return
        event.stopPropagation()
        if (query) {
          clearSearch()
          searchInput.current?.focus({ preventScroll: true })
        } else if (directory && item) {
          returnToStep()
          setSelection({ ...selection, step: '' })
        } else clearOverview()
      }}
    >
      {overview.loading ? <WorkbenchNotice tone="loading" title="正在读取测试流程登记" /> : null}
      {overview.error ? <WorkbenchNotice tone="error" title={getActionErrorMessage(overview.error, '读取测试流程')} action={<Button onClick={overview.reload}>重新读取</Button>} /> : null}
      {!pageTabs && controls}
      {choice.mode === 'change' && !directory ? <ChangeAdvice guide={guide} /> : null}
      {query ? (
        <section aria-label="测试流程搜索结果" className="erp-dev-testing-process-map__matches" aria-busy={results.loading}>
          {results.loading ? <WorkbenchNotice tone="loading" title="正在匹配测试流程" /> : null}
          {results.error ? <WorkbenchNotice tone="error" title={getActionErrorMessage(results.error, '查询测试用例')} action={<Button onClick={results.reload}>重新读取</Button>} /> : null}
          {results.data && !matches.length ? <Empty description="没有匹配的测试步骤" /> : null}
          {matches.length ? (
            <>
              <ul>
                {matches.map((entry) => (
                  <li key={`${entry.group}-${entry.process}-${entry.step}`}>
                    <ToolbarButton size="small" onClick={() => chooseMatch(entry)}>
                      {entry.groupLabel} · {entry.processLabel} · {entry.label}
                    </ToolbarButton>
                  </li>
                ))}
              </ul>
              <Pagination
                {...createBusinessTablePagination({
                  pagination: { current: results.data.page, pageSize: results.data.pageSize },
                  total: results.data.total,
                  onChange: (page, size) => onContextChange({ selection: requested, query, resultPage: page, resultSize: size }),
                })}
              />
            </>
          ) : null}
        </section>
      ) : null}
      {groups.length && directory ? (
        <DiagramViewer
          renderer={WorkbenchDiagramCanvas}
          diagramKind="mindmap"
          legendItems={[
            { label: '分支线 · 上下级归属' },
            { label: ['层级 · 测试分组', detail && '流程', process && '步骤'].filter(Boolean).join(' / ') },
          ]}
          title="测试流程脑图"
          layout="fluid"
          directionBreakpoint={TREE_WIDTH}
          download={downloadProcessTree}
        >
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
        </DiagramViewer>
      ) : null}
      {directory ? selectedContent : groups.length ? (
        <DevTestingProcessRoute
          tree={tree}
          groups={groups}
          groupCount={groupCount}
          orderLabel={orderLabels[process?.order]}
          group={detail}
          process={process}
          selection={selection}
          onGroup={(group) => setSelection({ ...EMPTY_SELECTION, group })}
          onStep={selectStep}
          onReset={clearOverview}
          onReady={focusSelection}
        >
          {selectedContent}
        </DevTestingProcessRoute>
      ) : null}
    </WorkbenchSection>
  )
}
