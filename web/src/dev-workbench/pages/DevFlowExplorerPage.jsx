import React, { lazy, Suspense, useMemo, useRef } from 'react'
import { Typography } from 'antd'
import { Navigate, useLocation, useSearchParams } from 'react-router-dom'
import { ToolbarButton as Button } from '@/common/components/ToolbarButton.jsx'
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
    nodeDirectory,
    scene,
    workspace: resolved,
    atlasChain,
    scope,
    selection: workspaceSelection,
  } = useMemo(() => resolveDevFlowExplorerEntry(params, DEV_FLOW_STATE_CATALOG, library), [params])
  // 拓扑定位完成后会清除查询串，保留历史记录里的画布身份。
  const workspace = !params.size && (state?.flowGraph || state?.flowScene) ? null : resolved
  const directoryNode = nodeDirectory ? library.byId.get(params.get('node')) : null
  const showScene = !entryError && (scene || (!params.size && state?.flowScene && !state?.flowGraph))
  const selection = showScene ? resolveBusinessScene(scenes, params) : null
  const error = entryError || (showScene && !selection ? '这个场景或步骤已变化，请重新选择。' : '')
  const invalidDirectory = error && params.get('library') === 'all'
  const clearEntry = () =>
    setParams(invalidDirectory ? { library: 'all' } : {}, {
      replace: true,
      state: {
        ...state,
        flowGraph: !error && !showScene,
        startTopology: undefined,
        flowScene: Boolean(error && !invalidDirectory && resolved !== 'atlas'),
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
    if (next.get('library') !== 'all') return
    for (const [key, value] of Object.entries(patch)) {
      if (!value || (key === 'page' && value === 1 && !patch.node)) next.delete(key)
      else next.set(key, value)
    }
    setParams(next, { state, preventScrollReset: true })
  }
  if (!error && workspace === 'atlas' && params.get('workspace') === 'guide') {
    return <Navigate replace to="?workspace=atlas" state={state} />
  }
  if (nodeDirectory && params.has('workspace')) {
    return <Navigate replace to="?library=all" state={state} />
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
                <Button onClick={clearEntry}>{invalidDirectory ? '返回建模目录' : resolved === 'atlas' ? '返回履约总图' : '选择业务场景'}</Button>
              }
            />
          </WorkbenchSection>
        ) : workspace ? (
          <WorkbenchSection flat className="erp-model-page">
            <DevPageHeader
              compactCanvas={workspace === 'atlas'}
              title={<Typography.Title level={1}>{title}</Typography.Title>}
              navigation={
                <BusinessMapViewSwitch
                  value={workspace}
                  chain={atlasChain || scope}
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
            onSelect={(query, { replace = false, failedRecheck } = {}) =>
              setParams(query, { state: { ...state, failedRecheck }, replace, preventScrollReset: true })
            }
          />
        ) : (
          <BusinessChainDesigner
            composition={composition}
            catalog={DEV_FLOW_STATE_CATALOG}
            library={library}
            entry={entry}
            startTopology={state?.startTopology}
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
                  params={params}
                  onChange={changeDirectory}
                />
              ) : null
            }
          />
        )}
      </main>
    </div>
  )
}
