import { Button, Checkbox, Typography } from 'antd'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import { PRODUCT_CHANGE_SPEC_FIELDS, isProductChangeReference } from '../config/devProductCoreChangeRecords.mjs'
import { ChangeFiles } from './DevChangeFiles.jsx'
import DevProductCoreDecisionDiff, { DecisionVersionHeading, ProductChangeReference } from './DevProductCoreDecisionDiff.jsx'
import { WorkbenchFacts } from './WorkbenchPattern.jsx'
import '../styles/dev-product-core-changes.css'

const { Text } = Typography
const DECISION_COMPARISON_FIELDS = [
  { key: 'rule', label: '确认规则' },
  { key: 'scope', label: '生效范围与在途处理' },
  { key: 'reason', label: '变更原因' },
  { key: 'acceptance', label: PRODUCT_CHANGE_SPEC_FIELDS.acceptance },
  { key: 'effectiveOn', label: '生效日期' },
  { key: 'confirmation', label: '确认依据' },
  { key: 'basisFiles', label: '决定依据' },
  ...['boundary', 'exceptions', 'summary', 'diagram', 'attachments'].map((key) => ({
    key,
    label: PRODUCT_CHANGE_SPEC_FIELDS[key],
  })),
]
export const DECISION_FIELDS = [{ key: 'previousRule', label: '原规则或现状' }, ...DECISION_COMPARISON_FIELDS]

export function changeContent(key, value) {
  if (key === 'basisFiles') return <ChangeFiles files={value} />
  if (key !== 'diagram' && key !== 'attachments') return value || '未填写'
  const links = [...new Set((value || '').split(/\r\n|\r|\n/u).filter(isProductChangeReference))]
  if (!links.length) return '未填写'
  return (
    <ul className="erp-dev-product-changes-reference-list">
      {links.map((link) => (
        <li key={link}>
          <ProductChangeReference value={link} />
        </li>
      ))}
    </ul>
  )
}

export function decisionFacts(decision, ruleLabel = '新规则') {
  return DECISION_FIELDS.filter(({ key }) => decision[key]).map(({ key, label }) => ({
    key,
    label: key === 'rule' ? ruleLabel : label,
    value: changeContent(key, decision[key]),
  }))
}

export default function DecisionVersions({ versions, selection, onSelectionChange }) {
  const latest = versions[0]
  if (!latest) return <Text type="secondary">暂无决定版本。追加决定后可在这里查看。</Text>

  const viewed = versions.find(({ decisionVersion }) => decisionVersion === selection?.viewed) || latest
  const compared = selection ? selection.compared : versions[1]?.decisionVersion
  const comparison = versions.find(
    ({ decisionVersion }) => decisionVersion === compared && decisionVersion !== viewed.decisionVersion
  )
  const onlyChanges = selection?.onlyChanges ?? true
  const current = { viewed: viewed.decisionVersion, compared: comparison?.decisionVersion ?? null, onlyChanges }
  const versionOptions = versions
    .slice()
    .reverse()
    .map(({ decisionVersion }) => ({
      value: decisionVersion,
      label: `第 ${decisionVersion} 版`,
    }))

  return (
    <div className="erp-dev-product-changes-versions">
      {versions.length > 1 && (
        <div className="erp-dev-product-changes-version-tools">
          <div role="group" aria-label="查看决定版本" className="erp-dev-product-changes-viewed">
            <Text type="secondary">查看</Text>
            {versionOptions.map(({ value, label }) => (
              <Button
                key={value}
                size="small"
                type={value === current.viewed ? 'primary' : 'default'}
                aria-pressed={value === current.viewed}
                onClick={() =>
                  onSelectionChange({
                    ...current,
                    viewed: value,
                    compared: current.compared === value ? current.viewed : current.compared,
                  })
                }
              >
                {label}
              </Button>
            ))}
          </div>
          <div className="erp-dev-product-changes-compare-tools">
            <AppSelect
              className="erp-dev-product-changes-version-select"
              label="对比"
              aria-label="对比版本"
              options={[
                { value: 'single', label: '单版查看' },
                ...versionOptions.filter(({ value }) => value !== current.viewed),
              ]}
              value={current.compared ?? 'single'}
              allowClear={false /* 不可清空：比较模式使用明确的对比版本或单版查看。 */}
              onChange={(value) => onSelectionChange({ ...current, compared: value === 'single' ? null : value })}
            />
            {comparison && (
              <Checkbox
                checked={onlyChanges}
                onChange={(event) => onSelectionChange({ ...current, onlyChanges: event.target.checked })}
              >
                只看变化
              </Checkbox>
            )}
          </div>
        </div>
      )}
      {comparison ? (
        <DevProductCoreDecisionDiff
          comparison={comparison}
          viewed={viewed}
          fields={DECISION_COMPARISON_FIELDS.filter(({ key }) => comparison.decision[key] || viewed.decision[key])}
          onlyChanges={onlyChanges}
        />
      ) : (
        <>
          <DecisionVersionHeading version={viewed} />
          <WorkbenchFacts items={decisionFacts(viewed.decision, '当时确认的规则')} />
        </>
      )}
    </div>
  )
}
