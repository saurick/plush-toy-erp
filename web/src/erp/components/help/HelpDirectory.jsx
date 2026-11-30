import React, { useState } from 'react'
import { Button } from 'antd'
import Directory, { DirectoryGroup, DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import { helpScenarioTitle } from '../../config/helpManualCatalog.mjs'

function HelpDirectory({
  label, title, actions, entries, groups, currentKey, onChange, collapsedGroups, onToggleGroup,
}) {
  const renderEntry = ({ key, title, onSelect }) => (
    <DirectoryItem key={key} aria-current={currentKey === key ? 'page' : undefined} onClick={onSelect || (() => onChange(key))}>
      <span>{title}</span>
    </DirectoryItem>
  )

  return (
    <Directory
      aria-label={label}
      title={<h2>{title}</h2>}
      headerClassName="erp-help-directory-heading"
      actions={actions}
      className="erp-directory-list"
    >
      {entries.map(renderEntry)}
      {groups.map((group) => (
        <DirectoryGroup
          key={group.title}
          label={<span>{group.title}</span>}
          expanded={!collapsedGroups?.has(group.title)}
          onToggle={onToggleGroup ? () => onToggleGroup(group.title) : undefined}
          itemProps={{
            'aria-current': collapsedGroups?.has(group.title) &&
              group.entries.some(({ key }) => key === currentKey) ? 'location' : undefined,
          }}
        >
          {group.entries.map(renderEntry)}
        </DirectoryGroup>
      ))}
    </Directory>
  )
}

export function HelpGuideDirectory({ sections, selectedScenario, home, onHome, onChange, ...props }) {
  return (
    <HelpDirectory
      {...props}
      label="办事场景"
      groups={sections.map(({ title, scenarios }) => ({
        title,
        entries: scenarios.map((scenario) => ({ key: scenario.key, title: helpScenarioTitle(scenario) })),
      }))}
      entries={[{ key: 'home', title: '按岗位推荐', onSelect: onHome }]}
      currentKey={home ? 'home' : selectedScenario?.key}
      onChange={onChange}
    />
  )
}

export function HelpManualDirectory({
  chapters, selectedReference, selectionKey, onChange, grouped, actions, ...props
}) {
  const [expansion, setExpansion] = useState(() => ({ selectionKey, collapsed: new Set() }))
  const groups = new Map()
  const entries = chapters.map((chapter) => {
    const entry = { key: chapter.id, title: chapter.kind === 'page' ? chapter.page.title : chapter.title }
    if (grouped) {
      const title = chapter.sectionTitle || chapter.page.sectionTitle
      if (!groups.has(title)) groups.set(title, { title, entries: [] })
      groups.get(title).entries.push(entry)
    }
    return entry
  })
  const currentKey = entries.find(({ key }) => key === selectedReference?.id || key === selectedReference?.page?.key)?.key
  const activeGroup = [...groups.values()].find((group) => group.entries.some(({ key }) => key === currentKey))
  const { collapsed } = expansion
  if (grouped && selectionKey && selectionKey !== expansion.selectionKey) {
    const next = new Set(collapsed)
    if (activeGroup) next.delete(activeGroup.title)
    setExpansion({ selectionKey, collapsed: next })
  }
  const allExpanded = [...groups.keys()].every((title) => !collapsed.has(title))
  const toggleGroup = (title) => setExpansion((current) => {
    const next = new Set(current.collapsed)
    if (!next.delete(title)) next.add(title)
    return { ...current, collapsed: next }
  })

  return (
    <HelpDirectory
      {...props}
      label="参考目录"
      actions={
        grouped && groups.size > 0 ? (
          <>
            <Button
              type="text"
              size="small"
              onClick={() => setExpansion({ selectionKey, collapsed: new Set(allExpanded ? groups.keys() : []) })}
            >
              {allExpanded ? '收起全部' : '展开全部'}
            </Button>
            {actions}
          </>
        ) : actions
      }
      entries={grouped ? [] : entries}
      groups={[...groups.values()]}
      currentKey={currentKey}
      onChange={onChange}
      collapsedGroups={collapsed}
      onToggleGroup={grouped ? toggleGroup : undefined}
    />
  )
}
