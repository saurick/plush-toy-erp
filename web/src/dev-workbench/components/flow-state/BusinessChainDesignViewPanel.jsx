import React, { useId } from 'react'
import { ConfigProvider, Radio } from 'antd'
import { CHAIN_DISPLAY_OPTIONS, CHAIN_LAYOUT_OPTIONS } from '../../config/devBusinessChainDesignView.mjs'
import ChoicePopover from '@/common/components/overlay/ChoicePopover.jsx'

export default function BusinessChainDesignViewPanel({ mode, layout, onModeChange, onLayoutChange }) {
  const id = useId()
  return (
    <ConfigProvider theme={{ components: { Radio: { buttonPaddingInline: 4 }, Button: { paddingInline: 6 } } }}>
      <div className="erp-chain-design__granularity" data-diagram-controls="" role="radiogroup" aria-labelledby={id}>
        <span id={id}>展示粒度</span>
        <Radio.Group
          name={id}
          value={mode}
          onChange={(event) => onModeChange(event.target.value)}
        >
          {Object.entries(CHAIN_DISPLAY_OPTIONS).map(([value, option]) => (
            <Radio.Button key={value} value={value} aria-label={option.label} aria-describedby={`${id}-${value}-description`} title={option.description}>
              {option.label}
              <span hidden id={`${id}-${value}-description`}>{option.description}</span>
            </Radio.Button>
          ))}
        </Radio.Group>
      </div>
      {mode !== 'overview' && (
        <ChoicePopover kind="layout" title="布局" current={CHAIN_LAYOUT_OPTIONS[layout].label} closeLabel="关闭布局面板">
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
        </ChoicePopover>
      )}
    </ConfigProvider>
  )
}
