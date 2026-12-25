import { customerPackageFieldGuide } from '../../../../../config/schemas/customerPackageFieldGuide.mjs'
import { getActiveERPBrand } from '../../../common/consts/brand.js'
import { buildRuntimeProcessSelection } from '../../config/devFlowStateCatalog.mjs'

export const CONFIG_FIELD_KEY_LABEL = '配置字段键'
export const DEFAULT_VALUE_COLUMN = '系统默认值'
export const PREVIEW_VALUE_COLUMN = '客户包预览值'

const definitions = new Map(customerPackageFieldGuide.flatMap(({ fields }) => fields.map((field) => [field.path, field])))
const brandDefaults = getActiveERPBrand({})
const menuDefaults = { presentation: 'sectioned', hiddenItemKeys: [], routeOnlyItemKeys: [] }

function fieldRow(key, path, properties) {
  const { label, description, trace } = definitions.get(path)
  return { key, path, label, description, trace, ...properties }
}

function displayRows(menuSummary) {
  const { label, brand = {}, desktopMenu = {} } = menuSummary.displayDeclarations
  return [
    ...(typeof label === 'string'
      ? [fieldRow('display-label', 'label', {
          label: '品牌公司名称',
          defaultValue: brandDefaults.companyName,
          value: label,
          overridden: true,
          description: '预览使用客户包名称作为公司名称。',
        })]
      : []),
    ...Object.keys(brandDefaults).filter((key) => key !== 'customerKey' && !(key === 'companyName' && typeof label === 'string')).map((key) =>
      fieldRow(`brand-${key}`, `brand.${key}`, {
        defaultValue: brandDefaults[key],
        value: Object.hasOwn(brand, key) ? brand[key] : brandDefaults[key],
        overridden: Object.hasOwn(brand, key),
      })
    ),
    ...Object.keys(menuDefaults).map((key) => fieldRow(`menu-${key}`, `desktopMenu.${key}`, {
      defaultValue: menuDefaults[key],
      value: Object.hasOwn(desktopMenu, key) ? desktopMenu[key] : menuDefaults[key],
      overridden: Object.hasOwn(desktopMenu, key),
    })),
  ]
}

function customerPackageRows({ customerPackageSummary, menuSummary }) {
  const modules = customerPackageSummary.moduleStates.map((item) => fieldRow(`module-${item.moduleKey}`, 'moduleStates[].state', {
    label: item.label,
    conditions: [['moduleKey', item.moduleKey]],
    defaultValue: item.defaultState,
    defaultLabel: item.defaultStateLabel,
    value: item.state,
    valueLabel: item.stateLabel,
    overridden: item.overridden,
    description: '决定这个模块能否办理业务。只读时可以查询，新增和修改受限。',
    reason: item.overridden ? item.reason : undefined,
  }))
  const fields = customerPackageSummary.fieldVisibilityReview.map((item) => fieldRow(`visibility-${item.key}`, 'fieldPolicyOverrides[].visible', {
    label: item.label,
    conditions: [['surfaceKey', item.surfaceKey], ['fieldKey', item.fieldKey]],
    defaultValue: item.defaultVisible,
    defaultLabel: item.defaultLabel,
    value: item.candidateVisible,
    valueLabel: item.candidateLabel,
    overridden: item.overridden,
    description: `控制该列在列表和导出的 Excel 中的显示。${item.impact.includes('受保护') ? '这是必须显示的列。' : ''}`,
    reason: item.reason,
  }))
  const printing = customerPackageSummary.printTemplateDefaults.map((item) =>
    fieldRow(`print-${item.templateKey}`, 'printTemplateDefaults[].partyDefaults.buyerCompany', {
      label: `${item.templateLabel} · 买方 / 委托方名称`,
      conditions: [['templateKey', item.templateKey]],
      defaultLabel: '未设客户默认方',
      value: item.partyDefaultKeys.includes('buyerCompany') ? item.buyerCompany : undefined,
      overridden: item.partyDefaultKeys.includes('buyerCompany'),
    })
  )
  const roles = customerPackageSummary.roleAssignments.map((item) => fieldRow(`workPoolRoleOverrides.${item.poolKey}`, 'workPoolRoleOverrides', {
    label: item.label,
    path: `workPoolRoleOverrides.${item.declarationPool}`,
    defaultValue: item.defaultRole,
    defaultLabel: item.defaultLabel,
    value: item.candidateRole,
    valueLabel: item.candidateLabel,
    overridden: item.overridden,
    roleKey: item.candidateLabel ? item.candidateRole : '',
    kind: 'role',
  }))
  const processes = customerPackageSummary.runtimeProcessSelections.map((item) => {
    const { canonicalProcessDefinition } = buildRuntimeProcessSelection(item, customerPackageSummary.customerKey, customerPackageSummary.sourcePath)
    return fieldRow(`runtimeProcessSelections.${item.processKey}`, 'runtimeProcessSelections[].variantKey', {
      label: canonicalProcessDefinition?.label || '未匹配的流程选择',
      conditions: [['processKey', item.processKey]],
      defaultLabel: '包未选择流程',
      value: [item.processVersion, item.variantKey, item.businessRefType].filter(Boolean).join(' / '),
      overridden: true,
      kind: 'process',
    })
  })
  return [...modules, ...fields, ...displayRows(menuSummary), ...printing, ...roles, ...processes]
}

export const CONFIG_DIFFERENCE_LABELS = { added: '新增', removed: '移除', changed: '改变', same: '相同' }

export function buildCustomerConfigFieldRows(overview, baseline) {
  const baselineRows = new Map((baseline ? customerPackageRows(baseline) : []).map((row) => [row.key, row]))
  const rows = customerPackageRows(overview).map((row) => {
    if (!baseline) return row
    const previous = baselineRows.get(row.key)
    baselineRows.delete(row.key)
    return { ...row, defaultValue: previous?.value, defaultLabel: previous?.valueLabel }
  })
  for (const row of baselineRows.values()) {
    rows.push({ ...row, defaultValue: row.value, defaultLabel: row.valueLabel, value: undefined, valueLabel: undefined, roleKey: '', overridden: false })
  }
  for (const row of rows) {
    row.difference = JSON.stringify(row.defaultValue) === JSON.stringify(row.value) ? 'same' :
      row.defaultValue === undefined ? 'added' : row.value === undefined ? 'removed' : 'changed'
  }
  return [...rows.filter((row) => row.overridden), ...rows.filter((row) => !row.overridden)]
}
