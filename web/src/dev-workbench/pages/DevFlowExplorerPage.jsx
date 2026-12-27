import React, { lazy, Suspense, useMemo, useRef } from 'react'
import { Button, Typography } from 'antd'
import { useLocation, useSearchParams } from 'react-router-dom'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import { DevReadingReturn } from '../components/DevReadingNavigation.jsx'
import { WorkbenchNotice, WorkbenchSection } from '../components/WorkbenchPattern.jsx'
import BusinessScenarioMap from '../components/flow-state/BusinessScenarioMap.jsx'
import { composition, scenes } from '../config/devModelIndex.mjs'
import { resolveBusinessScene } from '../config/devBusinessScenes.mjs'
import BusinessChainDesigner from '../components/flow-state/BusinessChainDesigner.jsx'
import BusinessMapViewSwitch from '../components/flow-state/BusinessMapViewSwitch.jsx'
import DevFlowNodeDirectory from './DevFlowNodeDirectory.jsx'
import { modelLibrary as library } from '../config/devModelLibrary.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../config/devFlowStateCatalog.mjs'
import { DEV_FLOW_EXPLORER_ROUTE, DEV_PAGE_TITLE_BY_ROUTE } from '../config/devRoutes.mjs'
import { resolveDevFlowExplorerEntry } from './devFlowExplorerNavigation.mjs'
import { firstReceiptAction } from '../config/devModelWorkspace.mjs'
import './flowExplorerWorkspace.css'
import './modeling/modelWorkspace.css'

const FlowTools = lazy(() => import('./modeling/FlowTools.jsx'))

export default function DevFlowExplorerPage() {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const { state } = location
  const currentLocation = useRef(location)
  currentLocation.current = location
  const {
    entry,
    error: entryError,
    nodeDirectory: directoryEntry,
    scene,
    workspace,
    scope,
    selection: workspaceSelection,
  } = useMemo(() => resolveDevFlowExplorerEntry(params, DEV_FLOW_STATE_CATALOG, library), [params])
  const home = !params.size && !state?.flowGraph && !state?.flowScene
  const nodeDirectory = home || directoryEntry
  const directoryParams = home ? new URLSearchParams({ library: 'all' }) : params
  const directoryNode = nodeDirectory ? library.byId.get(directoryParams.get('node') || (home ? firstReceiptAction : null)) : null
  const showScene = !entryError && (scene || (!params.size && state?.flowScene && !state?.flowGraph))
  const selection = showScene ? resolveBusinessScene(scenes, params) : null
  const error = entryError || (showScene && !selection ? '这个场景或步骤已变化，请重新选择。' : '')
  const invalidDirectory = error && params.get('library') === 'all'
  const options = { state }
  const clearEntry = () =>
    setParams(invalidDirectory ? { library: 'all' } : {}, {
      replace: true,
      state: {
        ...state,
        flowGraph: !error && !showScene,
        flowScene: Boolean(error && !invalidDirectory),
        flowRestoreFrame: error ? undefined : state?.flowRestoreFrame,
      },
    })
  const consumeEntry = () => {
    if (currentLocation.current === location && location.pathname === DEV_FLOW_EXPLORER_ROUTE) {
      clearEntry()
    }
  }
  const changeDirectory = (patch) => {
    const next = new URLSearchParams(
      window.location.pathname === location.pathname ? window.location.search : params
    )
    // 已分享的节点库链接仍可定位原节点，后续操作只生成清单地址。
    next.delete('list')
    if (home && !next.size) next.set('library', 'all')
    if (next.get('library') !== 'all') return
    for (const [key, value] of Object.entries(patch)) {
      if (!value || (key === 'page' && value === 1 && !patch.node)) next.delete(key)
      else next.set(key, value)
    }
    setParams(next, { state, preventScrollReset: true })
  }
  const title = DEV_PAGE_TITLE_BY_ROUTE[DEV_FLOW_EXPLORER_ROUTE]
  return (
    <div className="erp-dev-workspace-page erp-dev-flow-explorer-page">
      <DevPageNav />
      <main>
        {error ? (
          <WorkbenchSection>
            <DevPageHeader
              title={<Typography.Title level={1}>{title}</Typography.Title>}
              navigation={<DevReadingReturn />}
            />
            <WorkbenchNotice
              tone="error"
              title={error}
              action={
                <Button onClick={clearEntry}>{invalidDirectory ? '返回建模目录' : '选择业务场景'}</Button>
              }
            />
          </WorkbenchSection>
        ) : workspace ? (
          <WorkbenchSection flat className="erp-model-page">
            <DevPageHeader
              title={<Typography.Title level={1}>{title}</Typography.Title>}
              navigation={
                <BusinessMapViewSwitch
                  value={workspace}
                  chain={scope}
                />
              }
            />
            <Suspense fallback={<span role="status">正在读取建模资料…</span>}>
              <FlowTools
                key={`${workspace}:${scope}`}
                workspace={workspace}
                chain={scope}
                selected={workspaceSelection}
                catalog={DEV_FLOW_STATE_CATALOG}
                library={library}
                scenes={scenes}
                composition={composition}
              />
            </Suspense>
          </WorkbenchSection>
        ) : selection ? (
          <BusinessScenarioMap
            title={title}
            chainOptionGroups={library.chainOptionGroups}
            composition={composition}
            selection={selection}
            onSelect={(query, { replace = false } = {}) =>
              setParams(query, { ...options, replace, preventScrollReset: true })
            }
          />
        ) : (
          <BusinessChainDesigner
            composition={composition}
            catalog={DEV_FLOW_STATE_CATALOG}
            library={library}
            entry={entry}
            onEntryApplied={consumeEntry}
            returnToSource={<DevReadingReturn />}
            renderReadingViewSwitch={(chainKey) => (
              <BusinessMapViewSwitch
                value={nodeDirectory ? 'nodes' : 'flow'}
                chain={nodeDirectory ? directoryNode?.chainKey || params.get('chain') : chainKey}
              />
            )}
            nodeDirectory={
              nodeDirectory ? (
                <DevFlowNodeDirectory
                  composition={composition}
                  catalog={DEV_FLOW_STATE_CATALOG}
                  library={library}
                  params={directoryParams}
                  onChange={changeDirectory}
                  scenes={scenes}
                />
              ) : null
            }
          />
        )}
      </main>
    </div>
  )
}
