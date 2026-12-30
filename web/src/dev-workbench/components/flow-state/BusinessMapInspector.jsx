import React, { useState } from 'react'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import { copyTextToClipboard } from '@/common/utils/clipboard.mjs'
import { levelNames, evidenceLabels, nodeTaskPackage, stageMappingTask } from '../../config/devNodeTaskPackage.mjs'
import { CHAIN_AUDIT_STATES, CHAIN_DEFINITION_STATES } from '../../config/devBusinessChainAudit.mjs'

function TaskPackage({ text }) {
  const [feedback, setFeedback] = useState('')
  if (!text) return <p>当前没有已识别的核对项</p>
  const copy = async () => {
    try {
      await copyTextToClipboard(text)
      setFeedback('已复制')
    } catch {
      setFeedback('复制失败，请选择下方内容手动复制')
    }
  }
  return (
    <section>
      <div className="erp-model-row">
        <ToolbarButton onClick={copy}>复制 AI 任务包</ToolbarButton>
        <span role="status">{feedback}</span>
      </div>
      {feedback.startsWith('复制失败') && <pre>{text}</pre>}
    </section>
  )
}

export function ContractSlice({ model }) {
  if (!model) return <small>动作契约未映射</small>
  const { binding, tuple } = model
  const tables = [...new Set(binding.storage.schemas.map((item) => item.table))]
  return (
    <small className="erp-map-contract">
      <span>准入 · {tuple?.guard?.[0] || tuple?.input?.[0] || '未映射'}</span>
      <span>权限 · {binding.rbac[0]?.code || '未映射'}</span>
      <span>幂等 · {tuple?.commit?.at(-1) || '未映射'}</span>
      <span>事实 · {tables.length ? tables.map((table) => <code key={table}>{table}</code>) : '未映射'}</span>
    </small>
  )
}

// 目录与提交不挤占文件名。超长标识只在分隔符或驼峰词界提供软换行点。
function ChangedSource({ file, commit }) {
  const split = file.lastIndexOf('/') + 1
  const directory = file.slice(0, split)
  const name = file.slice(split)
  const words = [...name.matchAll(/.+?(?:(?<=[_-])|(?<=[a-z0-9])(?=[A-Z])|$)/gu)]
  return (
    <p className="erp-map-source">
      <span className="erp-map-filename">
        {words.map((match) => <React.Fragment key={match.index}>{match.index > 0 && <wbr />}{match[0]}</React.Fragment>)}
      </span>
      <span>{directory}</span>
      <span>{commit === 'worktree-dirty' ? '工作区未提交' : `提交 ${commit}`}</span>
    </p>
  )
}

export default function BusinessMapInspector({ models, evidence, stage }) {
  const [chosen, choose] = useState(null)
  const current = models.find((item) => item.node.id === chosen) || models[0]
  if (!current) {
    return (
      <div className="erp-map-inspector" aria-label="工位核对" role="region">
        <p>本环节未映射到独立动作，无法核对节点证据。</p>
        <TaskPackage text={stageMappingTask(stage)} />
      </div>
    )
  }
  const { node, binding, row } = current
  const text = nodeTaskPackage({ ...current, evidence })
  return (
    <div className="erp-map-inspector" aria-label="工位核对" role="region">
      {models.length > 1 && (
        <FixedFilterPicker
          label="核对动作"
          value={node.id}
          onChange={choose}
          options={models.map(({ node: item }) => ({ value: item.id, label: item.label }))}
        />
      )}
      <section>
        <h3>{node.label}</h3>
        <ContractSlice model={current} />
        {binding.rbac.length > 1 && <p>全部权限 · {binding.rbac.map(({ code }) => <code key={code}>{code}</code>)}</p>}
        {binding.goTarget.map((target) => (
          <code key={target} className="erp-map-method">
            {target.split(/(?<=[./])/u).map((part, index) => (
              <React.Fragment key={index}>{index > 0 && <wbr />}{part}</React.Fragment>
            ))}
          </code>
        ))}
      </section>
      <section>
        <h3>验证依据</h3>
        {Object.entries(levelNames).map(([key, label]) => (
          <div className="erp-map-level" key={key}>
            <span>{key} {label} {key === 'L2' && row?.testCount && row.levels.L2 !== 'unverified' ? `· ${row.verifiedCount}/${row.testCount}` : ''}</span>
            <strong data-signal={row?.levels[key]}>{evidenceLabels[row?.levels[key]] || '未核实'}</strong>
          </div>
        ))}
        <p>前三层只核对登记和绑定。{row?.executionStatus && `原步骤 · ${CHAIN_AUDIT_STATES[row.executionStatus]?.label ?? '未核实'}`}</p>
        <p>{evidence?.batch ? `${evidence.batch} · ${evidence.commit?.slice(0, 12)}` : '未读取批次'}</p>
        {evidence?.message && <p>{evidence.message}</p>}
        {evidence?.baselineDirtyWarning && <p>{evidence.warning}</p>}
      </section>
      <section>
        <h3>版本差异</h3>
        <p>步骤 · {CHAIN_DEFINITION_STATES[row?.definition] || '未核实'}</p>
        <p>整链 · {CHAIN_DEFINITION_STATES[row?.chainDefinition] || '未核实'}</p>
        {row?.changes.length ? row.changes.map((change) => (
          <ChangedSource key={change.file} file={change.file} commit={change.commit} />
        )) : <p>{row?.compared ? '未命中直接实现变更' : '直接实现差异未核实'}</p>}
      </section>
      <section>
        <h3>配置预览 · {evidence?.customerKey || '未读取'}</h3>
        {row?.config.differences.length ? row.config.differences.map(({ key, label, before, after }) => (
          <p key={key}>{label} · {before ?? '未设置'} → {after ?? '未设置'}</p>
        )) : <p>{row?.config.status === 'same' ? '已映射项与默认值相同' : '未映射'}</p>}
      </section>
      {evidence ? <TaskPackage key={text} text={text} /> : <p role="status">正在读取核对依据</p>}
    </div>
  )
}
