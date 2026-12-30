import React, { useState } from 'react'
import { Button, Slider } from 'antd'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import { layoutSpacing as spacingSpec, tableCellBlock } from '@/common/theme/erpLayoutSpacing.mjs'
import BusinessCellStack from '@/erp/components/business-list/BusinessCellStack.jsx'
import DevUIDesignMechanisms from './DevUIDesignMechanisms.jsx'
import DevUIDesignCallouts from './DevUIDesignCallouts.jsx'
import DevUIPageLayoutGuide from './DevUIPageLayoutGuide.jsx'
import DevUIFeedbackGuide from './DevUIFeedbackGuide.jsx'
import DevWorkCenterDesign from './DevWorkCenterDesign.jsx'

const SAMPLE_ROWS = [
  ['样例订单 A', '待处理', '1,280'],
  ['样例订单 B', '已完成', '96'],
  ['样例订单 C', '待处理', '3,600'],
]

function SampleTable() {
  return (
    <table className="erp-design-sample-table" data-table-lines="fixed" aria-label="虚构订单布局样例">
      <thead>
        <tr>
          <th>订单</th>
          <th>状态</th>
          <th>数量</th>
        </tr>
      </thead>
      <tbody>
        {SAMPLE_ROWS.map(([name, status, quantity]) => (
          <tr key={name}>
            <td>{name}</td>
            <td>
              <span className="erp-design-sample-status">{status}</span>
            </td>
            <td>{quantity}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function GuideSection({ id, title, description, children }) {
  return (
    <section
      id={id}
      className="erp-design-guide-section"
      aria-labelledby={`${id}-title`}
    >
      <div className="erp-design-guide-heading">
        <div>
          <h2 id={`${id}-title`}>{title}</h2>
          <p>{description}</p>
        </div>
      </div>
      {children}
    </section>
  )
}

function LayoutGuide({ active, rationale }) {
  return (
    <GuideSection
      id="design-layout"
      title="采购订单整页位置图"
      description={rationale ? '整页操作跟随页面，单条操作贴近记录。固定位置能减少换单时点错对象的风险。' : '点选采购订单列表中的区域，查看对应样例和正式规范。'}
    >
      <DevUIPageLayoutGuide active={active} />
    </GuideSection>
  )
}

const TYPE_POINTS = [
  { key: 'hierarchy', title: '文字先分主次', description: '页面标题定位当前工作，分区标题组织相邻字段。正文保持可读，辅助说明靠近被解释的内容，按字重和位置区分。' },
  { key: 'alignment', title: '同类信息沿一条线比较', description: '名称和状态文字靠左；同单位的数量、金额按位靠右。留足列宽，保持单位及币种与数值同行。' },
  { key: 'related', title: '同一对象的相关信息成组', description: '上行先认出对象，下行补足电话、地址或编号。缺项不留空行，长名称自然换行；精确规则可查复合单元格说明。' },
]

function TypographyGuide({ rationale }) {
  return (
    <GuideSection
      id="design-type"
      title="文字与对齐：让眼睛有一条稳定的路径"
      description={rationale ? '把同一对象的补充信息排在下方，可以给相邻的数量和金额留出对齐空间。' : '用字号、字重和位置区分主次，先读对象，再比较状态与数值。'}
    >
      <DevUIDesignCallouts points={TYPE_POINTS}>
        {(point) => (
          <figure className="erp-design-type-figure">
            {point('hierarchy', (
              <>
                <div className="erp-design-type-line">
                  <strong>订单列表</strong>
                  <span>页面标题 · 识别当前工作</span>
                </div>
                <div className="erp-design-type-line">
                  <b>交付明细</b>
                  <span>分区标题 · 组织相邻字段</span>
                </div>
                <div className="erp-design-type-line">
                  <span>样例订单 A</span>
                  <span>表格正文 · 沿用正文字号</span>
                </div>
                <div className="erp-design-type-line">
                  <small>按当前筛选条件统计</small>
                  <span>辅助说明 · 就近解释口径</span>
                </div>
              </>
            ))}
            {point('alignment', <div className="erp-design-sample-table-scroll"><SampleTable /></div>)}
            {point('related', (
              <>
                <h3 className="erp-design-cell-samples-title">联系人：同一格内区分主次</h3>
                <table className="erp-design-cell-samples" data-table-lines="fixed" aria-label="虚构联系人上下布局样例">
                  <thead>
                    <tr><th scope="col">场景</th><th scope="col">联系人</th></tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope="row">信息齐全</th>
                      <td><BusinessCellStack primary="张小林" secondary="13800000000" /></td>
                    </tr>
                    <tr>
                      <th scope="row">缺少电话</th>
                      <td><BusinessCellStack primary="王小雨" /></td>
                    </tr>
                    <tr>
                      <th scope="row">长内容</th>
                      <td><BusinessCellStack primary="欧阳晴川（华南仓储服务中心夜班收货联系人）" secondary="13800000000" /></td>
                    </tr>
                  </tbody>
                </table>
              </>
            ))}
            <figcaption>联系人与订单均为虚构示例。</figcaption>
          </figure>
        )}
      </DevUIDesignCallouts>
    </GuideSection>
  )
}

function SpacingSample({ spacing, label }) {
  return (
    <figure className="erp-design-spacing-sample">
      <figcaption>
        <strong>{label}</strong>
        <span>左右 {spacing} px</span>
      </figcaption>
      <div
        className="erp-design-spacing-page"
        style={{ '--design-demo-spacing': `${spacing}px` }}
      >
        <div className="erp-design-spacing-surface">
          <div className="erp-design-spacing-line">
            <strong>订单列表</strong>
            <span>区块间隔 {spacingSpec.gap} px ↓</span>
          </div>
        </div>
        <div className="erp-design-spacing-surface">
          <div className="erp-design-spacing-line">
            <span className="erp-design-demo-search">搜索单号或客户</span>
            <span>左右各 {spacingSpec.panelInline} px</span>
          </div>
        </div>
        <div className="erp-design-spacing-surface">
          <SampleTable />
          <div className="erp-design-spacing-pager">共 3 条 · 第 1 页</div>
        </div>
      </div>
    </figure>
  )
}

function SpacingGuide({ rationale }) {
  const [spacing, setSpacing] = useState(24)
  const baseline = spacingSpec.page
  return (
    <GuideSection
      id="design-spacing"
      title={rationale ? `为什么采用 ${baseline} px 的紧凑页面边距？` : '页面左右边距与可用宽度'}
      description="保持相同内容，只改变页面左右边距。拖动滑块，观察空隙与可用宽度的变化。"
    >
      <div className="erp-design-spacing-controls">
        <span>对比边距（px）</span>
        <Slider
          id="design-spacing-slider"
          ariaLabelForHandle="对比页面边距"
          min={4}
          max={32}
          step={2}
          value={spacing}
          onChange={setSpacing}
          marks={{ 4: '4', [baseline]: String(baseline), 24: '24', 32: '32' }}
        />
        <Button onClick={() => setSpacing(baseline)}>对齐当前基准</Button>
      </div>
      <div className="erp-design-comparison">
        <SpacingSample spacing={baseline} label="当前基准" />
        <SpacingSample spacing={spacing} label="调整后" />
      </div>
      <div className="erp-design-spacing-feedback" aria-live="polite">
        <strong>
          {spacing < baseline
            ? '更贴近边缘'
            : spacing === baseline
              ? '与当前基准一致'
              : '更宽的外围留白'}
        </strong>
        <span>
          {spacing < baseline
            ? '内容空间增加，但容器之间更难分组，文字与边界容易显得拥挤。'
            : spacing === baseline
              ? '保留可辨认的间隙，同时把大部分宽度留给记录与字段。'
              : `相比当前基准，两侧合计少了 ${(spacing - baseline) * 2} px 内容宽度；在多列列表中，额外留白可能更早触发换行或横向滚动。`}
        </span>
      </div>
      <div className="erp-design-principle-grid">
        <div>
          <h3>页面与区块</h3>
          <p>桌面外围 {baseline} px，区块间隔 {spacingSpec.gap} px。普通面板和整页操作区上下 {spacingSpec.panelBlock} px、左右 {spacingSpec.panelInline} px。相邻区块由父容器统一分隔。</p>
          <p>同组按钮间距默认 8 px，紧凑工具栏留 6–8 px。整组可以靠右，余量留在组外。</p>
        </div>
        <div>
          <h3>表格贴边，内容缩进</h3>
          <p>标题、操作和表格各自独立。标题和查询栏左右各留 {spacingSpec.panelInline} px。表格从表头开始，外框留白 0 px。分页上下 {spacingSpec.pagerBlock} px、左右 {spacingSpec.pagerInline} px。</p>
        </div>
        <div>
          <h3>单元格与密度</h3>
          <p>标准行高 {spacingSpec.standardRow} px、上下留 {tableCellBlock('standard')} px，紧凑行高 {spacingSpec.compactRow} px、上下留 {tableCellBlock('compact')} px。长内容可撑高，控件保持 {spacingSpec.control} px。窄屏转为分行阅读时，由整行留白。</p>
        </div>
      </div>
    </GuideSection>
  )
}

const SURFACE_POINTS = [
  { key: 'page', title: '页面底色', description: '中性底色托住各区块，区块之间靠留白分隔。普通页面用平面，阴影主要用于覆盖内容的浮层。' },
  { key: 'surface', title: '内容面', description: '细边界和独立底色把一组相关操作与数据放在一起。切换去掉分层，比较分组是否还容易辨认。' },
  { key: 'selected', title: '选中视图', description: '强调色和字重指明正在看的视图；主题改变后选中、焦点和禁用仍能区分。状态始终保留文字。' },
]

function SurfaceGuide({ rationale }) {
  const [layered, setLayered] = useState(true)
  return (
    <GuideSection
      id="design-surfaces"
      title={rationale ? '为什么以平面为主，还需要层次？' : '页面底色、内容面与选中态'}
      description="边界来自位置、明度和选中态；持续工作页面用少量强调，把注意力留给内容。"
    >
      <div className="erp-design-guide-controls">
        <Segmented
          aria-label="比较视觉层次"
          value={layered ? 'layered' : 'flat'}
          onChange={(value) => setLayered(value === 'layered')}
          options={[
            { value: 'layered', label: '当前分层' },
            { value: 'flat', label: '去掉分层作对照' },
          ]}
        />
      </div>
      <DevUIDesignCallouts points={SURFACE_POINTS}>
        {(point) => (
          <figure className={`erp-design-surface-figure${layered ? '' : ' is-flat'}`}>
            <div className="erp-design-surface-page">
              {point('page', <span className="erp-design-surface-label">页面底色 · 区块之间的留白</span>)}
              <div className="erp-design-surface-content">
                {point('surface', <span className="erp-design-surface-label">内容面 · 把一组操作放在一起</span>)}
                {point('selected', (
                  <div className="erp-design-surface-track">
                    <span className="erp-design-surface-selected">选中视图</span>
                    <span>其他视图</span>
                  </div>
                ))}
              </div>
              <div className="erp-design-surface-content">
                <div className="erp-design-sample-table-scroll"><SampleTable /></div>
              </div>
            </div>
            <figcaption>
              {layered
                ? '比较页面底色、内容面和当前选中项。'
                : '去掉色差与边界后，比较还能不能迅速认出分组和选中项。'}
            </figcaption>
          </figure>
        )}
      </DevUIDesignCallouts>
    </GuideSection>
  )
}

export default function DevUIDesignIllustrations({ topic, chapters, view, active, initialPoint }) {
  if (topic.workCenter) return <DevWorkCenterDesign topic={topic} active={active} initialPoint={initialPoint} rationale={view === 'rationale'} />
  if (['forms', 'dialogs', 'feedback', 'submission', 'closing'].includes(topic.key)) {
    return <DevUIFeedbackGuide topic={topic} chapters={chapters} view={view} active={active} />
  }
  if (topic.key === 'layout') return <LayoutGuide active={active} rationale={view === 'rationale'} />
  if (topic.key === 'type') return <TypographyGuide rationale={view === 'rationale'} />
  if (topic.key === 'spacing') return <SpacingGuide rationale={view === 'rationale'} />
  if (topic.key === 'surfaces') return <SurfaceGuide rationale={view === 'rationale'} />
  return <DevUIDesignMechanisms topic={topic} chapters={chapters} />
}
