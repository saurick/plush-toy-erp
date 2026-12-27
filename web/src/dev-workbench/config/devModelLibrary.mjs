import { DEV_FLOW_STATE_CATALOG } from './devFlowStateCatalog.mjs'
import { buildBusinessChainDesignLibrary } from './devBusinessChainDesign.mjs'

// 目录、场景和跨页页头共用同一个登记快照。
export const modelLibrary = buildBusinessChainDesignLibrary(DEV_FLOW_STATE_CATALOG)
