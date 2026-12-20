import React from 'react'
import { ArrowRightOutlined } from '@ant-design/icons'
import { groupObjectPermissions } from '../../utils/permissionMatrix.mjs'
import { getPermissionLabel } from '../../utils/permissionCenterAccess.mjs'
import { menuRequirementsSatisfied } from '../../utils/permissionMenuProjection.mjs'
import { getPermissionPageAccessReason } from '../../utils/permissionNavigation.mjs'

function EntryConditions({
  menu,
  entries,
  selected,
  permissionDetailMap,
  renderPermission,
}) {
  const entryByKey = new Map(entries.map((item) => [item.key, item]))
  return [
    [menu.requiredAny, menu.requiredAny.length > 1 ? '满足任一项' : '需要开启'],
    [menu.requiredAll, '全部需要开启'],
  ].map(
    ([keys, title], index) =>
      keys.length > 0 && (
        <div className="erp-permission-relation__items" key={index}>
          {keys.length > 1 ||
          (menu.requiredAny.length && menu.requiredAll.length) ? (
            <span>{title}</span>
          ) : null}
          {keys.map((key) =>
            entryByKey.has(key) ? (
              renderPermission(entryByKey.get(key))
            ) : (
              <span key={key}>
                {getPermissionLabel(permissionDetailMap, key)} ·{' '}
                {selected.has(key) ? '已选' : '未选'}
              </span>
            )
          )}
        </div>
      )
  )
}

export default function PermissionObjectView({
  group,
  row,
  selected,
  permissionDetailMap,
  accessPageByKey,
  accessVerified,
  renderPermission,
  renderBatch,
}) {
  const { pages, independent } = groupObjectPermissions(row.items)
  return (
    <section className="erp-permission-object" aria-label="对象联动">
      <div className="erp-permission-object__head">
        <strong>
          {group.title !== row.label && `${group.title} / `}
          {row.label}
        </strong>
        {renderBatch(row.items, row.label)}
      </div>
      {pages.map(({ menu, entries, actions }) => {
        const ready = menuRequirementsSatisfied(menu, [...selected])
        const page = accessVerified && accessPageByKey.get(menu.key)
        const hasConditions =
          menu.requiredAny.length + menu.requiredAll.length > 0
        return (
          <div key={menu.key} className="erp-permission-relation">
            {menu.label !== group.title && menu.label !== row.label && (
              <strong>{menu.label}</strong>
            )}
            <div className="erp-permission-relation__grid">
              <div
                className="erp-permission-relation__card"
                data-ready={ready && hasConditions}
              >
                <strong>页面入口</strong>
                {hasConditions ? (
                  <EntryConditions
                    {...{
                      menu,
                      entries,
                      selected,
                      permissionDetailMap,
                      renderPermission,
                    }}
                  />
                ) : (
                  <span>此页面无独立入口条件</span>
                )}
                <span className="erp-permission-relation__result">
                  {!ready
                    ? '入口条件未满足'
                    : !page
                      ? '实际访问待核对'
                      : page.effective
                        ? '可进入'
                        : getPermissionPageAccessReason(page)}
                </span>
              </div>
              <div className="erp-permission-relation__arrow">
                <ArrowRightOutlined />
                <span>页内操作</span>
              </div>
              <div className="erp-permission-relation__card">
                {actions.length ? (
                  actions.map((item) => (
                    <div key={item.key}>
                      {renderPermission(item)}
                      {item.menuLinks.length > 1 && (
                        <div>
                          也用于
                          {item.menuLinks
                            .slice(1)
                            .map((link) => link.label)
                            .join('、')}
                        </div>
                      )}
                    </div>
                  ))
                ) : (
                  <span>当前结果无其他页内操作</span>
                )}
              </div>
            </div>
          </div>
        )
      })}
      {independent.length > 0 && (
        <div className="erp-permission-object__independent">
          <strong>
            {group.key === 'field' ? '字段查看权限' : '未关联页面入口的功能'}
          </strong>
          <div className="erp-permission-field-list">
            {independent.map((item) => renderPermission(item))}
          </div>
        </div>
      )}
    </section>
  )
}
