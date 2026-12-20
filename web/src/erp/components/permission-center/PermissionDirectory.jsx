import React from 'react'
import {
  DirectoryHeader,
  DirectoryItem,
} from '@/common/components/navigation/Directory.jsx'
import Select from '@/common/components/select/AppSelect'

export default function PermissionDirectory({
  sections,
  selected,
  changes,
  objectMode,
  location,
}) {
  const { group, row, choose, directoryRef } = location
  const entries = objectMode
    ? (group?.rows || []).map((item) => ({
        ...item,
        title: item.label,
        selected: item.allItems.filter(({ key }) => selected.has(key)).length,
        changed: item.allItems.some(({ key }) => changes.has(key)),
      }))
    : sections
  const title = objectMode ? '业务对象' : '业务域'
  const active = objectMode ? row?.key : group?.key
  const options = (items) =>
    items.map((item) => ({
      value: item.key,
      label: `${item.title} · ${item.selected}/${item.allItems.length}`,
      disabled: !item.items.length,
    }))
  const domainPicker = (
    <Select
      aria-label="跳到功能分类"
      placeholder="选择业务域"
      allowClear={
        false /* 不可清空：当前业务域决定浏览位置，不能定位到空项。 */
      }
      labelRender={() => group?.title}
      value={group?.key}
      options={options(sections)}
      onChange={(domain) => choose(domain)}
    />
  )
  return (
    <nav className="erp-permission-directory" aria-label={title}>
      <DirectoryHeader actions={entries.length}>
        <strong>{title}</strong>
      </DirectoryHeader>
      <div className="erp-permission-directory__pickers">
        {domainPicker}
        {objectMode && (
          <Select
            className="erp-permission-directory__object"
            aria-label="选择业务对象"
            placeholder="选择业务对象"
            allowClear={false /* 不可清空：对象联动需要指定当前业务对象。 */}
            value={row?.key}
            options={options(entries)}
            onChange={(key) => choose(group.key, key)}
          />
        )}
      </div>
      <div
        className="erp-directory-list erp-permission-directory__items"
        ref={directoryRef}
      >
        {entries.map((entry) => (
          <DirectoryItem
            key={entry.key}
            aria-current={entry.key === active}
            aria-label={`${entry.title}，已选 ${entry.selected} / ${entry.allItems.length}${entry.changed ? '，有调整' : ''}`}
            disabled={!entry.items.length}
            onClick={() =>
              objectMode ? choose(group.key, entry.key) : choose(entry.key)
            }
          >
            <span className="erp-permission-index">
              <span className="erp-permission-index__label">{entry.title}</span>
              {entry.changed && (
                <span className="erp-permission-index__dirty">已改</span>
              )}
              <span className="erp-permission-index__count">
                {entry.selected}/{entry.allItems.length}
              </span>
              <span className="erp-permission-index__track" aria-hidden="true">
                <span
                  style={{
                    width: `${(entry.selected / entry.allItems.length) * 100}%`,
                  }}
                />
              </span>
            </span>
          </DirectoryItem>
        ))}
      </div>
    </nav>
  )
}
