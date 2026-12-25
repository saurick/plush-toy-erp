import React, { useLayoutEffect, useRef } from 'react'
import { Button } from 'antd'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import { INTEGRATION_GUIDE_DOCUMENT } from '../config/devIntegration.mjs'
import { buildDevDocsLocation } from '../pages/devDocsNavigation.mjs'
import { DevReadingLink } from './DevReadingNavigation.jsx'
import { WorkbenchFacts, WorkbenchSection, useWorkbenchPanelFocus } from './WorkbenchPattern.jsx'

const steps = [
  { key: 'contract', title: '定位生成合同', summary: '确认业务域、方法、请求与返回结构。', scope: '实际分发与生成接口目录', materials: '逐方法请求、响应、示例及正式方法说明', done: '标明实际调用方法和所属领域。', heading: '接口目录与字段提取' },
  { key: 'input', title: '声明输入和错误', summary: '核对必填、可空、精度、权限和业务错误。', scope: '字段路径、类型及业务约束', materials: '正式请求字段、返回字段和错误码登记', done: '已明确必填、可空、权限及错误恢复。', heading: 'rpc-协议与调用合同' },
  { key: 'submit', title: '提交与幂等', summary: '按协议提交，确认超时、重复和未知结果的处理方式。', scope: '请求标识关联回执，业务对象和意图用于核对重复操作', materials: '逐方法的提交、重试与读回约定', done: '结果未知时可定位原操作，并按该方法合同重试。', heading: '系统接入边界--integration-boundary' },
  { key: 'readback', title: '读回业务事实', summary: '根据回执定位所属单据或事实，核对实际结果。', scope: '回执中的对象标识和已授权的数据范围', materials: '原单据状态、过账事实或独立业务读回', done: '可查到实际状态和产出的业务事实。', heading: '接入方式选择--integration-selection' },
  { key: 'evidence', title: '绑定验证证据', summary: '按受测版本核对用例、运行回执和清理结果。', scope: '适用方法、场景和比较范围', materials: '用例、受测指纹、执行结果和清理回执', done: '结论能回查到对应版本的运行来源。', heading: '接口差异与执行证据--rpc-review' },
  { key: 'docs', title: '更新文档与入口', summary: '同步接口、流程、权限、页面说明及验证入口。', scope: '领域真源和对应消费者', materials: '生成合同、权限登记、流程说明和页面入口', done: '文档与代码一致，相关实际路径已核对。', heading: '修改步骤--maintenance' },
]

function guideDocument(headingId) {
  const { pathname, search, hash } = buildDevDocsLocation({ path: INTEGRATION_GUIDE_DOCUMENT, headingId })
  return `${pathname}${search}${hash}`
}

const guideHome = guideDocument('系统接入边界--integration-boundary')
const guideLinks = new Set([guideHome, ...steps.map(({ heading }) => guideDocument(heading))])
const isGuideDestination = (href) => guideLinks.has(href)

export default function DevIntegrationGuide({ stepKey, onStepChange, onReview }) {
  const step = steps.find(({ key }) => key === stepKey)
  const activeTrigger = useRef(null)
  const { remember, close, afterOpenChange } = useWorkbenchPanelFocus()
  useLayoutEffect(() => {
    if (step && activeTrigger.current) remember(activeTrigger.current)
  }, [remember, step])
  return (
    <WorkbenchSection
      className="erp-dev-integration__surface"
      title="从领域合同到页面接入"
      actions={<DevReadingLink buttonType="default" to={guideHome} fromLabel="接入指引" directoryDestination={isGuideDestination}>查看项目文档</DevReadingLink>}
    >
      <ol className="erp-dev-integration__guide-steps">
        {steps.map((item) => (
          <li key={item.key}>
            <div><strong>{item.title}</strong><p>{item.summary}</p></div>
            <Button
              ref={item === step ? activeTrigger : undefined}
              size="small"
              aria-label={`查看接线细节 · ${item.title}`}
              aria-haspopup="dialog"
              onClick={(event) => { remember(event.currentTarget); onStepChange(item.key) }}
            >
              查看接线细节
            </Button>
          </li>
        ))}
      </ol>
      <AppPanel
        title={step?.title || '接线细节'}
        closable={{ placement: 'end', 'aria-label': '关闭接线细节' }}
        width="min(490px, 100vw)"
        open={Boolean(step)}
        destroyOnHidden
        onClose={() => { close(); onStepChange('') }}
        afterOpenChange={afterOpenChange}
      >
        {step ? (
          <div className="erp-dev-integration__guide-detail">
            <WorkbenchFacts items={[
              { label: '核对对象', value: step.scope },
              { label: '证明材料', value: step.materials },
              { label: '完成标准', value: step.done },
            ]}
            />
            <DevReadingLink buttonType="default" to={guideDocument(step.heading)} fromLabel="接入指引" directoryDestination={isGuideDestination}>查看正式资料</DevReadingLink>
            <ToolbarButton type="primary" onClick={onReview}>进入接入验证</ToolbarButton>
          </div>
        ) : null}
      </AppPanel>
    </WorkbenchSection>
  )
}
