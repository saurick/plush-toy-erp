import { useLocation, useNavigate } from 'react-router-dom'
import { DEV_WORKSPACE_TOOLS } from '../config/devWorkspaceTools.mjs'
import DevTaskNav from './DevTaskNav.jsx'

const execution = DEV_WORKSPACE_TOOLS.find(({ key }) => key === 'execution')
const archive = execution.views.find(({ sourceKey }) => sourceKey === 'archive')
const records = execution.subviews.filter(({ primaryLabel }) => primaryLabel === archive.label)

export default function DevEvidenceNavigation({ idPrefix, sections, value, onChange }) {
  const navigate = useNavigate()
  const location = useLocation()
  return (
    <DevTaskNav
      compact
      wrap
      idPrefix={idPrefix}
      ariaLabel="执行记录分类"
      items={[{ value: 'batches', label: '查记录' }, ...sections, ...records.map(({ sourceKey, label }) => ({ value: sourceKey, label }))]}
      value={value}
      onChange={(next) => {
        if (next === value) return
        if (next === 'batches') {
          const previous = location.state?.recordsReturn
          const search = previous && new URLSearchParams(previous).get('view') === 'archive' ? previous : archive.search
          navigate({ pathname: archive.route, search }, { state: location.state })
          return
        }
        const destination = records.find(({ sourceKey }) => sourceKey === next)
        if (destination) {
          navigate(destination.route + destination.search, { state: location.state })
        } else if (records.some(({ sourceKey }) => sourceKey === value)) {
          // 各类记录的批次、筛选和详情独立，跨类切换只带目标页签。
          const search = new URLSearchParams(archive.search)
          search.set('section', next)
          navigate({ pathname: archive.route, search: search.toString() }, { state: location.state })
        } else {
          onChange(next)
        }
      }}
    />
  )
}
