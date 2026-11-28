import {
  AimOutlined,
  ArrowDownOutlined,
  ArrowRightOutlined,
  CheckCircleOutlined,
  DatabaseOutlined,
  FileDoneOutlined,
} from '@ant-design/icons'
import { Button } from 'antd'
import DevTestingProcessMap from './DevTestingProcessMap.jsx'
import { WorkbenchSection } from './WorkbenchPattern.jsx'
import { describeTestingCoverage, TESTING_OVERVIEW_PRIMARY } from '../config/devTestingOverview.mjs'
import '../styles/dev-testing-overview.css'

const STEPS = [
  { label: '确认范围', detail: '按改动选检查', Icon: AimOutlined },
  { label: '准备数据', detail: '按需使用隔离环境', Icon: DatabaseOutlined },
  { label: '执行与复测', detail: '跑脚本、走页面', Icon: CheckCircleOutlined },
  { label: '收集证据', detail: '核对版本与结果', Icon: FileDoneOutlined },
]

export default function DevTestingOverview({ state, snapshotState, loading, onRead, onCoverageReload, initialContext }) {
  const coverage = describeTestingCoverage(state, snapshotState, loading)
  return (
    <div className="erp-dev-testing-overview">
      <section aria-label="常查资料">
        <div className="erp-dev-testing-overview__primary">
          {TESTING_OVERVIEW_PRIMARY.map(({ label, to }) => (
            <Button type="link" key={to} aria-haspopup="dialog" onClick={(event) => onRead(to, label, event.currentTarget)}>
              {label}<ArrowRightOutlined aria-hidden="true" />
            </Button>
          ))}
        </div>
      </section>
      <DevTestingProcessMap
        initialContext={initialContext?.projectMap}
        onRead={(to, label, element, projectMap) => onRead(to, label, element, { projectMap })}
        coverage={coverage}
        onCoverageReload={onCoverageReload}
      />
      <WorkbenchSection title="Codex 全程执行">
        <ol className="erp-dev-testing-overview__steps">
          {STEPS.map(({ label, detail, Icon }, index) => (
            <li key={label}>
              <Icon aria-hidden="true" />
              <div className="erp-dev-testing-overview__step-copy"><strong>{label}</strong><span>{detail}</span></div>
              {index < STEPS.length - 1 ? (
                <span className="erp-dev-testing-overview__arrow" aria-hidden="true"><ArrowRightOutlined /><ArrowDownOutlined /></span>
              ) : null}
            </li>
          ))}
        </ol>
      </WorkbenchSection>
    </div>
  )
}
