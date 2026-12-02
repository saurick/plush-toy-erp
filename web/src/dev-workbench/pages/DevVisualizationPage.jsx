import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeftOutlined } from '@ant-design/icons'
import SlidingTabList from '@/common/components/navigation/SlidingTabList'
import SearchInput from '@/common/components/SearchInput'
import source from '../../../../docs/engineering/可视化表达规范.md?raw'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import DevWorkspaceDocumentNav from '../components/DevWorkspaceDocumentNav.jsx'
import DevTaskNav from '../components/DevTaskNav.jsx'
import { DevReadingLink } from '../components/DevReadingNavigation.jsx'
import { WorkbenchNotice, WorkbenchSection } from '../components/WorkbenchPattern.jsx'
import DevVisualizationCatalog, { visualizationCatalogPrompt } from '../components/DevVisualizationCatalog.jsx'
import { VisualizationExample, VISUALIZATION_EXAMPLES } from '../components/DevVisualizationExamples.jsx'
import { readVisualizationChoices, readVisualizationEntries, resolveVisualizationChoice, resolveVisualizationExample } from '../config/devVisualization.mjs'
import { DEV_PAGE_TITLE_BY_ROUTE, DEV_VISUALIZATION_ROUTE } from '../config/devRoutes.mjs'
import { buildDevDocsLocation } from './devDocsNavigation.mjs'
import '../styles/dev-visualization.css'

const choices = readVisualizationChoices(source)
const entries = readVisualizationEntries(source)
const destinations = new Set(entries.flatMap(({ links }) => links.map(({ to }) => to)))
const isVisualizationDestination = (to) => destinations.has(to)
const DIRECTORY_VIEWS = [{ value: 'formal', label: '正式工作台图形' }, { value: 'examples', label: '教学图例' }]
const catalogReady = choices.length === Object.keys(VISUALIZATION_EXAMPLES).length &&
  choices.every(({ value }) => Object.hasOwn(VISUALIZATION_EXAMPLES, value) && VISUALIZATION_EXAMPLES[value].length > 0)
const catalog = choices.map((choice) => ({
  ...choice,
  prompt: visualizationCatalogPrompt(choice.value),
  examples: VISUALIZATION_EXAMPLES[choice.value],
}))

function readEntryPosition(key) {
  const current = window.history.state
  return (current?.key ?? 'default') === key ? current?.visualizationReading : undefined
}

function WorkbenchVisualizationDirectory({ query, onQueryChange }) {
  const keyword = query.trim().toLocaleLowerCase()
  const results = entries.filter(({ label, links }) => !keyword || [label, ...links.map(({ name }) => name)]
    .some((name) => name.toLocaleLowerCase().includes(keyword)))
  return (
    <WorkbenchSection
      flat
      title="正式工作台图形"
      tools={<SearchInput allowClear placeholder="搜索正式图形" aria-label="搜索正式图形" value={query} onFilter={onQueryChange} />}
    >
      <div className="erp-dev-tool-table-wrap">
        <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label="正式工作台图形目录">
          <thead><tr><th scope="col">表达</th><th scope="col">实际页面</th><th scope="col">依据与范围</th></tr></thead>
          <tbody>
            {results.map(({ label, links, note }) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td>
                  {links.map(({ name, to }) => (
                    <div key={to}>
                      <DevReadingLink
                        to={to}
                        fromLabel="图形目录"
                        directoryDestination={isVisualizationDestination}
                        captureSourceContext={() => ({ visualizationQuery: query })}
                      >{name}
                      </DevReadingLink>
                    </div>
                  ))}
                </td>
                <td>{note}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {results.length ? null : <p role="status">没有匹配的正式图形。</p>}
      </div>
    </WorkbenchSection>
  )
}

function useVisualizationReading({ key, state }, category, urlQuery, rootRef) {
  const source = state?.visualizationCatalog
  const [queryEdit, setQueryEdit] = useState(null)
  const lastCategory = useRef(undefined)
  const live = useRef(null)
  const query = queryEdit?.key === key ? queryEdit.value : readEntryPosition(key)?.query ?? source?.query ?? urlQuery

  const persist = useCallback(() => {
    const current = window.history.state
    if ((current?.key ?? 'default') === key) {
      // Update this entry without replacing the router's user state, key, or index.
      window.history.replaceState({ ...current, visualizationReading: live.current }, '')
    }
  }, [key])

  useLayoutEffect(() => {
    const root = rootRef.current
    const scroller = document.scrollingElement
    const saved = readEntryPosition(key) ?? (!category ? source : undefined)
    live.current = { ...saved, query: saved?.query ?? source?.query ?? urlQuery }
    const previousCategory = lastCategory.current
    lastCategory.current = category

    const previousFocus = document.activeElement
    const keepTab = category && category === previousCategory && previousFocus?.getAttribute('role') === 'tab'
    if (saved || previousCategory !== undefined) {
      const findMarker = (marker) => [...root.querySelectorAll('[data-visualization-focus]')]
        .find((element) => element.dataset.visualizationFocus === marker && element.getClientRects().length)
      const savedElement = document.getElementById(saved?.focusId)
      const savedFocus = root.contains(savedElement) && savedElement.getClientRects().length ? savedElement : findMarker(saved?.focus)
      const focusTarget = savedFocus ?? findMarker(category ? 'back' : 'search')
      if (!keepTab || saved) {
        focusTarget?.focus({ preventScroll: true })
        scroller.scrollTo({ top: saved?.top ?? 0, behavior: 'instant' })
      }
    }

    const capture = (target) => ({
      focus: target.dataset.visualizationFocus,
      focusId: target.id || undefined,
      top: scroller.scrollTop,
    })
    let pending
    const saveScroll = () => {
      live.current.top = scroller.scrollTop
      clearTimeout(pending)
      pending = setTimeout(persist, 160)
    }
    const saveFocus = ({ target }) => {
      Object.assign(live.current, capture(target))
      persist()
    }
    const saveOnExit = () => {
      live.current.top = scroller.scrollTop
      persist()
    }
    window.addEventListener('scroll', saveScroll, { passive: true })
    window.addEventListener('pagehide', saveOnExit)
    root.addEventListener('focusin', saveFocus)
    if (root.contains(document.activeElement)) Object.assign(live.current, capture(document.activeElement))
    saveOnExit()
    return () => {
      clearTimeout(pending)
      window.removeEventListener('scroll', saveScroll)
      window.removeEventListener('pagehide', saveOnExit)
      root.removeEventListener('focusin', saveFocus)
    }
  }, [key, category, source, urlQuery, rootRef, persist])

  const changeQuery = (value) => {
    live.current.query = value
    persist()
    setQueryEdit({ key, value })
  }
  const rememberReadingPosition = ({ currentTarget }) => {
    Object.assign(live.current, {
      top: document.scrollingElement.scrollTop,
      focus: currentTarget.dataset.visualizationFocus,
      focusId: currentTarget.id || undefined,
      query,
    })
    persist()
    return { ...live.current }
  }
  return { query, changeQuery, rememberReadingPosition, source }
}

export default function DevVisualizationPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const params = new URLSearchParams(location.search)
  const current = params.has('type') || params.has('example')
    ? resolveVisualizationChoice(catalog, params.get('type'))
    : undefined
  const category = current?.value ?? null
  const examples = current?.examples ?? []
  const active = resolveVisualizationExample(examples, params.get('example'))
  const [visited, setVisited] = useState(() => new Set())
  const [lastExample, setLastExample] = useState({})
  const rootRef = useRef(null)
  const restored = location.state?.flowRestoreFrame?.sourceContext?.visualizationQuery
  const { query, changeQuery, rememberReadingPosition, source: directoryPosition } = useVisualizationReading(location, category, restored ?? params.get('q') ?? '', rootRef)
  const directoryView = active || params.get('catalog') === 'examples' ? 'examples' : 'formal'
  const updateFormalSearch = (value) => {
    changeQuery(value)
    const next = new URLSearchParams(params)
    if (value) next.set('q', value)
    else next.delete('q')
    if (next.toString() !== params.toString()) {
      navigate({ search: next.toString() }, { replace: true, state: location.state, preventScrollReset: true })
    }
  }
  const selectDirectoryView = (value) => {
    if (value === directoryView) return
    const next = new URLSearchParams(params)
    for (const key of ['type', 'example', 'table', 'catalog', 'q']) next.delete(key)
    if (value === 'examples') next.set('catalog', 'examples')
    if (query) next.set('q', query)
    navigate({ search: next.toString() }, { state: location.state })
  }

  const activeValue = active?.value
  useEffect(() => {
    if (!activeValue) return
    setVisited((previous) => previous.has(activeValue) ? previous : new Set(previous).add(activeValue))
    setLastExample((previous) => previous[category] === activeValue ? previous : { ...previous, [category]: activeValue })
  }, [activeValue, category])

  const exampleLink = (nextCategory, nextExample) => {
    const next = new URLSearchParams(location.search)
    next.set('type', nextCategory)
    next.set('example', nextExample)
    if (nextExample !== 'entities') next.delete('table')
    if (query) next.set('q', query)
    else next.delete('q')
    return { search: `?${next}`, hash: location.hash }
  }
  const choose = (nextCategory, nextExample, event) => {
    if (category === nextCategory && activeValue === nextExample) return
    const leaving = event ? rememberReadingPosition(event) : undefined
    const visualizationCatalog = category ? directoryPosition : leaving
    navigate(exampleLink(nextCategory, nextExample), { state: { visualizationCatalog }, preventScrollReset: true })
  }
  const open = (event, nextCategory, nextExample) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    choose(nextCategory, nextExample, event)
  }
  const directory = new URLSearchParams(location.search)
  directory.delete('type')
  directory.delete('example')
  directory.delete('table')
  directory.set('catalog', 'examples')
  if (query) directory.set('q', query)
  else directory.delete('q')

  return (
    <div className="erp-dev-workspace-page erp-dev-tool-page erp-dev-visualization" ref={rootRef}>
      <DevPageNav />
      <DevPageHeader
        title={<h1>{DEV_PAGE_TITLE_BY_ROUTE[DEV_VISUALIZATION_ROUTE]}</h1>}
        navigation={<DevWorkspaceDocumentNav value="directory" />}
        tools={
          <>
            <Link
              to={buildDevDocsLocation({ path: 'docs/engineering/可视化表达规范.md', headingId: 'visualization-choices' })}
              data-visualization-focus="rules"
              onClick={rememberReadingPosition}
            >
              规则源文档
            </Link>
            <Link
              to={buildDevDocsLocation({ path: 'docs/engineering/可视化表达规范.md', headingId: 'workbench-visualization-entries' })}
              data-visualization-focus="workbench-entries"
              onClick={rememberReadingPosition}
            >
              正式工作台入口
            </Link>
          </>
        }
      />
      <main>
        <DevTaskNav compact idPrefix="dev-visualization-directory" ariaLabel="图形目录内容" items={DIRECTORY_VIEWS} value={directoryView} onChange={selectDirectoryView} />
        <div role="tabpanel" id={`dev-visualization-directory-panel-${directoryView}`} aria-labelledby={`dev-visualization-directory-tab-${directoryView}`}>
          {directoryView === 'formal' ? <WorkbenchVisualizationDirectory query={query} onQueryChange={updateFormalSearch} /> :
        !catalogReady ? (
          <WorkbenchNotice tone="error" title="图例目录暂不可用" description="选用规则与图例登记需要核对。" />
        ) : (
          <>
            {!active ? (
              <DevVisualizationCatalog
                catalog={catalog}
                query={query}
                onQueryChange={changeQuery}
                exampleLink={exampleLink}
                onOpen={open}
                lastExample={lastExample}
              />
            ) : null}
            <div hidden={!active}>
              <WorkbenchSection
                aria-label="当前图例"
                className="erp-dev-visualization__detail"
              >
                {active ? (
                  <>
                    <Link
                      className="erp-dev-visualization__back"
                      to={{ search: directory.toString(), hash: location.hash }}
                      state={{ visualizationCatalog: directoryPosition }}
                      preventScrollReset
                      onClick={rememberReadingPosition}
                      data-visualization-focus="back"
                    >
                      <ArrowLeftOutlined aria-hidden="true" />
                      返回图例目录
                    </Link>
                    <p className="erp-dev-visualization__detail-context">{current.label} / {active.label}</p>
                    <h2 className="erp-dev-visualization__detail-title">{active.title}</h2>
                    <div hidden={examples.length < 2}>
                      <SlidingTabList aria-label="同类图例" className="erp-navigation-tabs erp-navigation-tabs--options">
                        {examples.map(({ value, label }) => (
                          <button
                            key={value}
                            type="button"
                            id={`visualization-tab-${value}`}
                            role="tab"
                            aria-selected={value === activeValue}
                            aria-controls={`visualization-example-${value}`}
                            data-visualization-focus={`tab-${value}`}
                            onClick={(event) => choose(category, value, event)}
                          >
                            {label}
                          </button>
                        ))}
                      </SlidingTabList>
                    </div>
                    <p className="erp-dev-visualization__rule">
                      <strong>何时选用</strong>
                      <span>{current.rule}</span>
                    </p>
                    <p className="erp-dev-visualization__detail-context">
                      {active.value === 'entities' ? '关系取自 Ent 生成的数据库说明。' : '图例使用示例数据。'}
                    </p>
                  </>
                ) : null}
                <div className="erp-dev-visualization__examples">
                  {catalog.flatMap((group) => group.examples
                    .filter(({ value }) => visited.has(value) || group.value === category)
                    .map((example) => (
                      <VisualizationExample
                        key={example.value}
                        example={example}
                        active={example.value === activeValue}
                        mounted={visited.has(example.value) || example.value === activeValue}
                        tabbed={group.value === category && examples.length > 1}
                        onNavigate={choose}
                        rememberReadingPosition={rememberReadingPosition}
                      />
                    ))
                  )}
                </div>
              </WorkbenchSection>
            </div>
          </>
        )}
        </div>
      </main>
    </div>
  )
}
