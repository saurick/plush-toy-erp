import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Switch } from 'antd'
import { BranchesOutlined, CheckCircleFilled, ExclamationCircleFilled, LoadingOutlined, ReloadOutlined } from '@ant-design/icons'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { requestWorkbenchJson } from '../config/devWorkbenchRequest.mjs'
import { policySynced, SUBAGENT_POLICY_API, validPolicyPair } from '../config/devSubagentPolicy.mjs'
import '../styles/dev-project-skills-subagents.css'

const label = (state) => state.enabled ? '全开' : '全关'

export default function DevProjectSkillsSubagents({ refreshing }) {
  const [snapshot, setSnapshot] = useState(null)
  const [busy, setBusy] = useState('read')
  const [problem, setProblem] = useState('')
  const active = useRef(null)
  const request = useCallback(async (previous, change) => {
    // A refresh must not supersede a write. Never replay an uncertain write.
    if (active.current) {
      if (active.current.writing || change) return
      active.current.abort()
    }
    const controller = new AbortController()
    controller.writing = Boolean(change)
    active.current = controller
    setBusy(change?.action || 'read')
    setProblem('')
    try {
      const result = await requestWorkbenchJson(fetch, SUBAGENT_POLICY_API, {
        signal: controller.signal,
        timeoutMs: 20000,
        ...(!change ? { method: 'GET' } : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': previous.csrfToken },
          body: JSON.stringify({ ...change, local: previous.local.revision, remote: previous.remote?.revision ?? null }),
        }),
      })
      if (!validPolicyPair(result) || !result.csrfToken) throw new Error('invalid policy')
      if (!controller.signal.aborted) setSnapshot(result)
    } catch (error) {
      if (controller.signal.aborted) return
      setSnapshot(null)
      if (error.status === 409) setProblem('设置已变化或正在保存，请重新读取后再操作。')
      else if (error.status === 403) setProblem('请在本机独立控制台重新读取后操作。')
      else setProblem(change ? '保存结果未知，请重新读取两端设置。' : '无法读取子代理设置，请检查本机安装后重新读取。')
    } finally {
      if (active.current === controller) {
        active.current = null
        setBusy('')
      }
    }
  }, [])

  useEffect(() => () => {
    active.current?.abort()
    active.current = null
  }, [])
  useEffect(() => {
    if (!refreshing) request()
  }, [refreshing, request])

  const local = snapshot?.local
  const remote = snapshot?.remote
  const deadline = local?.day || remote?.day
  useEffect(() => {
    const refresh = () => request()
    window.addEventListener('focus', refresh)
    // Expiry is computed by the helper. This one-shot read only refreshes an open tab.
    const delay = deadline ? Date.parse(`${deadline}T00:00:00+08:00`) + 86400000 - Date.now() : 0
    const timer = delay > 0 ? setTimeout(refresh, delay + 500) : undefined
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [deadline, request])

  const synced = snapshot && policySynced(snapshot)
  const retrying = busy === 'retry'
  return (
    <section className="erp-dev-subagents" aria-label="Codex 子代理全局设置" aria-busy={Boolean(busy)}>
      <div className="erp-dev-subagents__main">
        <span className="erp-dev-subagents__mark"><BranchesOutlined /></span>
        <div className="erp-dev-subagents__choice">
          <div className="erp-dev-subagents__line">
            <h2>Codex 子代理</h2>
            {local && (
              <Switch
                aria-label="Codex 自动委派子代理"
                aria-describedby="subagent-behavior"
                checkedChildren="全开"
                unCheckedChildren="全关"
                checked={local.enabled}
                loading={busy === 'set'}
                disabled={Boolean(busy)}
                onChange={(enabled) => request(snapshot, { action: 'set', enabled })}
              />
            )}
            <span id="subagent-behavior">{local
              ? local.enabled ? '自动并行，任务充足时用满可用并发' : '默认单代理，仅在明确要求时委派'
              : problem || '正在读取两端设置…'}
            </span>
          </div>
          <div className="erp-dev-subagents__hint">
            全局设置 · {local?.day ? '仅限今天（北京时间），手动切换后长期有效。' : ''}新会话采用，已有会话可能沿用原设置。
          </div>
        </div>
      </div>
      <div className="erp-dev-subagents__result" aria-live="polite">
        {problem && <ToolbarButton size="small" icon={<ReloadOutlined />} onClick={() => request()}>重新读取设置</ToolbarButton>}
        {local && (
          <>
            <span>
              {busy && !retrying
                ? <><LoadingOutlined />Mac {busy === 'set' ? '保存中' : '读取中'}</>
                : <><CheckCircleFilled />Mac {label(local)}</>}
            </span>
            <span data-warning={!busy && !synced}>
              {busy
                ? <><LoadingOutlined />SSH {busy === 'read' ? '读取中' : '同步中'}</>
                : <>{synced ? <CheckCircleFilled /> : <ExclamationCircleFilled />}SSH {remote ? label(remote) : '未核实'}</>}
            </span>
          </>
        )}
      </div>
      {snapshot && !synced && (
        <div role="alert" className="erp-dev-subagents__error">
          <span>{remote ? '两端设置或有效期不一致。' : '未能确认 SSH 设置。'}重试将以 Mac 当前设置同步到 SSH。</span>
          <ToolbarButton
            size="small"
            icon={<ReloadOutlined />}
            loading={retrying}
            disabled={Boolean(busy)}
            onClick={() => request(snapshot, { action: 'retry' })}
          >
            重试同步
          </ToolbarButton>
        </div>
      )}
    </section>
  )
}
