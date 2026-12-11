import React from 'react'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented.jsx'
import { RpcMethod } from '@/common/consts/rpcMethods.generated.mjs'

const qmsSteps = [
  ['外部执行', '按收货行、实收数量及检验标准检验'],
  ['按需转换', '映射编号、批次、单位及检验结果'],
  ['ERP 品质确认', '核验来源、授权、数量及依据，形成正式检验结果'],
  ['后续入库', '独立核验入库条件，逐行库存流水证明过账'],
]

const qmsRows = [
  { line: 'A', purchaseLine: 'PO-DEMO-A', quantity: 3 },
  { line: 'B', purchaseLine: 'PO-DEMO-B', quantity: 2 },
]

const qmsResultOptions = [
  { value: 'pending', label: 'B 行待检' },
  { value: 'passed', label: 'B 行已合格' },
]

function QmsScenario({ qmsResult, onQmsChange }) {
  const passed = qmsResult === 'passed'
  const [first] = qmsRows
  const total = qmsRows.reduce((sum, { quantity }) => sum + quantity, 0)
  return (
    <>
      <p>质量管理系统（QMS）的未来接入示例。以下检验状态与入库条件均为模拟。</p>
      <ol className="erp-dev-visualization__qms-steps" aria-label="QMS 接入步骤">
        {qmsSteps.map(([label, summary]) => <li key={label}><strong>{label}</strong><span>{summary}</span></li>)}
      </ol>
      <div className="erp-dev-visualization__qms-input">
        <span>模拟收货单 <code>RC-DEMO-01</code></span>
        <SlidingSegmented size="small" hierarchy="secondary" aria-label="模拟 B 行检验条件" options={qmsResultOptions} value={qmsResult} onChange={onQmsChange} />
      </div>
      <table className="erp-dev-visualization__qms-table" data-table-lines="fixed" aria-label="模拟收货行及检验结果">
        <thead><tr><th scope="col">收货行 / 原采购行</th><th scope="col">实收</th><th scope="col">检验依据 / ERP 确认结果</th></tr></thead>
        <tbody>
          {qmsRows.map(({ line, purchaseLine, quantity }) => (
            <tr key={line}>
              <th scope="row">{line} / {purchaseLine}</th><td>{quantity} 件</td>
              <td>批次 {line} · 模拟标准 S1<br />{line === first.line || passed ? '假设已核验合格' : '待检，尚无合格结果'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="erp-dev-visualization__qms-outcomes" aria-live="polite">
        <div><strong>仓库逐行确认</strong><span>{passed ? `A、B 两行共 ${total} 件可进入授权入库办理，仍须逐行核验。` : `仅 A 行（${first.quantity} 件）可进入授权入库办理，B 行仍待检。`}</span></div>
        <div>
          <strong>登记整单命令 <code>inventory.post_inbound</code></strong>
          <span>{passed ? '两行均满足此处假设的条件，经授权、事务过账并保存持久回执后才可交接。' : '整单受阻。B 行待检，须继续核对后再办理。'}</span>
        </div>
      </div>
      <p className="erp-dev-visualization__figure-note">假设本单无已入库或拒收处置行，其他办理条件已满足。入库后逐行核对库存流水，整单交接还须核对持久回执。</p>
    </>
  )
}

export function ArchitectureIntegrationScenario({ path, pathDefinition, source, headingRef, qmsResult, onQmsChange }) {
  const adapted = path === 'adapter'
  return (
    <section className="erp-dev-visualization__figure-detail" aria-label="接入场景说明">
      <header>
        <h3 tabIndex={-1} ref={headingRef}>{adapted ? 'QMS 采购来料检验' : pathDefinition.title}</h3>
        <span className="erp-doc-diagram__exchange-status" data-future={pathDefinition.state === 'example' || undefined}>{pathDefinition.status}</span>
        {source}
      </header>
      {adapted ? <QmsScenario qmsResult={qmsResult} onQmsChange={onQmsChange} /> : (
        <>
          <p>供应商通过 <code>partner.{RpcMethod.partner.GET_PURCHASE_ORDER}</code> 查询自身已批准的采购单。按当前身份、绑定单位及订单状态读取授权字段。</p>
          <p className="erp-dev-visualization__figure-note">该入口只读。实际第三方接入按对应系统的身份、授权与联调结果单独核实。</p>
        </>
      )}
    </section>
  )
}
