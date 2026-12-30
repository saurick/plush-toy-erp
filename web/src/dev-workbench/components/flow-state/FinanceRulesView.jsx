import React, { Fragment, useId, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRightOutlined, RightOutlined, StopOutlined } from '@ant-design/icons'
import { InputNumber } from 'antd'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import { DateInput } from '@/erp/components/business-list/BusinessDateInputs.jsx'
import { multiplyNumeric20Scale6Values } from '@/erp/utils/numeric20Scale6.mjs'
import {
  FINANCE_RULES,
  FINANCE_TOPIC_STEPS,
  PURCHASE_FINANCE_BALANCES,
  PURCHASE_FINANCE_CHANGES,
  PURCHASE_FINANCE_STAGES,
  illustrateChinaMonthEnd,
  purchaseFinanceScenario,
} from '../../config/devFinanceWorkbench.mjs'
import { ConnectionStroke } from '@/common/components/diagram/DiagramConnections.jsx'
import FormulaDiagram, { stepLegend } from './FormulaDiagram.jsx'
import FormulaRefBadge from '../FormulaRefBadge.jsx'
import { WorkbenchFacts, WorkbenchSection, WorkbenchToolbar } from '../WorkbenchPattern.jsx'
import FinanceRuleStatement, { FinanceRuleStatementPreview, statementFormulaContext } from './FinanceRuleStatement.jsx'
import { DEFAULT_FINANCE_STATEMENT_EXAMPLE } from './financeRuleStatementExample.mjs'
import { FinanceLineage } from './RuleLineage.jsx'
import './financeWorkbench.css'
import './financeRules.css'

const DEFAULT_DATE = '2026-10-01'
const DEFAULT_DAYS = 30
const RULE_OPTIONS = FINANCE_RULES.map(({ key, label }) => ({ value: key, label }))

const GUIDES = {
  sources: {
    title: '从业务来源到账款',
    question: '哪一步才形成账款？',
    evidence: '查看计价与来源依据',
    preview: [['实际出货', '应收'], ['有效入库', '采购应付'], ['委外验收', '加工费应付']],
  },
  adjustments: {
    title: '入库发生变化后怎么处理应付？',
    question: '退货后，应付怎么处理？',
    evidence: '查看差额依据',
    preview: [['草稿', '取消后重建'], ['已过账', '另确认差额'], ['只移库或修正批次', '差额为零']],
  },
  terms: {
    title: '这笔账哪天到期？',
    question: '改日期和账期，看看哪天到期。',
    evidence: '查看账期依据',
  },
  statement: {
    title: '期间对账与净余额',
    question: '期初是 −30，期末为什么是 −10？',
    evidence: '查看时间与余额口径',
  },
  corrections: {
    title: '发生了哪种情况？',
    question: '记错和真退钱，分别怎么处理？',
    evidence: '查看取消和回退边界',
    preview: [['抵扣错', '撤销核销'], ['已入账记错', '冲销'], ['真实退款', '新退款单']],
  },
  permissions: {
    title: '从登记到入账，谁来接手？',
    question: '谁能办，做完留下什么？',
    evidence: '查看权限与附件依据',
  },
}

const PURCHASE_SAMPLE = { quantity: 100, price: '2.50', changes: { return: -8, increase: 4, transfer: 0 } }
const purchaseAmount = (quantity) => `¥${multiplyNumeric20Scale6Values(quantity, PURCHASE_SAMPLE.price)}`
const purchasePricing = (quantity) => `${quantity} 件 × ¥${PURCHASE_SAMPLE.price} = ${purchaseAmount(quantity)}`

const sourceChoices = [
  { value: 'sales', label: '销售出货' },
  { value: 'purchase', label: '采购入库' },
  { value: 'outsourcing', label: '委外加工' },
]
const { shipment, purchase, outsourcing, permissions } = FINANCE_TOPIC_STEPS
const sourcePaths = {
  sales: {
    amount: ['账款来源', '已出货的出货单'],
    steps: [shipment[0], shipment[1], shipment[2], ['财务确认过账', '账款正式入账', shipment[3][2]]],
  },
  purchase: {
    amount: ['模拟计价', purchasePricing(PURCHASE_SAMPLE.quantity)],
    steps: [
      purchase[0], ['入库过账', '逐行办结且有实际入库', purchase[1][2]],
      ['生成应付草稿', '取有效入库行', '按订单冻结的结算条件、确认单价、有效入库数量和差额计价。'],
      ['财务确认过账', '形成正式应付', purchase[2][2]],
    ],
  },
  outsourcing: {
    amount: ['计价来源', '委外冻结金额与有效验收'],
    steps: [...outsourcing.slice(0, 3), ['财务确认过账', '形成正式应付', outsourcing[3][2]]],
  },
}

const CORRECTIONS = {
  allocation: {
    choice: ['抵扣分配错', '撤销核销'],
    steps: [
      ['找原核销记录', '核对分配来源', '确认哪一笔完整核销记录分配有误。'],
      ['撤销该笔核销', '保留反向记录', '撤销完整核销记录，原分配与撤销记录均可追溯。'],
      ['恢复可核销余额', '恢复款项与账款余额', '恢复款项的可用余额及账款的未核销金额。'],
    ],
    effects: ['本次实际收付 0', '恢复款项和账款可核销余额'],
  },
  reversal: {
    choice: ['已入账款项记错', '冲销原款'],
    steps: [
      ['定位原已过账款', '核对错误登记', '冲销原收付款时保留原款单及凭据。'],
      ['追加反向冲销记录', '原入账方向取反', '反向影响计入实际冲销期间，原入账继续留存。'],
      ['恢复相关余额', '保留原核销审计', '以反向分配恢复相关核销。更正登记后的新款项须重新审批。'],
    ],
    effects: ['冲销动作本身不转账', '追加反向记录，保留原入账'],
  },
  refund: {
    choice: ['真实资金退回', '新建退款单'],
    steps: [
      ['关联原款', '同一往来方和币种', '从原款核对退款方向与可退余额。'],
      ['新退款单审批', '重新审批', '退款须独立审批，实际过账时重新核对可退余额。'],
      ['确认退款过账', '资金反方向退回', '单独记录退款并关联原款，退款金额不进入核销分配。'],
    ],
    effects: ['有实际退款', '增加一笔已过账退款记录'],
  },
  cancel: {
    choice: ['未入账款单需终止', '按条件取消'],
    steps: [
      ['确认款单未入账', '查看当前状态', '未过账的款单还须检查流程依赖是否允许取消。'],
      ['按条件取消', '保留原因与责任人', '保留原款单和取消审计。'],
      ['结束该款单', '未形成已入账款项', '已经入账的登记错误须走收付款冲销。'],
    ],
    effects: ['本次实际收付 0', '保留取消记录'],
  },
}

function ChoiceGroup({ label, options, value, onChange, legend = false }) {
  const choices = <SlidingSegmented aria-label={label} value={value} options={options} onChange={onChange} />
  return legend ? <fieldset><legend>{label}</legend>{choices}</fieldset> : choices
}

function RulePath({ label, steps, initial = 1, lanes = false }) {
  const [selected, setSelected] = useState(initial)
  const [preview, setPreview] = useState(null)
  const current = preview ?? selected
  const active = steps[current]
  const connections = stepLegend(steps.map((step) => step.name), '条件与去向', steps.map((step) => step.connection))
  return (
    <>
      <FormulaDiagram
        title={label}
        notation="flowchart"
        connections={connections}
        legendItems={connections.edges.length || steps.length < 2 ? undefined : [{ label: '禁止符号 · 后续办理已阻断', sample: <StopOutlined aria-hidden="true" /> }]}
      >
        <div className="erp-dev-finance-rules__path" role="group" aria-label={label} data-lanes={lanes || undefined}>
          {steps.map(({ name, summary, role, tone, disabled, connection }, index) => (
            <Fragment key={name}>
              <button
                type="button"
                className="erp-dev-finance-rules__node"
                data-graph-node={String(index)}
                aria-label={name}
                aria-pressed={selected === index}
                data-inspecting={current === index || undefined}
                data-tone={tone}
                disabled={disabled}
                onClick={() => setSelected(index)}
                onMouseEnter={() => setPreview(index)}
                onMouseLeave={() => setPreview(null)}
                onFocus={() => setPreview(index)}
                onBlur={() => setPreview(null)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.stopPropagation()
                    setPreview(null)
                    setSelected(null)
                  }
                }}
              >
                {role ? <span>{role}</span> : null}
                <strong>{name}</strong>
                {summary ? <small>{summary}</small> : null}
              </button>
              {index < steps.length - 1 ? (
                <span className="erp-dev-finance-rules__connector" data-tone={connection?.tone}>
                  {connection?.tone === 'blocked' ? <StopOutlined aria-hidden="true" /> : (
                    <svg width="22" height="20" viewBox="0 0 22 20" className="erp-dev-finance-rules__path-arrow">
                      <ConnectionStroke edgeKey={String(index)} d="M2 10H20L14 4M20 10L14 16" fill="none" stroke="currentColor" strokeWidth="1.6" />
                    </svg>
                  )}
                  {connection?.label ? <small>{connection.label}</small> : null}
                </span>
              ) : null}
            </Fragment>
          ))}
        </div>
      </FormulaDiagram>
      <div className="erp-dev-finance-rules__readout" data-finance-rule-explanation role="status">
        {active ? <p><strong>{active.name}</strong> · {active.detail}</p> : <p>选择图中步骤，查看办理条件与结果。</p>}
      </div>
    </>
  )
}

function pathSteps(steps, emphasis) {
  return steps.map(([name, summary, detail], index) => ({ name, summary, detail, tone: emphasis?.[index] }))
}

function RuleResult({ label, value }) {
  return <div className="erp-dev-finance-rules__result"><span>{label}</span><strong>{value}</strong></div>
}

function SourcesGuide({ source, onChange }) {
  const path = sourcePaths[source]
  return (
    <>
      <div className="erp-dev-finance-rules__controls">
        <ChoiceGroup label="业务来源" options={sourceChoices} value={source} onChange={onChange} />
      </div>
      <div className="erp-dev-finance-rules__canvas">
        <RulePath key={source} label="账款来源路径" steps={pathSteps(path.steps, ['condition', 'fact', undefined, 'fact'])} />
        <RuleResult label={path.amount[0]} value={path.amount[1]} />
      </div>
    </>
  )
}

const purchaseChangeChoices = PURCHASE_FINANCE_CHANGES.map(({ value, label }) => ({
  value,
  label: <span className="erp-dev-finance-rules__purchase-change-label">{label}</span>,
}))

export function PurchaseChoices({ selection, onChange }) {
  const { stage, change, balance } = selection
  return (
    <>
      <ChoiceGroup legend label="应付阶段" options={PURCHASE_FINANCE_STAGES} value={stage} onChange={(value) => onChange({ stage: value })} />
      <ChoiceGroup legend label="来源变化" options={purchaseChangeChoices} value={change} onChange={(value) => onChange({ change: value })} />
      {stage === 'posted' && change === 'return' && (
        <ChoiceGroup legend label="未核销余额" options={PURCHASE_FINANCE_BALANCES} value={balance} onChange={(value) => onChange({ balance: value })} />
      )}
    </>
  )
}

function PurchaseResult({ stage, change }) {
  const difference = PURCHASE_SAMPLE.changes[change]
  const sign = difference < 0 ? '−' : '+'
  const adjustment = difference === 0
    ? `有效计价数量无变化 → ${purchaseAmount(0)}`
    : `${sign}${Math.abs(difference)} 件 × ¥${PURCHASE_SAMPLE.price} = ${sign}${purchaseAmount(Math.abs(difference))}`
  return (
    <RuleResult
      label={stage === 'posted' ? '模拟差额' : '模拟应付金额'}
      value={stage === 'posted' ? adjustment : purchasePricing(PURCHASE_SAMPLE.quantity + difference)}
    />
  )
}

function PurchaseGuide({ selection, onChange }) {
  const { stage, change, balance } = selection
  const checkingBalance = stage === 'posted' && change === 'return'
  const balanceSufficient = checkingBalance ? balance === 'enough' : undefined
  const scenario = purchaseFinanceScenario(stage, change, { balanceSufficient })
  const steps = scenario.steps.map(([name, detail, condition], index) => ({
    name,
    detail,
    summary: condition || (index === scenario.steps.length - 1 ? scenario.impact : undefined),
    tone: condition || (stage === 'draft' && index === 1) || (balanceSufficient === false && index === 3) ? 'condition' : undefined,
  }))
  return (
    <>
      <div className="erp-dev-finance-rules__controls">
        <PurchaseChoices selection={selection} onChange={onChange} />
      </div>
      <div className="erp-dev-finance-rules__canvas">
        <RulePath
          key={`${stage}-${change}-${balance}`}
          label="采购差额当前路径"
          steps={steps}
          initial={stage === 'posted' ? 2 : 1}
        />
        <PurchaseResult stage={stage} change={change} />
      </div>
    </>
  )
}

function DateRail({ stops, compact = false }) {
  const Rail = compact ? 'span' : 'div'
  return (
    <Rail className="erp-dev-finance-rules__time-rail" role={compact ? undefined : 'group'} aria-label={compact ? undefined : '账期日期轨道'}>
      {stops.map(([label, value]) => (
        <span className="erp-dev-finance-rules__time-stop" key={label}>
          <span>{label}</span><strong>{value}</strong>
        </span>
      ))}
    </Rail>
  )
}

const termChoices = [{ value: 0, label: '现结 0 天' }, { value: 30, label: '月结 30 天' }]

function paymentTerms(date, days) {
  const example = illustrateChinaMonthEnd(date, days)
  const cash = days === 0
  return {
    example,
    cash,
    steps: [
      ['业务发生', date || '—'],
      [cash ? '现结' : '中国自然月末', example ? (cash ? '0 天' : example.monthEnd) : '—'],
      ['到期日', example?.dueDate ?? '—'],
    ],
  }
}

function TermsGuide({ date, onDate, days, onDays, terms }) {
  const dateId = useId()
  const daysId = useId()
  const readoutId = useId()
  const { example, cash, steps } = terms
  const message = example ? (cash ? `${example.dueDate} 发生即到期` : `${example.monthEnd} 月末 + ${days} 天 = ${example.dueDate}`) : '请输入有效日期和非负整数天数。'
  return (
    <>
      <div className="erp-dev-finance-rules__controls erp-dev-finance-rules__date-fields">
        <div className="erp-dev-finance-rules__date-field"><label htmlFor={dateId}>中国业务日期</label><DateInput id={dateId} aria-label="中国业务日期" aria-describedby={readoutId} value={date} onChange={onDate} /></div>
        <div className="erp-dev-finance-rules__date-field"><label htmlFor={daysId}>约定天数</label><InputNumber id={daysId} aria-label="约定天数" aria-describedby={readoutId} inputMode="decimal" value={days} onChange={onDays} /></div>
        <ChoiceGroup label="账期示例" options={termChoices} value={days ?? ''} onChange={onDays} />
      </div>
      <div className="erp-dev-finance-rules__canvas">
        <FormulaDiagram
          title="账期与到期日"
          notation="structure"
          legendItems={[{ label: '圆点 · 日期节点', color: 'var(--erp-primary)' }, { label: cash ? '现结 · 当日到期' : '月末 · 约定天数的起算点' }]}
        >
          <DateRail stops={steps} />
        </FormulaDiagram>
        <div className="erp-dev-finance-rules__readout" id={readoutId} role="status">
          <p data-tone={!example ? 'negative' : undefined}>{message}</p>
        </div>
      </div>
      <p className="erp-dev-finance-rules__scope">这里只演示日期。真实账款保留发生时刻，到期时间以服务端冻结记录为准。</p>
    </>
  )
}

function CorrectionsGuide({ choice, onChange }) {
  const scenario = CORRECTIONS[choice]
  return (
    <>
      <div className="erp-dev-finance-rules__cases" role="group" aria-label="资金纠错情形">
        {Object.entries(CORRECTIONS).map(([key, { choice: [cause, action] }]) => (
          <button type="button" className="erp-dev-finance-rules__case" key={key} aria-pressed={choice === key} onClick={() => onChange(key)}>
            <span>{cause}</span><ArrowRightOutlined aria-hidden="true" /><strong>{action}</strong>
          </button>
        ))}
      </div>
      <div className="erp-dev-finance-rules__canvas">
        <RulePath key={choice} label="资金纠错当前路径" steps={pathSteps(scenario.steps, [undefined, 'condition', 'fact'])} />
        <div className="erp-dev-finance-rules__effects">
          <RuleResult label="真实资金" value={scenario.effects[0]} />
          <RuleResult label="系统记录与余额" value={scenario.effects[1]} />
        </div>
      </div>
    </>
  )
}

const approvalChoices = [{ value: 'pass', label: '批准' }, { value: 'reject', label: '拒绝' }]

function PermissionsGuide({ approval, onChange }) {
  const approved = approval !== 'reject'
  const steps = [
    {
      role: '登记财务',
name: '登记并提交',
summary: '收付款单／凭据',
      detail: `登记实际收付金额、往来方和凭据，提交授权岗位审批。${permissions[1][2]}`,
      connection: { label: '提交授权审批' },
    },
    {
      role: '授权审批人',
name: '审批收付款',
summary: approved ? '批准记录／审批人' : '拒绝记录／审批人',
      detail: approved ? permissions[2][2] : '记录拒绝结果及审批人，这条路径不能过账。',
      tone: approved ? 'condition' : 'blocked',
      connection: approved ? { label: '批准后交执行岗位' } : { label: '拒绝后停止', tone: 'blocked' },
    },
    {
      role: '执行财务',
name: '确认实际收付',
summary: approved ? '待显式过账 · 形成入账记录' : '执行过账被阻断',
      detail: permissions[3][2],
disabled: !approved,
tone: approved ? 'fact' : 'blocked',
    },
  ]
  return (
    <>
      <div className="erp-dev-finance-rules__controls">
        <ChoiceGroup legend label="审批结果" options={approvalChoices} value={approval ?? 'pass'} onChange={onChange} />
      </div>
      <div className="erp-dev-finance-rules__canvas">
        <RulePath key={approval} label="岗位交接图" steps={steps} initial={approval ? 1 : 0} lanes />
      </div>
    </>
  )
}

function RulePreview({ ruleKey }) {
  if (ruleKey === 'statement') return <FinanceRuleStatementPreview />
  if (ruleKey === 'terms') {
    const { monthEnd, dueDate } = illustrateChinaMonthEnd(DEFAULT_DATE, DEFAULT_DAYS)
    return <DateRail
      compact
      stops={[
      ['发生', DEFAULT_DATE.slice(5).replace('-', '/')],
      ['月末', monthEnd.slice(5).replace('-', '/')],
      ['到期', dueDate.slice(5).replace('-', '/')],
    ]}
    />
  }
  if (ruleKey === 'permissions') { return (
    <span className="erp-dev-finance-rules__mini-handoff">
      <span>登记</span><ArrowRightOutlined /><span>审批</span><ArrowRightOutlined /><strong>执行入账</strong>
    </span>
  ) }
  return (
    <span className="erp-dev-finance-rules__mini-paths">
      {GUIDES[ruleKey].preview.map(([from, to]) => (
        <span key={from}><span>{from}</span><ArrowRightOutlined /><strong>{to}</strong></span>
      ))}
    </span>
  )
}

function RuleFacts({ rule }) {
  return <WorkbenchFacts items={rule.facts.map(([label, value]) => ({ label, value }))} />
}

const sourceFormulas = { sales: ['F19', 'F20'], purchase: ['F04'], outsourcing: ['F06'] }

function FinanceFormula({ rule, source, correction, terms, statement }) {
  if (rule.key === 'statement') {
    return <FormulaRefBadge label="口径公式" codes={['F24', 'F25']} context={statementFormulaContext(statement)} />
  }
  if (rule.key === 'terms') {
    const equation = terms.cash ? '现结到期日 = 业务发生日' : '月结到期日 = 业务发生所在中国自然月末 + 约定天数'
    return <FormulaRefBadge label="口径公式" context={{ periodLabel: '账期 · 中国自然日', equation, steps: terms.steps }} />
  }
  const codes = {
    sources: sourceFormulas[source],
    adjustments: ['F04'],
    corrections: ['allocation', 'reversal'].includes(correction) && ['F24', 'F25'],
  }[rule.key]
  return codes ? <FormulaRefBadge label="口径公式" codes={codes} /> : null
}

export default function FinanceRulesView({ ruleKey, onSelectRule, recordsAction, perspective, topic, purchase }) {
  const [source, setSource] = useState(topic === 'outsourcing' ? 'outsourcing' : 'sales')
  const [purchaseSelection, setPurchaseSelection] = useState({ stage: 'posted', change: 'return', balance: 'short' })
  const [date, setDate] = useState(DEFAULT_DATE)
  const [days, setDays] = useState(DEFAULT_DAYS)
  const [statement, setStatement] = useState(DEFAULT_FINANCE_STATEMENT_EXAMPLE)
  const [correction, setCorrection] = useState('allocation')
  const [approval, setApproval] = useState(null)
  const root = useRef(null)
  const heading = useRef(null)
  const previousRule = useRef(ruleKey)
  const overviewId = useId()
  const rule = FINANCE_RULES.find(({ key }) => key === ruleKey)
  const guide = rule ? GUIDES[rule.key] : null
  const terms = rule?.key === 'terms' ? paymentTerms(date, days) : null

  useLayoutEffect(() => {
    if (previousRule.current === ruleKey) return
    const previous = previousRule.current
    previousRule.current = ruleKey
    if (rule) heading.current?.focus()
    else if (previous) root.current?.querySelector(`[data-finance-rule-card="${previous}"]`)?.focus()
  }, [ruleKey, rule])

  return (
    <div ref={root} className="erp-dev-finance erp-dev-finance-rules" data-finance-rules>
      {!topic && (
        <WorkbenchToolbar surface view={perspective} actions={recordsAction} className="erp-dev-flow-definition-selector">
          <FixedFilterPicker
            label="财务口径类型"
            emptyLabel="全部财务口径"
            options={RULE_OPTIONS}
            value={rule?.key}
            onChange={(key) => onSelectRule(key ?? '')}
          />
        </WorkbenchToolbar>
      )}
      {rule ? (
        <WorkbenchSection flat={Boolean(topic)} className="erp-dev-finance-rules__guide" data-finance-rule-detail={rule.key} aria-label={rule.label}>
          <div className="erp-dev-finance-rules__heading">
            <h2 ref={heading} tabIndex={-1}>{guide.title}</h2>
            {rule.key === 'terms' ? <span>模拟 · 中国自然日</span> : null}
            {rule.key === 'permissions' ? <span>收付款职责示意</span> : null}
            <FinanceFormula rule={rule} source={source} correction={correction} terms={terms} statement={statement} />
          </div>
          {rule.key === 'sources' ? <SourcesGuide source={source} onChange={setSource} /> : null}
          {rule.key === 'adjustments' && (purchase
            ? <PurchaseResult stage={purchase.stage} change={purchase.change} />
            : <PurchaseGuide selection={purchaseSelection} onChange={(patch) => setPurchaseSelection((current) => ({ ...current, ...patch }))} />)}
          {rule.key === 'terms' ? <TermsGuide terms={terms} date={date} onDate={setDate} days={days} onDays={setDays} /> : null}
          {rule.key === 'statement' ? <FinanceRuleStatement state={statement} setState={setStatement} /> : null}
          {rule.key === 'corrections' ? <CorrectionsGuide choice={correction} onChange={setCorrection} /> : null}
          {rule.key === 'permissions' ? <PermissionsGuide approval={approval} onChange={setApproval} /> : null}
          <section data-reading-group key={rule.key} className="erp-dev-finance-rules__evidence">
            <h3>{guide.evidence}</h3>
            <RuleFacts rule={rule} />
          </section>
        </WorkbenchSection>
      ) : (
        <WorkbenchSection className="erp-dev-finance-rules__guide" title="财务口径图解" titleId={overviewId} data-finance-rule-overview>
          <FinanceLineage onSelectRule={onSelectRule} />
          <div className="erp-dev-finance-rules__cards">
            {FINANCE_RULES.map((item) => (
              <button
                key={item.key}
                type="button"
                className="erp-dev-finance-rules__card"
                data-finance-rule-card={item.key}
                aria-label={item.label}
                aria-describedby={`${overviewId}-${item.key}`}
                onClick={() => onSelectRule(item.key)}
              >
                <strong className="erp-dev-finance-rules__card-title">{item.label}<RightOutlined aria-hidden="true" /></strong>
                <span className="erp-dev-finance-rules__mini" aria-hidden="true"><RulePreview ruleKey={item.key} /></span>
                <span className="erp-dev-finance-rules__card-question" id={`${overviewId}-${item.key}`}>{GUIDES[item.key].question}</span>
              </button>
            ))}
          </div>
        </WorkbenchSection>
      )}
    </div>
  )
}
