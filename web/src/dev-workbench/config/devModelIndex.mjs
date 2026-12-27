import { DEV_FLOW_STATE_CATALOG } from './devFlowStateCatalog.mjs'
import { modelLibrary } from './devModelLibrary.mjs'
import { buildBusinessComposition } from './devBusinessComposition.mjs'
import { buildBusinessScenes } from './devBusinessScenes.mjs'

export const scenes = buildBusinessScenes(DEV_FLOW_STATE_CATALOG, modelLibrary)
export const composition = buildBusinessComposition(DEV_FLOW_STATE_CATALOG, modelLibrary, scenes)
