import React, {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import {
  ApartmentOutlined,
  BranchesOutlined,
  MenuUnfoldOutlined,
  NodeIndexOutlined,
} from '@ant-design/icons'
import { Button, Checkbox, Tag } from 'antd'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented.jsx'
import Select from '@/common/components/select/AppSelect'
import DevRelationshipCanvas from './DevRelationshipCanvas.jsx'
import DevRelationshipCatalog from './DevRelationshipCatalog.jsx'
import {
  RelationshipCard,
  RelationshipInspector,
  RelationshipLegend,
  RelationshipTrace,
} from './DevRelationshipReading.jsx'
import DevSystemArchitecture from './DevSystemArchitecture.jsx'
import {
  DEV_SYSTEM_ARCHITECTURE_FULL,
  DEV_SYSTEM_ARCHITECTURE_SECTIONS,
} from '../config/devSystemArchitecture.mjs'
import {
  DEV_PROJECT_GRAPH_EXAMPLES,
  DEV_PROJECT_GRAPH_MODELS,
  DEV_PROJECT_GRAPH_READING,
  DEV_PROJECT_GRAPH_TOPIC_GROUPS,
} from '../config/devRelationshipPerspectives.mjs'
import {
  buildProjectGraph,
  projectGraphEdgeKey,
  resolveProjectGraphSelection,
  resolveSystemArchitectureSelection,
  updateProjectGraphSearch,
  updateSystemArchitectureSearch,
} from '../config/devProjectGraph.mjs'
import '../styles/dev-project-relationships.css'

const FULL_ARCHITECTURE_READING = {
  relation: '调用与数据关系',
  reference: '引用与约束',
}
const readingOptions = [
  {
    value: 'map',
    label: (
      <>
        <NodeIndexOutlined aria-hidden="true" /> 全图对照
      </>
    ),
  },
  {
    value: 'trace',
    label: (
      <>
        <BranchesOutlined aria-hidden="true" /> 逐点追踪
      </>
    ),
  },
]
const sectionOptions = DEV_SYSTEM_ARCHITECTURE_SECTIONS.map(({ id, name }) => ({
  value: id,
  label: name,
}))
const modelForExample = (example) =>
  Object.keys(DEV_PROJECT_GRAPH_MODELS).find((key) =>
    DEV_PROJECT_GRAPH_MODELS[key].examples.includes(example)
  )
const catalogMedia = () => window.matchMedia('(max-width: 680px)')
const subscribeCatalogWidth = (notify) => {
  const media = catalogMedia()
  media.addEventListener('change', notify)
  return () => media.removeEventListener('change', notify)
}
const isCatalogNarrow = () => catalogMedia().matches

function revealNode(root, readMode, full, origin) {
  const selector =
    readMode === 'trace'
      ? '.erp-dev-relations__trace [data-current-node]'
      : '.erp-dev-relations__map [data-current-node], .erp-dev-relations__architecture-map [data-current-node]'
  const heading = root?.querySelector(selector)
  if (!heading || heading.closest('[hidden]')) return
  if (
    origin === 'peer' ||
    (readMode === 'map' &&
      (full || root.clientWidth <= 815) &&
      origin === 'mark')
  ) {
    heading.scrollIntoView({ block: 'nearest' })
  }
  if (origin === 'peer') heading.focus({ preventScroll: true })
}

function RelationshipNotes({ graph, model, full, references }) {
  return (
    <div className="erp-dev-relations__notes">
      <section
        className="erp-dev-relations__model erp-dev-reading-section"
      >
        <h3>图模型说明</h3>
        <div>
          <strong>
            {full ? '系统架构 · 分区与跨区关系' : graph.classification.label}
          </strong>
          <p>
            {full
              ? '分区绘出本区连线。选择节点后，可以沿直接关系跨分区查看。'
              : graph.caption}
          </p>
          <p>
            {references
              ? '叠加跨目录引用后，主数据出现两个来源，整体成为一般有向无环图。'
              : model.definition}
          </p>
        </div>
      </section>
      <div className="erp-dev-relations__sources">
        <span>结构示例 · 实际结果请到对应工具核对</span>
        <nav aria-label="本图依据">
          <span>本图依据</span>
          {graph.destinations.map(({ label, route }) => (
            <Link key={route} to={route}>
              {label}
            </Link>
          ))}
        </nav>
      </div>
    </div>
  )
}

export default function DevProjectRelationships({ active = true }) {
  const location = useLocation()
  const navigate = useNavigate()
  const params = new URLSearchParams(location.search)
  const selected = resolveProjectGraphSelection(params)
  const { modelKey, exampleKey, references, highlightReturns } = selected
  const architecture = resolveSystemArchitectureSelection(params)
  const full = Boolean(architecture?.full)
  const selectedId = architecture?.nodeId ?? selected.nodeId
  const modelCatalog = params.get('catalog') === 'models'
  const readMode = params.get('reading') === 'trace' ? 'trace' : 'map'
  const model = DEV_PROJECT_GRAPH_MODELS[modelKey]
  const graph = useMemo(
    () =>
      exampleKey
        ? buildProjectGraph(exampleKey, { references, highlightReturns })
        : null,
    [exampleKey, references, highlightReturns]
  )
  const whole = full ? DEV_SYSTEM_ARCHITECTURE_FULL : graph
  const reading = full
    ? FULL_ARCHITECTURE_READING
    : DEV_PROJECT_GRAPH_READING[exampleKey]
  const group = DEV_PROJECT_GRAPH_TOPIC_GROUPS.find(({ examples }) =>
    examples.includes(exampleKey)
  )
  const [query, setQuery] = useState('')
  const [mobileCatalogOpen, setMobileCatalogOpen] = useState(false)
  const narrowCatalog = useSyncExternalStore(
    subscribeCatalogWidth,
    isCatalogNarrow
  )
  const catalogId = useId()
  const inspectorId = useId()
  const searchRef = useRef(null)
  const catalogButton = useRef(null)
  const reader = useRef(null)
  const architectureButton = useRef(null)
  const lastFull = useRef(full)
  const pendingFocus = useRef('')
  const overviewScroll = useRef(null)
  const canvasPresentations = useRef(new Map())
  const navState = location.state?.projectRelationships ?? {}
  const { relatedReturn } = navState
  const priorRelated = useRef(relatedReturn)
  const getCanvasPresentation = (key) => {
    const presentations = canvasPresentations.current
    if (!presentations.has(key)) {
      presentations.set(key, { position: { left: 0, top: 0 } })
    }
    return presentations.get(key)
  }

  const focusTrace = () =>
    requestAnimationFrame(() => {
      reader.current
        ?.querySelector('.erp-dev-relations__trace [aria-pressed="true"]')
        ?.focus({ preventScroll: true })
    })

  const navigateTo = (next, patch, replace = false) => {
    navigate(
      {
        pathname: location.pathname,
        search: next.toString(),
        hash: location.hash,
      },
      {
        preventScrollReset: true,
        state: {
          ...location.state,
          projectRelationships: { ...navState, ...patch },
        },
        replace,
      }
    )
  }

  const updateGraph = (changes, patch) =>
    navigateTo(updateProjectGraphSearch(params, changes), patch)
  const updateNode = (next, id) =>
    architecture
      ? updateSystemArchitectureSearch(next, { nodeId: id })
      : updateProjectGraphSearch(next, { nodeId: id })

  useLayoutEffect(() => {
    if (!active) return
    let focus = pendingFocus.current
    pendingFocus.current = ''
    const source = priorRelated.current
    priorRelated.current = relatedReturn
    if (
      source &&
      !relatedReturn &&
      location.search.slice(1) === source.search
    ) {
      setQuery(source.query)
      window.scrollTo({ top: source.scroll })
      focus = 'related'
    } else if (!source && relatedReturn) {
      setQuery('')
    }
    if (!full && lastFull.current && architectureButton.current) {
      const position = overviewScroll.current ?? navState.overviewScroll
      if (position == null) {
        architectureButton.current.scrollIntoView({ block: 'nearest' })
      } else {
        window.scrollTo({ top: position })
      }
      architectureButton.current.focus({ preventScroll: true })
    }
    lastFull.current = full
    if (focus === 'related') {
      const visible =
        readMode === 'trace'
          ? '.erp-dev-relations__trace'
          : '.erp-dev-relations__map'
      reader.current
        ?.querySelector(`${visible} [data-related-example]`)
        ?.focus({ preventScroll: true })
      return
    }
    if (focus === 'heading') {
      reader.current?.querySelector('h2')?.focus({ preventScroll: true })
      return
    }
    if (focus === 'architecture') {
      reader.current?.querySelector('h2')?.focus()
      return
    }
    if (focus === 'index' || focus === 'fullscreen') return
    revealNode(reader.current, readMode, full, focus)
  }, [
    active,
    full,
    readMode,
    location.key,
    location.search,
    relatedReturn,
    navState.overviewScroll,
  ])

  const showCatalog = () => {
    setMobileCatalogOpen(true)
    requestAnimationFrame(() =>
      searchRef.current?.focus({ preventScroll: true })
    )
  }
  const hideCatalog = () => {
    setMobileCatalogOpen(false)
    requestAnimationFrame(() =>
      catalogButton.current?.focus({ preventScroll: true })
    )
  }

  const selectExample = (key, asModel = false, returnContext = null) => {
    if (narrowCatalog && mobileCatalogOpen) hideCatalog()
    if (asModel ? key === modelKey : key === exampleKey) return
    const nextModel = asModel ? key : key ? modelForExample(key) : modelKey
    const nextExample = asModel
      ? DEV_PROJECT_GRAPH_MODELS[key].examples[0]
      : key
    const next = updateProjectGraphSearch(params, {
      modelKey: nextModel,
      exampleKey: nextExample,
      nodeId:
        (readMode === 'trace' &&
          DEV_PROJECT_GRAPH_EXAMPLES[nextExample]?.nodes[0]?.id) ||
        '',
    })
    if (returnContext) {
      pendingFocus.current = 'heading'
      setQuery('')
    }
    navigateTo(next, {
      relatedReturn: returnContext && {
        ...returnContext,
      },
    })
  }

  const selectNode = (id, origin = 'mark') => {
    if (id === selectedId) {
      revealNode(reader.current, readMode, full, origin)
      return
    }
    pendingFocus.current = origin
    navigateTo(updateNode(params, id))
  }
  const clearNode = () => {
    pendingFocus.current = 'peer'
    navigateTo(updateNode(params, ''))
  }

  const changeReading = (nextMode) => {
    const next =
      nextMode === 'trace' && !selectedId
        ? updateNode(params, whole.nodes[0].id)
        : new URLSearchParams(params)
    if (nextMode === 'trace') next.set('reading', 'trace')
    else next.delete('reading')
    navigateTo(next)
  }

  const changeCatalog = (mode) => {
    const next = new URLSearchParams(params)
    if (mode === 'models') next.set('catalog', 'models')
    else next.delete('catalog')
    navigateTo(next)
  }

  const toggleArchitecture = () => {
    if (!full) overviewScroll.current = window.scrollY
    const next = updateSystemArchitectureSearch(params, { full: !full })
    if (!full && readMode === 'trace') {
      next.set('architectureNode', DEV_SYSTEM_ARCHITECTURE_FULL.nodes[0].id)
    }
    if (!full) pendingFocus.current = 'architecture'
    navigateTo(next, { overviewScroll: overviewScroll.current })
  }

  const jumpToSection = (id) => {
    // 选择器在鼠标按下时排队归还焦点。分区定位排在这次回焦之后，避免滚回页首。
    window.setTimeout(() => {
      const section = reader.current?.querySelector(
        `[data-architecture-section="${id}"]`
      )
      section?.scrollIntoView({ block: 'start' })
      section?.querySelector('h3')?.focus({ preventScroll: true })
    }, 0)
  }

  const inspector = {
    graph: whole,
    selectedId,
    reading,
    highlightReturns,
    onSelect: selectNode,
    onRelated: (key) =>
      selectExample(key, false, {
        search: params.toString(),
        query,
        scroll: window.scrollY,
      }),
    onClear: readMode === 'map' && !full ? clearNode : undefined,
  }

  if (!active) return null

  return (
    <section className="erp-dev-relations" aria-label="项目关系图">
      <SplitLayout
        className="erp-dev-relations__workspace"
        resizable
        data-mobile-catalog={mobileCatalogOpen}
        active={!narrowCatalog}
        label="调整项目关系目录宽度"
        controls={catalogId}
        storageKey="plush_dev_relations_catalog_width"
        initialRatio={0.25}
        min={165}
        max={400}
        minOther={435}
        stackAt={650}
      >
        <DevRelationshipCatalog
          catalogId={catalogId}
          modelCatalog={modelCatalog}
          selected={selected}
          query={query}
          setQuery={setQuery}
          searchRef={searchRef}
          onModeChange={changeCatalog}
          onSelect={selectExample}
          onHide={narrowCatalog ? hideCatalog : undefined}
        />
        <div className="erp-dev-relations__reader" ref={reader}>
          <header className="erp-dev-relations__heading">
            <div className="erp-dev-relations__breadcrumb">
              {narrowCatalog ? (
                <Button
                  ref={catalogButton}
                  type="link"
                  size="small"
                  className="erp-dev-relations__catalog-toggle"
                  aria-controls={catalogId}
                  aria-expanded={mobileCatalogOpen}
                  onClick={mobileCatalogOpen ? hideCatalog : showCatalog}
                  icon={<MenuUnfoldOutlined aria-hidden="true" />}
                >
                  目录
                </Button>
              ) : null}
              <span>
                {full
                  ? `${group.label} / ${graph.name}`
                  : (group?.label ?? '图模型')}
              </span>
            </div>
            <div className="erp-dev-relations__title">
              <h2 tabIndex={-1}>
                {full ? '完整架构图' : (graph?.name ?? model.name)}
              </h2>
              <Tag data-project-graph-classification>
                {full
                  ? `${DEV_SYSTEM_ARCHITECTURE_SECTIONS.length} 个分区 · ${whole.nodes.length} 个节点 · ${whole.edges.length} 条关系`
                  : architecture
                    ? '系统架构'
                    : (graph?.classification.label ?? model.summary)}
              </Tag>
            </div>
            <p className="erp-dev-relations__question">
              {full
                ? '从使用入口到工程交付，按分区读职责，沿节点查看跨区关系。'
                : (reading?.question ?? model.definition)}
            </p>
            <div className="erp-dev-relations__reading-controls">
              {graph ? (
                <SlidingSegmented
                  size="small"
                  hierarchy="secondary"
                  options={readingOptions}
                  value={readMode}
                  aria-label="阅读方式"
                  onChange={changeReading}
                />
              ) : null}
              <div className="erp-dev-relations__options">
                {modelCatalog && (model.examples.length > 1 || !graph) ? (
                  <div className="erp-dev-relations__example">
                    <span>项目示例</span>
                    <Select
                      placeholder="请选择项目示例"
                      aria-label="项目示例"
                      value={exampleKey || undefined}
                      virtual={false}
                      options={model.examples.map((key) => ({
                        value: key,
                        label: DEV_PROJECT_GRAPH_EXAMPLES[key].name,
                      }))}
                      onChange={(key) => selectExample(key ?? '')}
                    />
                  </div>
                ) : null}
                {graph?.referenceEdge ? (
                  <Checkbox
                    checked={references}
                    onChange={(event) =>
                      updateGraph({ references: event.target.checked })
                    }
                  >
                    叠加跨目录引用
                  </Checkbox>
                ) : null}
                {graph?.edges.some(({ kind }) => kind === 'return') ? (
                  <Checkbox
                    checked={highlightReturns}
                    onChange={(event) =>
                      updateGraph({ highlightReturns: event.target.checked })
                    }
                  >
                    标出退回回路
                  </Checkbox>
                ) : null}
                {architecture && !full ? (
                  <Button
                    ref={architectureButton}
                    size="small"
                    icon={<ApartmentOutlined aria-hidden="true" />}
                    onClick={toggleArchitecture}
                  >
                    查看完整架构图
                  </Button>
                ) : null}
                {full && readMode === 'map' ? (
                  <Select
                    aria-label="定位分区"
                    placeholder="定位分区"
                    value={null}
                    virtual={false}
                    options={sectionOptions}
                    onChange={jumpToSection}
                  />
                ) : null}
              </div>
            </div>
          </header>
          {graph ? (
            <>
              <div hidden={readMode !== 'map'}>
                {full ? (
                  <DevSystemArchitecture
                    selectedId={selectedId}
                    reading={reading}
                    onSelect={selectNode}
                    inspectorProps={inspector}
                    visible={readMode === 'map'}
                    getCanvasPresentation={getCanvasPresentation}
                    onHiddenFullscreen={focusTrace}
                  />
                ) : (
                  <RelationshipCard
                    title="关系总图"
                    graph={graph}
                    legend={
                      <RelationshipLegend
                        graph={graph}
                        reading={reading}
                        highlightReturns={highlightReturns}
                      />
                    }
                  >
                    <SplitLayout
                      className="erp-dev-relations__map"
                      resizable
                      resizeRight
                      label="调整节点关系说明宽度"
                      controls={inspectorId}
                      storageKey="plush_dev_relations_inspector_width"
                      initial={(width) => Math.min(308, width * 0.23)}
                      min={215}
                      max={480}
                      minOther={510}
                      stackAt={813}
                    >
                      <DiagramViewer
                        renderer={DevRelationshipCanvas}
                        connectionLegend={!graph.directed ? {
                          scope: exampleKey,
                          nodes: graph.nodes.map((node) => ({ key: node.id, label: node.label })),
                          edges: graph.edges.map((edge) => ({ ...edge, key: projectGraphEdgeKey(edge), kind: 'association' })),
                        } : undefined}
                        key={exampleKey}
                        exampleKey={exampleKey}
                        graph={graph}
                        selectedId={selectedId}
                        onSelect={selectNode}
                        highlightReturns={highlightReturns}
                        visible={readMode === 'map'}
                        presentation={getCanvasPresentation(exampleKey)}
                        onHiddenFullscreen={focusTrace}
                      />
                      <RelationshipInspector {...inspector} id={inspectorId} />
                    </SplitLayout>
                  </RelationshipCard>
                )}
              </div>
              {readMode === 'trace' ? (
                <RelationshipTrace
                  graph={whole}
                  sections={full ? DEV_SYSTEM_ARCHITECTURE_SECTIONS : undefined}
                  selectedId={selectedId}
                  onSelect={selectNode}
                  inspector={
                    <RelationshipInspector
                      {...inspector}
                      presentation="trace"
                    />
                  }
                />
              ) : null}
              <RelationshipNotes
                graph={graph}
                model={model}
                references={references}
                full={full}
              />
            </>
          ) : (
            <div className="erp-dev-relations__empty">
              <Empty description="请选择项目示例" />
            </div>
          )}
        </div>
      </SplitLayout>
    </section>
  )
}
