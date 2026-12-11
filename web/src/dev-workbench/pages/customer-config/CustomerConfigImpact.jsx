import { useState } from 'react'
import { Button } from 'antd'
import { Link } from 'react-router-dom'
import { buildBusinessFlowMermaid } from '@/common/components/diagram/mermaidGraph.mjs'
import { DevDocumentReferenceLink } from '../../components/DevReadingNavigation.jsx'
import DevVisualizationMermaid from '../../components/DevVisualizationMermaid.jsx'
import { WorkbenchSection } from '../../components/WorkbenchPattern.jsx'
import { DEV_TESTING_ROUTE } from '../../config/devRoutes.mjs'
import { RELEASE_TASK, REVIEW_FLOW, REVIEW_TASK } from './navigation.mjs'

const IMPACT_NODES = [
  { key: 'candidate', label: '客户配置候选', diagramFillRole: 'source' },
  { key: 'role', label: '岗位与责任池', diagramFillRole: 'process' },
  { key: 'workflow', label: '新建流程实例', diagramFillRole: 'process' },
  { key: 'in-flight', label: '冻结在途实例', diagramFillRole: 'process' },
  { key: 'presentation', label: '页面与打印', diagramFillRole: 'process' },
  { key: 'coverage', label: '业务回归', diagramFillRole: 'result' },
  { key: 'target', label: '交付与目标读回', diagramFillRole: 'result' },
]

const impactGraph = buildBusinessFlowMermaid({
  direction: 'LR',
  nodes: IMPACT_NODES,
  groups: [
    { label: '配置变化', nodeKeys: ['candidate'] },
    { label: '直接影响', nodeKeys: ['role', 'workflow', 'in-flight', 'presentation'] },
    { label: '验证与交接', nodeKeys: ['coverage', 'target'] },
  ],
  edges: [
    { from: 'candidate', to: 'role', label: '角色范围' },
    { from: 'role', to: 'workflow', label: '生效后按新配置发起' },
    { from: 'candidate', to: 'presentation', label: '展示声明' },
    { from: 'workflow', to: 'coverage', label: '验证新实例' },
    { from: 'in-flight', to: 'coverage', label: '核对冻结版本' },
    { from: 'presentation', to: 'coverage', label: '待回归' },
    { from: 'coverage', to: 'target', label: '交接依据' },
  ],
}, { nodeLabelWidth: 16 })

export default function CustomerConfigImpact({ route, applyState }) {
  const [selected, setSelected] = useState(impactGraph.ids.get('candidate'))
  const item = impactGraph.nodes.find(({ id }) => id === selected)
  const { customerPackageSummary: summary, packageConsoleSummary } = route.overview
  const blocked = packageConsoleSummary.validationChecks.filter(({ status }) => status === 'blocked').length
  const localRevision = applyState.status === 'success' && applyState.result?.effectiveSession?.configRevision
  const details = {
    candidate: `当前工作区检查 ${packageConsoleSummary.validationChecks.length} 项，阻塞 ${blocked} 项。正式预检沿用发布交接中的证据。`,
    role: `编译范围内登记 ${summary.roleAssignments.length} 个责任池。办理权限以目标的角色、责任池和任务授权为准。`,
    workflow: `候选声明 ${summary.runtimeProcessSelections.length} 个流程选择。配置生效后，新实例按生效配置使用登记变体。`,
    'in-flight': '已创建实例继续使用启动时冻结的流程版本和任务上下文。到达终态后，按原实例记录追溯审计。',
    presentation: `客户包登记 ${summary.fieldVisibilityReview.filter(({ overridden }) => overridden).length} 个列表字段设置、${summary.printTemplateDefaults.length} 个打印模板默认方。核对界面与导出仍需对应回归。`,
    coverage: '按候选变更的模块、流程与岗位查业务覆盖，并核对同一候选的回执。',
    target: localRevision ? `本地读回版本 ${localRevision}。发布目标读回需要对应环境与版本的证据。` : '当前页面还未读到本次候选在目标环境的有效版本。到发布交接核对绑定与读回。',
  }
  const actions = {
    role: <Button onClick={() => route.selectField(route.selectedField || 'workPoolRoleOverrides.order_review', REVIEW_FLOW)}>查配置关系与岗位矩阵</Button>,
    workflow: <Button onClick={() => route.selectSection(REVIEW_FLOW)}>查已登记流程</Button>,
    'in-flight': (
      <DevDocumentReferenceLink path="docs/architecture/配置与权限策略.md" headingId="流程与责任--process-responsibility" fromLabel="校验与影响">
        查冻结流程与责任
      </DevDocumentReferenceLink>
    ),
    presentation: <Button onClick={() => route.navigate(REVIEW_TASK)}>查配置字段</Button>,
    coverage: <Link to={`${DEV_TESTING_ROUTE}?view=coverage&coverage=business`}>查看业务覆盖</Link>,
    target: <Button onClick={() => route.navigate(RELEASE_TASK)}>查看发布交接</Button>,
  }

  return (
    <WorkbenchSection title="候选配置影响图">
      <DevVisualizationMermaid
        chart={impactGraph.chart}
        label="客户配置影响链路"
        interactiveNodes={impactGraph.nodes}
        interactiveEdges={impactGraph.edges}
        selectedNodeId={selected}
        onNodeSelect={setSelected}
      />
      <p role="status"><strong>{item.label}</strong> {details[item.key]}</p>
      {actions[item.key]}
    </WorkbenchSection>
  )
}
