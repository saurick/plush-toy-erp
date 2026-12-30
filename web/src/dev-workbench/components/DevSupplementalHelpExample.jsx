import React, { useLayoutEffect, useRef, useState } from 'react'
import { Alert, Button, Form, Input } from 'antd'
import Modal from '@/common/components/modal/AppModal'
import SupplementalHelp from '@/common/components/help/SupplementalHelp'
import ERPAppearanceHelp from '@/common/components/theme/ERPAppearanceHelp'
import {
  BusinessHelpLabel,
  BusinessLineageEmptyState,
  BusinessSourceDocument,
  useBusinessLineage,
} from '@/erp/components/help/BusinessContextHelp'
import ProductionRouteHelp from '@/erp/components/production-orders/ProductionRouteHelp.jsx'
import BusinessTextArea from '@/erp/components/business-list/BusinessTextArea.jsx'
import DevSimulationControls from './DevSimulationControls.jsx'

const sampleOrder = { label: '采购单', number: 'PO-DEMO-026' }

function SourceDocumentExample() {
  const [open, setOpen] = useState(false)
  return (
    <section>
      <h3>来源单据</h3>
      <div className="erp-supplemental-help-example__examples">
        <span data-sample-part="source-link">
          电脑端有权查看
          <BusinessSourceDocument
            {...sampleOrder}
            to="#source-order-example"
            onClick={(event) => {
            event.preventDefault()
            setOpen(true)
          }}
          />
        </span>
        <span data-sample-part="source-text">
          无查看权限
          <BusinessSourceDocument {...sampleOrder} />
        </span>
      </div>
      <Modal
        title={`示例采购单 · ${sampleOrder.number}`}
        open={open}
        onCancel={() => setOpen(false)}
        footer={<Button onClick={() => setOpen(false)}>返回样例</Button>}
      >
        <p id="source-order-example">采购明细 · 米白色短毛绒 6 米</p>
      </Modal>
    </section>
  )
}

export default function DevSupplementalHelpExample({ usageExample, simulating }) {
  const source = useBusinessLineage({ pageKey: 'accessories-purchase', viewKey: 'followup' })
  const [filtered, setFiltered] = useState(false)
  const [draft, setDraft] = useState('保留这段演示草稿')
  const [open, setOpen] = useState(false)
  const [densityOpen, setDensityOpen] = useState(false)
  const fieldHelp = useRef(null)
  const routeHelp = useRef(null)
  const formulaHelp = useRef(null)
  useLayoutEffect(() => {
    if (usageExample === 'help-body' || usageExample === 'help-toggle') fieldHelp.current?.querySelector('button')?.click()
    if (usageExample === 'help-density') setDensityOpen(true)
    if (usageExample === 'help-flow') routeHelp.current?.querySelector('button')?.click()
    if (usageExample === 'help-formula') formulaHelp.current?.querySelector('button')?.click()
  }, [usageExample])
  const emptyState = <BusinessLineageEmptyState pageKey="payables" filtered={filtered} onClear={() => setFiltered(false)} />
  if (simulating) {
    return (
      <div className="erp-supplemental-help-example">
        <DevSimulationControls
          options={['暂无记录', '筛选无结果']}
          value={filtered ? '筛选无结果' : '暂无记录'}
          onChange={(next) => setFiltered(next === '筛选无结果')}
        />
        <section data-sample-part="lineage-empty">
          <h3>应付单据</h3>
          {emptyState}
        </section>
      </div>
    )
  }
  const remarkLabel = (
    <span data-sample-part="field-help" ref={fieldHelp}>
      <BusinessHelpLabel
        label="备注"
        renderContent={(close) => (
          <div>
            <p data-sample-part="field-help-text">备注补充本次操作的背景，说明的展开和收起不会改变输入。</p>
            <Button size="small" data-sample-part="field-help-close" onClick={() => close()}>收起说明</Button>
          </div>
        )}
      />
    </span>
  )
  return (
    <div className="erp-supplemental-help-example">
      <Form layout="vertical" className="erp-business-action-form erp-supplemental-help-example__fields">
        <Form.Item label="参考编号"><Input aria-label="演示参考编号" placeholder="例如 PO-01" /></Form.Item>
        <Form.Item label={remarkLabel}>
          <BusinessTextArea aria-label="演示备注" value={draft} onChange={(event) => setDraft(event.target.value)} />
        </Form.Item>
      </Form>
      <div className="erp-supplemental-help-example__examples">
        <span data-sample-part="route-help" ref={routeHelp}><BusinessHelpLabel label="生产路线" renderContent={() => <ProductionRouteHelp />} /></span>
        <span data-sample-part="formula-help" ref={formulaHelp}><BusinessHelpLabel label="未预留数量" pageKey="inventory" itemKey="available-quantity" /></span>
        <span data-sample-part="density-help">表格密度 <ERPAppearanceHelp kind="density" open={densityOpen} onOpenChange={setDensityOpen} /></span>
        <span>说明内可操作 <SupplementalHelp label="演示内容" title="演示内容" renderContent={(close) => <div><p>说明可保留相关链接与关闭按钮。</p><Button onClick={() => close()}>收起说明</Button></div>} /></span>
        <Button onClick={() => setOpen(true)}>在弹窗中查看</Button>
      </div>
      <section data-sample-part="lineage-bar">
        <h3>操作卡数据来源</h3>
        {source.button}
        {source.panel}
      </section>
      <section data-sample-part="lineage-empty">
        <h3>无主新增页空状态溯源引导</h3>
        {emptyState}
        {!filtered && <Button size="small" onClick={() => setFiltered(true)}>模拟筛选无结果</Button>}
      </section>
      <SourceDocumentExample />
      <Alert type="warning" data-sample-part="help-warning" showIcon message="缺少参考编号，请填好后再提交。" />
      <Modal
        title="弹窗内的补充说明"
        open={open}
        onCancel={() => setOpen(false)}
        footer={<Button onClick={() => setOpen(false)}>关闭弹窗</Button>}
      >
        <p>备注 <SupplementalHelp label="弹窗备注" content="这是一段可悬停、聚焦和点按查看的说明。Esc 先收起说明，保留当前弹窗与草稿。" /></p>
        <BusinessTextArea aria-label="弹窗演示备注" value={draft} onChange={(event) => setDraft(event.target.value)} />
      </Modal>
    </div>
  )
}
