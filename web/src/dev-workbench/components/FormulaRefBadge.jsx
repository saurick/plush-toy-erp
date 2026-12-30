import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Popover } from 'antd'
import { useDiagramPopupContainer } from '@/common/components/diagram/useDiagramFullscreen.js'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented.jsx'
import { useOverlayPopupAlign } from '@/common/components/overlay/OverlayScopeContext.mjs'
import { businessFormulas } from '../config/devBusinessFormulas.mjs'
import { modelFormulas } from '../config/devModelFormulas.mjs'
import FormulaMiniDiagram from './FormulaMiniDiagram.jsx'
import './formulaRefBadge.css'

const calculations = new Map(businessFormulas.map((row) => [row.code, row]))

function Handoff({ context }) {
  const { from, to, input, matched, reason } = context.pair ?? {}
  return (
    <div aria-live="polite">
      <strong>{context.chain}</strong>
      <FormulaMiniDiagram modelTopic="handoff" context={context} />
      <div>
        {from && to && (matched ? '已登记 · ' : '待核对 · ')}
        {reason || '请选择本链步骤或连线'}
      </div>
      {input && <div>本步准入 · {input}</div>}
      {from && <div>产出 · {from.port}</div>}
      {to && <div>准入 · {to.port}</div>}
    </div>
  )
}

function FormulaItem({ row, topic, context }) {
  const { code, title } = row
  const handoff = topic === 'handoff' && context && Object.hasOwn(context, 'pair')
  return (
    <div className="erp-formula-ref__item" data-ref-code={code} data-ref-topic={topic}>
      <div className="erp-formula-ref__heading">
        <strong>{code ? `${code} ${title}` : title}</strong>
        <span>{row.authorityLabel ?? '建模规则'}</span>
      </div>
      <div className="erp-formula-ref__expression">
        {row.expression}{topic === 'atlas' && context?.chainCount ? `(1..${context.chainCount})` : ''}
      </div>
      {handoff ? <Handoff context={context} /> : <FormulaMiniDiagram row={row} modelTopic={topic} context={context} />}
      <div>{row.granularity ?? row.summary}</div>
      <div><strong>边界</strong> · {row.roundingAndBoundary ?? row.boundary}</div>
    </div>
  )
}

function CalculationPicker({ rows }) {
  const [code, select] = useState(rows[0].code)
  return (
    <>
      <SlidingSegmented
        aria-label="切换公式图解"
        options={rows.map((row) => row.code)}
        value={code}
        onChange={select}
      />
      <FormulaItem row={calculations.get(code)} />
    </>
  )
}

export default function FormulaRefBadge({ code, codes, modelTopic, extraTopics = [], label, context }) {
  const numbers = codes ?? (code ? [code] : [])
  const topics = modelTopic ? [modelTopic, ...extraTopics] : extraTopics
  const rows = numbers.map((key) => calculations.get(key))
  const title = label || (code && rows[0] ? `${code} ${rows[0].title}` : codes ? '口径公式' : modelFormulas[modelTopic]?.title)
  if (!title || (code && codes) || (!numbers.length && !topics.length && !context?.equation) ||
      rows.some((row) => !row) || topics.some((key) => !Object.hasOwn(modelFormulas, key)) ||
      new Set(numbers).size !== numbers.length || new Set(topics).size !== topics.length) {
    throw new Error('公式引用需要明确的标题、有效口径和不重复的登记项')
  }
  const [mode, setMode] = useState('closed')
  const trigger = useRef(null)
  const card = useRef(null)
  const timer = useRef()
  const id = useId()
  const open = mode !== 'closed'
  const pinned = mode === 'pinned'
  const getPopupContainer = useDiagramPopupContainer()
  const align = useOverlayPopupAlign({ overflow: { adjustX: true, adjustY: true, shiftX: true } })
  const cancel = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = undefined
  }, [])
  const close = useCallback(() => {
    cancel()
    setMode('closed')
  }, [cancel])
  // 退出全屏后按钮可能移到静止的指针下。只在指针真的移入时开始预览。
  const previewOnMove = () => {
    if (!open && timer.current === undefined) {
      timer.current = setTimeout(() => {
        timer.current = undefined
        // 对照其他分项时，悬停不遮住已钉住的口径。
        if (!document.querySelector('.erp-formula-ref[aria-pressed="true"]')) {
          setMode('preview')
        }
      }, 200)
    }
  }
  const leave = () => {
    cancel()
    if (mode === 'preview') {
      timer.current = setTimeout(close, 150)
    }
  }
  useEffect(() => cancel, [cancel])
  useEffect(() => {
    if (!open) {
      return undefined
    }
    const outside = (event) => {
      if (!trigger.current?.contains(event.target) && !card.current?.closest('.ant-popover')?.contains(event.target)) {
        close()
      }
    }
    const escape = (event) => {
      if (event.key === 'Escape' && !event.isComposing) {
        event.preventDefault()
        event.stopPropagation()
        if (card.current?.contains(document.activeElement)) {
          trigger.current?.focus({ preventScroll: true })
        }
        close()
      }
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('click', outside, true)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('click', outside, true)
      document.removeEventListener('keydown', escape, true)
    }
  }, [open, close])

  return (
    <Popover
      trigger={[]}
      getPopupContainer={getPopupContainer}
      open={open}
      destroyOnHidden
      placement="bottom"
      align={align}
      autoAdjustOverflow
      styles={{
        root: { width: 'min(460px, calc(100vw - 24px))', maxWidth: 'calc(100vw - 24px)' },
        body: { padding: 0 },
      }}
      content={
        <div
          ref={card}
          id={id}
          className="erp-formula-ref__card"
          onMouseEnter={cancel}
          onMouseLeave={leave}
        >
          {pinned && (
            <button
              type="button"
              className="erp-formula-ref erp-formula-ref__close"
              onClick={() => {
                close()
                trigger.current?.focus({ preventScroll: true })
              }}
            >
              已钉住 · 关闭
            </button>
          )}
          {context?.equation && (
            <div className="erp-formula-ref__item" aria-live="polite">
              <strong>{context.chain || context.periodLabel}</strong>
              <div>{context.equation}</div>
              {context.steps && <FormulaMiniDiagram context={context} />}
            </div>
          )}
          {rows.length > 2
            ? <CalculationPicker key={numbers.join('-')} rows={rows} />
            : rows.map((row) => <FormulaItem key={row.code} row={row} />)}
          {topics.map((topic) => (
            <FormulaItem key={topic} row={modelFormulas[topic]} topic={topic} context={context} />
          ))}
        </div>
      }
    >
      <button
        ref={trigger}
        type="button"
        className="erp-formula-ref"
        data-formula-code={code}
        data-formula-codes={numbers.length ? numbers.join(' ') : undefined}
        data-model-topic={modelTopic}
        aria-controls={open ? id : undefined}
        aria-expanded={open}
        aria-pressed={pinned}
        aria-describedby={open ? id : undefined}
        onMouseEnter={cancel}
        onMouseMove={previewOnMove}
        onMouseLeave={leave}
        onClick={() => {
          cancel()
          setMode(pinned ? 'closed' : 'pinned')
        }}
      >
        {title}
      </button>
    </Popover>
  )
}
