import React, { useState } from 'react'
import { Alert, Space } from 'antd'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import { costMarginGroups } from '../../utils/productionCost.mjs'
import { formatTrialAmount } from '../../utils/monthlyCostTrial.mjs'
import { ToolbarButton } from '../business-list/BusinessListLayout.jsx'
import BusinessModal from '../business-list/BusinessModal.jsx'
import CostGrid from './CostGrid.jsx'

export default function MonthlyCostMargins({ month, saved, ready, refresh }) {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState('order')
  const groups = open && ready ? costMarginGroups(saved, mode === 'product') : []
  return (
    <>
      <ToolbarButton onClick={() => { setOpen(true); refresh?.() }}>毛利汇总</ToolbarButton>
      {open && (
        <BusinessModal open title={`${month} · 已保存工单毛利汇总`} width={1080} footer={null} onCancel={() => setOpen(false)}>
          <Space direction="vertical" size={12}>
            <SlidingTabList
              aria-label="毛利汇总方式"
              value={mode}
              onChange={setMode}
              options={[{ value: 'order', label: '按销售订单' }, { value: 'product', label: '按产品规格' }]}
            />
            <span>仅汇总所选月份已保存工单的最新版本，按累计实发计算，金额为人民币元。未保存的工单不在范围内。</span>
            {!ready || !groups.length ? (
              <Alert type="info" message={ready ? '本月没有已保存的工单产品行' : '尚未取得完整核对记录，请确认读取结果和仓库权限。'} />
            ) : (
              <CostGrid
                headings={[mode === 'order' ? '销售订单' : '产品与规格', '涉及工单', '实发货款', '实发成本', '毛利', '核对情况', '工单超支说明']}
                rows={groups.map((g) => [
                  g.label, [...g.orders].join('、'), formatTrialAmount(g.revenue), formatTrialAmount(g.cost),
                  formatTrialAmount(g.margin), [...g.reasons].join('、') || '已核对', [...g.variance].join('、') || '—',
                ])}
              />
            )}
          </Space>
        </BusinessModal>
      )}
    </>
  )
}
