import React, { useId, useLayoutEffect, useRef, useState } from 'react'
import { Button, Checkbox, Flex, Radio } from 'antd'
import SupplementalHelp from '@/common/components/help/SupplementalHelp.jsx'
import { CHAIN_DISPLAY_OPTIONS, CHAIN_LAYOUT_OPTIONS } from '../../config/devBusinessChainDesignView.mjs'
import BusinessChainDesignPopover from './BusinessChainDesignPopover.jsx'

export function BusinessChainLayerFilter({ options, layers, onChange, onShowAll, onReturn }) {
  const slot = useRef(null)
  const inline = useRef(null)
  const [compact, setCompact] = useState(false)
  useLayoutEffect(() => {
    const row = slot.current.closest('.erp-chain-design__toolbar-row')
    const group = slot.current.parentElement
    const actions = row.querySelector('.erp-chain-design__canvas-actions')
    const measure = () => {
      const separateRows = actions.getBoundingClientRect().top >= slot.current.getBoundingClientRect().bottom
      const action = slot.current.nextElementSibling
      const gap = parseFloat(getComputedStyle(group).columnGap) || 0
      const available = group.clientWidth - action.offsetWidth - gap
      if (group.clientWidth) setCompact(inline.current.offsetWidth > available + 1 || separateRows)
    }
    const observer = new ResizeObserver(measure)
    for (const element of [group, inline.current, row, actions]) observer.observe(element)
    measure()
    return () => observer.disconnect()
  }, [])
  const renderChoices = (helpDisabled = false) => options.map(({ value, label }) => {
    const checkbox = (
      <Checkbox
        key={value}
        checked={layers.includes(value)}
        aria-label={label}
        onChange={({ target }) => onChange(target.checked ? [...layers, value] : layers.filter((key) => key !== value))}
      >
        {label}
      </Checkbox>
    )
    if (value !== 'impact') return checkbox
    return (
      <Flex key={value} align="center">
        {checkbox}
        <SupplementalHelp
          label={label}
          disabled={helpDisabled}
          content="在单条链路中勾选后，到「用途与交接」查看影响关系。要在画布上看连线，打开「业务全流程地图」的「链路概览」，选择「全部跨链关系」。"
        />
      </Flex>
    )
  })
  const count = options.filter(({ value }) => layers.includes(value)).length
  return (
    <>
      <div ref={slot} className="erp-chain-design__layer-slot" data-compact={compact || undefined}>
        <div ref={inline} className="erp-chain-design__inline-layers" role="group" aria-label="显示内容">
          <span className="erp-chain-design__scope-label">显示内容</span>{renderChoices(compact)}
        </div>
        {compact && (
          <BusinessChainDesignPopover kind="layers" title="显示内容" current={`显示内容（已选 ${count} 项）`} closeLabel="关闭显示内容">
            {() => <div className="erp-chain-design__layer-options" role="group" aria-label="显示内容">{renderChoices()}</div>}
          </BusinessChainDesignPopover>
        )}
      </div>
      <Button
        disabled={!onReturn && count === options.length}
        onClick={onReturn || onShowAll || (() => onChange([...new Set([...layers, ...options.map(({ value }) => value)])]))}
      >
        {onReturn ? '返回原位置' : '显示全部关系'}
      </Button>
    </>
  )
}

export default function BusinessChainDesignViewPanel({ mode, layout, onModeChange, onLayoutChange }) {
  const id = useId()
  return (
    <>
      <div className="erp-chain-design__granularity">
        <span id={id}>展示粒度</span>
        <div role="radiogroup" aria-labelledby={id} className="erp-chain-design__grain-options">
          {Object.entries(CHAIN_DISPLAY_OPTIONS).map(([value, option]) => (
            <label key={value} className="erp-chain-design__grain-card">
              <input
                type="radio"
                name={`${id}-mode`}
                value={value}
                checked={mode === value}
                aria-labelledby={`${id}-${value}-name`}
                aria-describedby={`${id}-${value}-description`}
                onChange={() => onModeChange(value)}
              />
              <strong id={`${id}-${value}-name`}>{option.label}</strong>
              <small id={`${id}-${value}-description`}>{option.description}</small>
            </label>
          ))}
        </div>
      </div>
      {mode !== 'overview' && (
        <BusinessChainDesignPopover kind="layout" label="布局" title="布局" current={CHAIN_LAYOUT_OPTIONS[layout].label} closeLabel="关闭布局面板">
          {() => (
            <Radio.Group name={`${id}-layout`} aria-label="布局" className="erp-chain-design__layout-choices" value={layout} onChange={(event) => onLayoutChange(event.target.value)}>
              {Object.entries(CHAIN_LAYOUT_OPTIONS).map(([key, option]) => (
                <Radio.Button
                  key={key}
                  value={key}
                  aria-label={option.label}
                  aria-describedby={`${id}-${key}`}
                  onClick={() => { if (key === layout) onLayoutChange(key) }}
                >
                  <span className="erp-chain-design__layout-sample" data-layout={key} aria-hidden="true"><i /><i /><i /></span>
                  <strong className="erp-chain-design__view-name">{option.label}</strong>
                  <small className="erp-chain-design__view-description" id={`${id}-${key}`}>{option.description}</small>
                </Radio.Button>
              ))}
            </Radio.Group>
          )}
        </BusinessChainDesignPopover>
      )}
    </>
  )
}
