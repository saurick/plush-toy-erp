import React, { useCallback, useMemo, useRef, useState } from 'react'
import { Button, Space, Tag } from 'antd'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import DiagramTypeLegend from '@/common/components/diagram/DiagramTypeLegend.jsx'
import FilterSelect from '@/common/components/select/FilterSelect'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { WorkbenchEmpty, WorkbenchFacts } from './WorkbenchPattern.jsx'
import { groupPermissionModuleSelectOptions } from '../config/devCatalogSelectOptions.mjs'
import { PERMISSION_RELATIONSHIP_ALL_MODULES } from '../config/devPermissionRelationshipGraph.mjs'

function PermissionLegend({ nodes }) {
  const types = [...new Set(nodes.map((node) => node.type).filter(Boolean))]
  const tones = new Set(nodes.map((node) => node.tone))
  return (
    <div aria-label="权限关系图例">
      <DiagramTypeLegend types={types} />
      <Space wrap size={[6, 6]}>
        {tones.has('diagramSuccess') && <Tag color="green">有可用权限或可进入</Tag>}
        {tones.has('diagramWarning') && <Tag color="orange">受限或缺少条件</Tag>}
        {tones.has('diagramMuted') && <Tag>停用或不可用</Tag>}
      </Space>
    </div>
  )
}

function PermissionModuleSelect({ value, options, onChange }) {
  const selectRef = useRef(null)
  const popupRef = useRef(null)
  const [lastGroupKey, setLastGroupKey] = useState(null)
  const groups = useMemo(() => options.slice(1), [options])
  const groupedOptions = useMemo(() => options.map((option) => option.value === PERMISSION_RELATIONSHIP_ALL_MODULES
    ? { ...option, className: 'app-select__pinned-option' }
    : option), [options])
  const showShortcuts = groups.length > 1

  const jumpToGroup = useCallback((key) => {
    const pinned = popupRef.current?.querySelector('.app-select__pinned-option')
    selectRef.current?.scrollTo({ key, align: 'top', offset: pinned?.offsetHeight ?? 0 })
    setLastGroupKey(key)
  }, [])

  const onInputKeyDown = (event) => {
    if (!showShortcuts || event.currentTarget.getAttribute('aria-expanded') !== 'true' || !event.altKey) return
    const offset = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (!offset) return
    event.preventDefault()
    event.stopPropagation()
    const previous = groups.findIndex(({ key }) => key === lastGroupKey)
    const current = previous === -1 ? 0 : previous
    const next = Math.max(0, Math.min(groups.length - 1, current + offset))
    jumpToGroup(groups[next].key)
  }

  const renderPopup = useCallback((menu) => (
    <div ref={popupRef}>
      {showShortcuts && (
        <nav className="app-select__group-shortcuts" aria-label="跳转到功能分组">
          {groups.map(({ key, title }) => (
            <ToolbarButton
              size="small"
              key={key}
              className="app-select__group-shortcut"
              tabIndex={-1}
              aria-current={key === lastGroupKey ? 'location' : undefined}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => jumpToGroup(key)}
            >
              {title}
            </ToolbarButton>
          ))}
        </nav>
      )}
      {menu}
    </div>
  ), [groups, jumpToGroup, lastGroupKey, showShortcuts])

  return (
    <FilterSelect
      ref={selectRef}
      emptyValue=""
      label="功能范围"
      placeholder="选择功能范围"
      aria-label="选择关系图功能范围"
      aria-keyshortcuts={groups.length > 1 ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
      value={value}
      options={groupedOptions}
      virtual={false}
      listHeight={360}
      onInputKeyDown={onInputKeyDown}
      onOpenChange={(open) => {
        if (!open) setLastGroupKey(null)
      }}
      popupRender={renderPopup}
      onChange={onChange}
    />
  )
}

export default function DevPermissionRelationshipGraph({
  model,
  moduleKey,
  moduleOptions,
  targetLabel,
  onChangeModule,
  onOpenDetails,
  onOpenEvidence,
}) {
  const [selection, select] = useState(null)
  const selected = selection?.chart === model.chart ? [...model.nodes, ...model.edges].find(({ id }) => selection.id === id) : null
  const focus = selected ? model.resolveFocus(selected) : null
  const emptyModule =
    Boolean(moduleKey) &&
    moduleKey !== PERMISSION_RELATIONSHIP_ALL_MODULES &&
    model.summary.permissions === 0
  const moduleLabel =
    moduleOptions.find((item) => item.value === moduleKey)?.label || '所选模块'
  const selectOptions = useMemo(() => groupPermissionModuleSelectOptions(moduleOptions), [moduleOptions])

  return (
    <div className="erp-permission-relationship__tab-panel">
      <div className="erp-permission-relationship__tab-toolbar">
        <PermissionModuleSelect value={moduleKey} options={selectOptions} onChange={onChangeModule} />
      </div>
      <section
        className="erp-permission-relationship__graph"
        aria-label="权限生效关系图"
      >
        {!moduleKey ? (
          <WorkbenchEmpty title="请选择功能范围" />
        ) : emptyModule ? (
          <WorkbenchEmpty
            title={`${targetLabel}未授予“${moduleLabel}”模块权限`}
            action={
              <Button
                onClick={() =>
                  onChangeModule(PERMISSION_RELATIONSHIP_ALL_MODULES)
                }
              >
                查看权限总览
              </Button>
            }
          />
        ) : (
          <>
            <DiagramViewer
              notation="dependency"
              responsive
              graph={model}
              nodeLegend={model.edges.length ? <PermissionLegend nodes={model.nodes} /> : null}
              label="权限生效关系图"
              interactiveNodes={model.nodes}
              interactiveEdges={model.edges}
              selectedNodeId={selected?.id}
              onNodeSelect={(id) => select({ chart: model.chart, id })}
            />
            {selected ? (
              <>
                <WorkbenchFacts items={[
                  { label: '所选关系', value: selected.label },
                  ...(selected.description === selected.label ? [] : [{ label: '依据', value: selected.description }]),
                ]}
                />
                <Space wrap>
                  <ToolbarButton onClick={() => onOpenDetails(focus)}>查看授权明细</ToolbarButton>
                  <ToolbarButton onClick={(event) => onOpenEvidence(focus.permissionKey, event.currentTarget, focus.pageKey)}>查当前权限依据</ToolbarButton>
                </Space>
              </>
            ) : null}
          </>
        )}
      </section>
    </div>
  )
}
