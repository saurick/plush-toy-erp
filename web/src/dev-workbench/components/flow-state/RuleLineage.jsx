import { useState } from 'react'
import { ModelChart } from '../../pages/modeling/ModelChart.jsx'
import { FINANCE_RULES } from '../../config/devFinanceWorkbench.mjs'
import { WorkbenchSurface } from '../WorkbenchPattern.jsx'
import '../../pages/modeling/nodeArchive.css'

const boundary = {
  id: 'fact-posting-boundary',
  title: 'Workflow 协同与业务事实入账边界',
  notation: 'lineage',
  nodes: [
    {
      key: 'source',
      label: '来源单据',
      sub: '业务约定与上下文',
      tone: 'slate',
      note: '订单记录交付约定。订单批准不能证明已经出货，也不能据此生成应收。',
    },
    {
      key: 'workflow',
      label: 'Workflow 协同任务',
      sub: '任务完成 ≠ 事实入账',
      tone: 'orange',
      note: '任务只记录协同进度。收货任务完成后仍要查合格行和入库回执，出货放行也不能替代实际发货。',
    },
    {
      key: 'domain',
      label: 'L4 领域用例',
      sub: '唯一写入口 · 权限与事务',
      note: '由所属领域核验权限、来源、状态和幂等条件，在事务内写入。任务快照不能作为过账凭证。',
    },
    {
      key: 'ledger',
      label: '不可变业务事实账本',
      sub: '采购 / 库存 / 质检 / 生产 / 委外 / 出货 / 财务',
      tone: 'green',
      note: '按各领域的成立条件核对原始凭证。已过账事实保留原记录，纠正另记退货、调整或冲正。',
    },
  ],
  edges: [
    { key: 'context', from: 'source', to: 'domain', kind: 'supply', label: '读取约定与业务来源' },
    { key: 'task', from: 'workflow', to: 'domain', kind: 'supply', label: '提供协同上下文，不能自动入账' },
    { key: 'post', from: 'domain', to: 'ledger', kind: 'main', label: '校验并成功提交后形成事实' },
  ],
  layouts: {
    LR: {
      width: 870,
      height: 180,
      boxes: [[10, 10, 204, 64], [10, 106, 204, 64], [274, 56, 200, 68], [534, 56, 326, 68]],
      paths: ['M214 42H244V76H274', 'M214 138H244V104H274', 'M474 90H534'],
    },
    TB: {
      width: 420,
      height: 300,
      boxes: [[8, 8, 194, 64], [218, 8, 194, 64], [82, 118, 256, 64], [30, 228, 360, 64]],
      paths: ['M105 72V118', 'M315 72V118', 'M210 182V228'],
    },
  },
}

export function PostingBoundary() {
  const [active, select] = useState('workflow')
  return (
    <WorkbenchSurface>
      <ModelChart kind="fact-boundary" graph={boundary} active={active} select={select} />
      <p role="status">{boundary.nodes.find((node) => node.key === active).note}</p>
    </WorkbenchSurface>
  )
}

// 金额和核销都可追溯到原账款。对账、开票不是收付款的前置审批。
const topics = Object.fromEntries(FINANCE_RULES.map(({ key, label }) => [key, label]))
const finance = {
  id: 'finance-source-lineage',
  title: '业务发生与账款核销的来源关系',
  notation: 'lineage',
  nodes: [
    { key: 'sources', label: '业务发生', sub: topics.sources },
    { key: 'balances', label: '应收 / 应付事实', sub: '按实际来源确认', tone: 'green' },
    { key: 'statement', label: '对账与发票', sub: topics.statement },
    { key: 'permissions', label: '收付款核销', sub: topics.permissions, tone: 'green' },
    { key: 'adjustments', label: topics.adjustments, sub: '退货、数量调整', tone: 'orange' },
    { key: 'terms', label: topics.terms, sub: '冻结账期' },
    { key: 'corrections', label: '红冲与退款', sub: topics.corrections, tone: 'orange' },
  ],
  edges: [
    { key: 'origin', from: 'sources', to: 'balances', kind: 'supply', label: '按出货、入库或验收凭证核对金额' },
    { key: 'period', from: 'balances', to: 'statement', kind: 'supply', label: '按往来方与币种核对' },
    { key: 'allocate', from: 'balances', to: 'permissions', kind: 'supply', label: '按可核销余额分配，不以发票代替收付款' },
    { key: 'adjust', from: 'balances', to: 'adjustments', kind: 'correction', label: '已过账应付的差额另行确认' },
    { key: 'due', from: 'balances', to: 'terms', kind: 'supply', label: '按冻结的结算约定推算到期日' },
    { key: 'reverse', from: 'permissions', to: 'corrections', kind: 'correction', label: '撤销核销或关联原款退回未抵扣余额' },
    { key: 'credit', from: 'balances', to: 'corrections', kind: 'correction', label: '未核销的已过账账款可直接红冲' },
  ],
  layouts: {
    LR: {
      width: 830,
      height: 244,
      boxes: [
        [10, 64, 150, 64], [204, 64, 176, 64], [428, 10, 164, 64], [632, 64, 188, 64],
        [204, 170, 176, 64], [428, 170, 164, 64], [632, 170, 188, 64],
      ],
      paths: ['M160 96H204', 'M380 78H400V42H428', 'M380 96H632', 'M292 128V170', 'M350 128V148H510V170', 'M726 128V170', 'M380 114H612V202H632'],
    },
    TB: {
      width: 410,
      height: 472,
      boxes: [
        [104, 8, 202, 64], [104, 108, 202, 64], [8, 304, 182, 64], [220, 304, 182, 64],
        [8, 206, 166, 64], [236, 206, 166, 64], [220, 400, 182, 64],
      ],
      paths: ['M205 72V108', 'M185 172V286H99V304', 'M225 172V286H311V304', 'M150 172V206', 'M260 172V206', 'M311 368V400', 'M205 172V432H220'],
    },
  },
}

export function FinanceLineage({ onSelectRule }) {
  const select = (key) => onSelectRule(key === 'balances' ? 'sources' : key)
  return <ModelChart kind="finance-lineage" graph={finance} select={select} />
}
