import { useNavigate } from 'react-router-dom'
import { DEV_WORKSPACE_TOOLS } from '../config/devWorkspaceTools.mjs'
import DevTaskNav from './DevTaskNav.jsx'

const execution = DEV_WORKSPACE_TOOLS.find(({ key }) => key === 'execution')
const archive = execution.views.find(({ sourceKey }) => sourceKey === 'archive')
const preparation = execution.subviews.find(({ sourceKey }) => sourceKey === 'data-records')

export default function DevEvidenceNavigation({ idPrefix, sections, value, onChange }) {
  const navigate = useNavigate()
  return (
    <DevTaskNav
      compact
      wrap
      idPrefix={idPrefix}
      ariaLabel="执行记录分类"
      items={[...sections, { value: preparation.sourceKey, label: preparation.label }]}
      value={value}
      onChange={(next) => {
        if (next === value) return
        if (next === preparation.sourceKey) {
          navigate(preparation.route + preparation.search)
        } else if (value === preparation.sourceKey) {
          // 两类记录的批次、筛选和详情独立，跨类切换只带目标页签。
          const search = new URLSearchParams(archive.search)
          search.set('section', next)
          navigate({ pathname: archive.route, search: search.toString() })
        } else {
          onChange(next)
        }
      }}
    />
  )
}
