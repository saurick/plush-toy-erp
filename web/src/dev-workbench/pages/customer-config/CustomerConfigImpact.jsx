import { useState } from 'react'
import { Button } from 'antd'
import { Link } from 'react-router-dom'
import { buildBusinessFlowMermaid } from '@/common/components/diagram/mermaidGraph.mjs'
import DevVisualizationMermaid from '../../components/DevVisualizationMermaid.jsx'
import { WorkbenchSection } from '../../components/WorkbenchPattern.jsx'
import { DEV_TESTING_ROUTE } from '../../config/devRoutes.mjs'
import { PackageValidationChecks } from './ReviewEvidence.jsx'
import { RELEASE_TASK, REVIEW_FLOW, REVIEW_TASK } from './navigation.mjs'

const IMPACT_NODES = [
  { key: 'candidate', label: '客户配置候选' },
  { key: 'role', label: '岗位与责任池' },
  { key: 'workflow', label: '新建与在途流程' },
  { key: 'presentation', label: '页面与打印' },
  { key: 'coverage', label: '业务回归' },
  { key: 'target', label: '交付与目标读回' },
]

const impactGraph = buildBusinessFlowMermaid({
  direction: 'LR',
  nodes: IMPACT_NODES,
  edges: [
    { from: 'candidate', to: 'role', label: '角色范围' },
    { from: 'role', to: 'workflow', label: '办理责任' },
    { from: 'candidate', to: 'presentation', label: '展示声明' },
    { from: 'workflow', to: 'coverage', label: '待回归' },
    { from: 'presentation', to: 'coverage', label: '待回归' },
    { from: 'coverage', to: 'target', label: '交接依据' },
  ],
})

export default function CustomerConfigImpact({ route, applyState }) {
  const [selected, setSelected] = useState(impactGraph.ids.get('candidate'))
  const item = impactGraph.nodes.find(({ id }) => id === selected)
  const { customerPackageSummary: summary, packageConsoleSummary } = route.overview
  const blocked = packageConsoleSummary.validationChecks.filter(({ status }) => status === 'blocked').length
  const localRevision = applyState.status === 'success' && applyState.result?.effectiveSession?.configRevision
  const details = {
    candidate: `当前工作区检查 ${packageConsoleSummary.validationChecks.length} 项，阻塞 ${blocked} 项。正式预检沿用发布交接中的证据。`,
    role: `编译范围内登记 ${summary.roleAssignments.length} 个责任池。办理权限以目标的角色、责任池和任务授权为准。`,
    workflow: `候选声明 ${summary.runtimeProcessSelections.length} 个流程选择。配置生效后，新实例使用登记变体。在途实例按创建时冻结的流程和任务上下文核对。`,
    presentation: `客户包登记 ${summary.fieldVisibilityReview.filter(({ overridden }) => overridden).length} 个列表字段设置、${summary.printTemplateDefaults.length} 个打印模板默认方。核对界面与导出仍需对应回归。`,
    coverage: '按候选变更的模块、流程与岗位查业务覆盖，并核对同一候选的回执。',
    target: localRevision ? `本地读回版本 ${localRevision}。发布目标读回需要对应环境与版本的证据。` : '当前页面还未读到本次候选在目标环境的有效版本。到发布交接核对绑定与读回。',
  }
  const actions = {
    role: <Button onClick={() => route.selectField(route.selectedField || 'workPoolRoleOverrides.order_review', REVIEW_FLOW)}>查配置关系与岗位矩阵</Button>,
    workflow: <Button onClick={() => route.selectSection(REVIEW_FLOW)}>查已登记流程</Button>,
    presentation: <Button onClick={() => route.navigate(REVIEW_TASK)}>查配置字段</Button>,
    coverage: <Link to={`${DEV_TESTING_ROUTE}?view=coverage&coverage=business`}>查看业务覆盖</Link>,
    target: <Button onClick={() => route.navigate(RELEASE_TASK)}>查看发布交接</Button>,
  }

  return (
    <WorkbenchSection flat title="候选配置校验与影响">
      <details open={blocked > 0 || undefined}>
        <summary>配置校验明细 · 阻塞 {blocked} 项</summary>
        <PackageValidationChecks consoleSummary={packageConsoleSummary} />
      </details>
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
