import React from 'react'
import WorkflowDuration from './WorkflowDuration.jsx'
import './workflowProcessStageTrack.css'

const STAGE_MARKERS = { blocked: '!', completed: '✓', rejected: '↩', withdrawn: '−' }

// 流程查询可选择任一真实步骤。任务页的摘要和时间轴由任务进度统一呈现。
export default function WorkflowProcessStageTrack({ model, selectedStepID, stepDetailID, onSelectStep }) {
  const current = model.items.filter((item) => item.current)
  const parallel = current.length > 1
  const ordered = parallel ? model.items.filter((item) => !item.current) : model.items

  function renderSteps(items, label, concurrent = false) {
    return (
      <ol
        className="workflow-process-stage__list"
        aria-label={label}
        data-parallel={concurrent || undefined}
        data-short-track={(!concurrent && items.length > 1 && items.length <= 4) || undefined}
      >
        {items.map((item, index) => {
          const stepID = item.id ?? item.key
          return (
            <li
              key={stepID}
              className={`workflow-process-stage__item workflow-process-stage__item--${item.tone}`}
              aria-current={item.current ? 'step' : undefined}
            >
              <button
                type="button"
                className="workflow-process-stage__choice"
                aria-controls={stepDetailID}
                aria-pressed={selectedStepID === stepID}
                onClick={() => onSelectStep(stepID)}
              >
                <span className="workflow-process-stage__marker" aria-hidden="true">
                  {STAGE_MARKERS[item.tone] || (concurrent ? '●' : index + 1)}
                </span>
                <span className="workflow-process-stage__content">
                  <span className="workflow-process-stage__head">
                    <span className="workflow-process-stage__label">{item.label}</span>
                    <span className="workflow-process-stage__meta">
                      {item.statusLabel}{item.attemptLabel && ` · ${item.attemptLabel}`}
                    </span>
                    {item.responsibility && (
                      <span className="workflow-process-stage__info workflow-process-stage__owner">
                        {item.responsibility}
                      </span>
                    )}
                  </span>
                  {(item.startedAtLabel || item.completedAtLabel || item.seconds != null) && (
                    <span className="workflow-process-stage__foot">
                      {(item.startedAtLabel || item.completedAtLabel) && (
                        <span className="workflow-process-stage__times">
                          {item.startedAtLabel && <span className="workflow-process-stage__info">开始 {item.startedAtLabel}</span>}
                          {item.completedAtLabel && <span className="workflow-process-stage__info">结束 {item.completedAtLabel}</span>}
                        </span>
                      )}
                      <WorkflowDuration seconds={item.seconds} longest={model.longest} label={item.current ? '已停留' : '历时'} />
                    </span>
                  )}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    )
  }

  return (
    <div className="workflow-process-stage" data-testid="workflow-process-stage">
      {model?.loopLabel && <strong className="workflow-process-stage__return">↩ {model.loopLabel}</strong>}
      {ordered.length > 0 && renderSteps(ordered, `${model.processLabel}执行轨迹`)}
      {parallel && (
        <div className="workflow-process-stage__history">
          <p className="workflow-process-stage__history-heading">并行在办</p>
          {renderSteps(current, '并行在办环节', true)}
        </div>
      )}
    </div>
  )
}
