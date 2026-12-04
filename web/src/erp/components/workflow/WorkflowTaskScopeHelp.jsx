import React from 'react'
import { CloseOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import { BusinessHelpLabel } from '../help/BusinessContextHelp.jsx'
import './workflowTaskScopeHelp.css'

const PROGRESS_HELP = {
  flow: {
    label: '本次流程',
    summary: '查看本任务所处的流程。单据跟进可查看来源单据已记录的流程和步骤。',
  },
  progress: {
    label: '任务进度',
    summary: '同一份清单按环节汇总本任务、关联任务和所选单据的任务。默认展开本任务所在环节。多个环节可以同时展开，查看办理人、来源和状态。',
  },
}

export default function WorkflowTaskScopeHelp({ kind, scope = 'flow', title }) {
  const progress = PROGRESS_HELP[kind]
  const label = title || progress?.label || '处理记录范围'

  return (
    <BusinessHelpLabel
      label={label}
      iconOnly
      width={progress ? 300 : undefined}
      renderContent={(closeHelp) => (
        <section className="workflow-task-scope-help" data-kind={kind} aria-label={`${label}说明`}>
          <div className="workflow-task-scope-help__heading">
            <strong>{progress ? label : '查经过：谁在什么时候做过什么'}</strong>
            <Button
              type="text"
              size="small"
              className="erp-supplemental-help-dismiss"
              icon={<CloseOutlined aria-hidden="true" />}
              aria-label={`关闭${label}说明`}
              onClick={(event) => { event.stopPropagation(); closeHelp() }}
            />
          </div>

          {progress ? (
            <>
              <p className="workflow-task-scope-help__summary">{progress.summary}</p>
              {kind !== 'flow' ? <p className="workflow-task-scope-help__boundary">只显示当前账号有权查看的任务。</p> : null}
            </>
          ) : <TaskRecordScopeSummary scope={scope} />}
        </section>
      )}
    />
  )
}

function TaskRecordScopeSummary({ scope }) {
  return (
    <>
      <figure className="workflow-task-scope-help__map" aria-label={scope === 'flow' ? '包含当前任务和本次关联任务的处理记录' : '只包含当前任务的处理记录'}>
        <span>这次相关的任务</span>
        <div className="workflow-task-scope-help__tasks">
          <span data-included>当前任务的记录</span>
          <span data-included={scope === 'flow' || undefined}>关联任务的记录</span>
        </div>
        <span className="workflow-task-scope-help__secondary">例如：创建、受阻、恢复、处理意见</span>
      </figure>
      <dl className="workflow-task-scope-help__definitions">
        <dt>含关联任务</dt><dd>把当前任务和这次相关任务的处理经过放在一起看。</dd>
        <dt>只看本任务</dt><dd>只保留眼前这一个任务的处理经过，包含不同人的操作。</dd>
      </dl>
      <p className="workflow-task-scope-help__boundary">
        两档都只显示有权查看的记录。没有其他关联任务时，内容相同。
      </p>
    </>
  )
}
