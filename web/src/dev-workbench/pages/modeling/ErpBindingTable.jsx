import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { Slice } from './ModelParts.jsx'

function accessConstraint({ anyOf, required, sourcePermissions, condition }, rbac) {
  const single = anyOf.length === 1
  if (single && !required.length && !sourcePermissions.length && !condition &&
    rbac.some(({ code }) => code === anyOf[0])) return ''
  return [
    anyOf.length && (single ? `需 ${anyOf[0]}` : `任选其一：${anyOf.join(' 或 ')}`),
    required.length && `另需 ${required.join('、')}`,
    sourcePermissions.length && `来源读取 ${sourcePermissions.join('、')}`,
    condition,
  ].filter(Boolean).join('，')
}

export default function ErpBindingTable({ binding, members = [] }) {
  const { erpEntry, rbac, rpc, goTarget, storage, verification, trigger, access = [] } = binding
  const related = verification.relatedProcess
  const memberValues = (read) =>
    members
      .filter((part) => part.action)
      .flatMap((part) => read(part.binding).map((value) => `${part.label} · ${value}`))
  const rows = [
    ['ERP 办理页面', erpEntry.map((item) => (item ? `${item.title} · ${item.path}` : '页面未登记'))],
    [
      'RBAC 权限码',
      [
        ...rbac.map(({ label, code }) => `${label || '权限未登记'} · ${code}`),
        ...access.map((item) => accessConstraint(item, rbac)),
        trigger,
        ...memberValues((item) => item.rbac.map((p) => `${p.label} · ${p.code}`)),
      ].filter(Boolean),
    ],
    [
      'JSON-RPC 接口',
      [...rpc.map((key) => (trigger ? `触发入口 · ${key}` : key)), ...memberValues((item) => item.rpc)],
    ],
    ['Go 领域方法', [...goTarget, ...memberValues((item) => item.goTarget)]],
    [
      '状态与数据载体',
      [
        storage.machineKeys.length && `状态机 · ${storage.machineKeys.join('、')}`,
        storage.factKeys.length && `关联事实 · ${storage.factKeys.join('、')}`,
        `Ent · ${storage.schemas.map((s) => s.table).join('、')}`,
      ].filter(Boolean),
    ],
    [
      '自动化测试',
      [
        verification.ruleIds.join('、'),
        related &&
          `关联流程 · ${related.ruleIds.join('、')} · ${related.count} 项 · ${related.examples.join('、')}`,
        verification.count
          ? `${verification.count} 项具名依据 · ${verification.examples.join('、')}`
          : '未直接登记具名测试',
      ].filter(Boolean),
    ],
  ]
  return (
    <Slice title="ERP 系统 1:1 对应落点">
      <div role="document" className="erp-model-binding">
        <AppReadTable className="erp-dev-tool-table" aria-label="ERP 系统对应落点">
          <thead>
            <tr>
              <th scope="col">ERP 层级</th>
              <th scope="col">精确绑定真源</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([name, items], index) => (
              <tr key={name}>
                <th scope="row">
                  {index + 1}. {name}
                </th>
                <td>
                  {items.length
                    ? [...new Set(items)].map((item) => <div key={item}>{item}</div>)
                    : '只读载体，无独立办理入口'}
                </td>
              </tr>
            ))}
          </tbody>
        </AppReadTable>
      </div>
    </Slice>
  )
}
