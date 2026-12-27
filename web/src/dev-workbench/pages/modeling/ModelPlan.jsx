import { useOutletContext } from 'react-router-dom'
import {
  isModelAction,
  MAX_MODEL_ACTIONS,
  registeredModelReference,
} from '../../config/devBusinessModeling.mjs'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'

export function useModelPlan(chain, library, scenes) {
  const { plans, setPlans } = useOutletContext()
  const ref = registeredModelReference(
    library.chainDefinitions.get(chain),
    library,
    scenes.find((s) => s.key === chain)
  )
  const initial = { path: ref?.path || [], undo: [], pos: 0 }
  const current = plans[chain] || initial
  const update = (patch) =>
    setPlans((prev) => ({ ...prev, [chain]: { ...(prev[chain] || initial), ...patch } }))
  const edit = (path, pos) => {
    if (path.length > MAX_MODEL_ACTIONS) return
    update({
      path,
      pos,
      view: 'edit',
      undo: [...current.undo, { path: current.path, pos: current.pos }].slice(-40),
    })
  }
  const undo = () => {
    if (current.undo.length) update({ ...current.undo.at(-1), undo: current.undo.slice(0, -1) })
  }
  return { ref, current, update, edit, undo }
}
export function PlanAction({ node, library, scenes }) {
  if (!isModelAction(node) || node.representedBy) return null
  return <AddAction node={node} library={library} scenes={scenes} />
}
function AddAction({ node, library, scenes }) {
  const { current, edit } = useModelPlan(node.chainKey, library, scenes)
  const index = current.path.indexOf(node.id)
  if (index >= 0) return <span role="status">已在编排中 · 第 {index + 1} 步</span>
  if (current.path.length >= MAX_MODEL_ACTIONS) return <span role="status">当前编排已满</span>
  return (
    <ToolbarButton size="small" onClick={() => edit([...current.path, node.id], current.path.length)}>
      加入编排
    </ToolbarButton>
  )
}
