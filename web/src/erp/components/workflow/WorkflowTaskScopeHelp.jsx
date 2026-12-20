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
    label: '相关工作',
    summary: '待办、已处理和受阻分别统计，不含当前任务。直接关联和同单任务重复时只算一次。展开任务可核对环节与岗位，排列顺序不代表办理先后。',
  },
}

export default function WorkflowTaskScopeHelp({ kind, scope = 'flow' }) {
  const progress = PROGRESS_HELP[kind]
  const label = progress?.label || '处理记录范围'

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
              {kind !== 'flow' ? <p className="workflow-task-scope-help__boundary">只显示当前账号有权查看的任务。入库、检验和发货结果以对应单据为准。</p> : null}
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
        <dt>含关联任务</dt><dd>合并查看当前任务和这次相关任务的记录。每条标明「本任务」或「关联任务」，关联记录还会显示任务名。</dd>
        <dt>只看本任务</dt><dd>只保留眼前这一个任务的处理经过，包含不同人的操作。</dd>
      </dl>
      <p className="workflow-task-scope-help__boundary">
        两档都只显示有权查看的记录。没有其他关联任务时，内容相同。
      </p>
    </>
  )
}
