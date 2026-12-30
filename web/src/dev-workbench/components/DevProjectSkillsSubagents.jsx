import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Switch } from 'antd'
import { ApiOutlined, BranchesOutlined, CheckCircleFilled, ExclamationCircleFilled, LoadingOutlined, ReloadOutlined } from '@ant-design/icons'
import Segmented from '@/common/components/navigation/SlidingSegmented.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { requestWorkbenchJson } from '../config/devWorkbenchRequest.mjs'
import { GEMINI_DELEGATION_API, validDelegation, policySynced, SUBAGENT_MODES, SUBAGENT_POLICY_API, validPolicyPair } from '../config/devSubagentPolicy.mjs'
import { WorkbenchGroups } from './WorkbenchPattern.jsx'
import '../styles/dev-project-skills-subagents.css'

const options = Object.entries(SUBAGENT_MODES).map(([value, label]) => ({ value, label }))
const behavior = { off: '默认单代理', 'on-demand': '按需委派子任务', full: '可拆分任务尽量并行委派' }

function usePolicy(refreshing, endpoint) {
  const gemini = endpoint === GEMINI_DELEGATION_API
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
      const result = await requestWorkbenchJson(fetch, endpoint, {
        signal: controller.signal,
        timeoutMs: 20000,
        ...(!change ? { method: 'GET' } : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': previous.csrfToken },
          body: JSON.stringify(gemini
            ? { enabled: change.enabled, revision: previous.revision }
            : { ...change, local: previous.local.revision, remote: previous.remote?.revision ?? null }),
        }),
      })
      if (!(gemini ? validDelegation(result) : validPolicyPair(result)) || !result.csrfToken) throw new Error('invalid policy')
      if (!controller.signal.aborted) setSnapshot(result)
    } catch (error) {
      if (controller.signal.aborted) return
      setSnapshot(null)
      if (error.status === 409) setProblem('设置已变化或正在保存，请重新读取后再操作。')
      else if (error.status === 403) setProblem('请在本机独立控制台重新读取后操作。')
      else if (gemini) setProblem(change ? '保存结果未知，请重新读取本机设置。' : '无法读取调用设置，请检查本机安装。')
      else setProblem(change ? '保存结果未知，请重新读取 Mac 和 SSH 设置。' : '无法读取子代理设置，请检查本机安装后重新读取。')
    } finally {
      if (active.current === controller) {
        active.current = null
        setBusy('')
      }
    }
  }, [endpoint, gemini])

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

  return { busy, snapshot, problem, request }
}

function GeminiDelegation({ refreshing }) {
  const { busy, snapshot, problem, request } = usePolicy(refreshing, GEMINI_DELEGATION_API)
  return (
    <section className="erp-dev-subagents" aria-label="Gemini 调用设置" aria-busy={Boolean(busy)}>
      <div className="erp-dev-subagents__main">
        <span className="erp-dev-subagents__mark"><ApiOutlined /></span>
        <div className="erp-dev-subagents__line">
          <h2>Gemini 调用 Codex</h2>
          {snapshot && (
            <Switch
              aria-label="Gemini 调用 Codex"
              aria-describedby="gemini-delegation-behavior"
              checkedChildren="允许"
              unCheckedChildren="关闭"
              checked={snapshot.enabled}
              loading={busy === 'set'}
              disabled={Boolean(busy)}
              onChange={(enabled) => request(snapshot, { action: 'set', enabled })}
            />
          )}
          <span id="gemini-delegation-behavior" aria-live="polite">
            {snapshot
              ? (snapshot.enabled ? '有额度时委派' : '改用 Helium 或 Neon')
              : problem || '正在读取本机设置…'}
          </span>
        </div>
      </div>
      <div className="erp-dev-subagents__result">
        {problem
          ? <ToolbarButton size="small" icon={<ReloadOutlined />} onClick={() => request()}>重新读取设置</ToolbarButton>
          : <span>仅本机 · 原任务继续</span>}
      </div>
    </section>
  )
}

function CodexSubagents({ refreshing }) {
  const { busy, snapshot, problem, request } = usePolicy(refreshing, SUBAGENT_POLICY_API)
  const local = snapshot?.local
  const remote = snapshot?.remote
  const synced = snapshot && policySynced(snapshot)
  const retrying = busy === 'retry'
  return (
    <section className="erp-dev-subagents" aria-label="Codex 子代理全局设置" aria-busy={Boolean(busy)}>
      <div className="erp-dev-subagents__main">
        <span className="erp-dev-subagents__mark"><BranchesOutlined /></span>
        <div className="erp-dev-subagents__line">
          <h2>Codex 子代理</h2>
          {local && (
            <Segmented
              aria-label="Codex 子代理模式"
              aria-describedby="subagent-behavior"
              options={options}
              value={local.mode}
              disabled={Boolean(busy)}
              onChange={(mode) => request(snapshot, { action: 'set', mode })}
            />
          )}
          <span id="subagent-behavior">
            {local ? behavior[local.mode] : problem || '正在读取 Mac 和 SSH 设置…'}
            {local?.day && ' · 仅限今天'}
          </span>
        </div>
      </div>
      <div className="erp-dev-subagents__result" aria-live="polite">
        {problem && <ToolbarButton size="small" icon={<ReloadOutlined />} onClick={() => request()}>重新读取设置</ToolbarButton>}
        {local && (
          <>
            <span>
              {busy && !retrying
                ? <><LoadingOutlined />Mac {busy === 'set' ? '保存中' : '读取中'}</>
                : <><CheckCircleFilled />Mac {SUBAGENT_MODES[local.mode]}</>}
            </span>
            <span data-warning={!busy && !synced}>
              {busy
                ? <><LoadingOutlined />SSH {busy === 'read' ? '读取中' : '同步中'}</>
                : <>{synced ? <CheckCircleFilled /> : <ExclamationCircleFilled />}SSH {remote ? SUBAGENT_MODES[remote.mode] : '未核实'}</>}
            </span>
          </>
        )}
      </div>
      {snapshot && !synced && (
        <div role="alert" className="erp-dev-subagents__error">
          <span>{remote ? 'Mac 和 SSH 设置或有效期不一致。' : '未能确认 SSH 设置。'}重试将以 Mac 当前设置同步到 SSH。</span>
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

export default function DevProjectSkillsSubagents({ refreshing }) {
  return (
    <WorkbenchGroups className="erp-dev-agent-settings" role="group" aria-label="委派设置">
      <CodexSubagents refreshing={refreshing} />
      <GeminiDelegation refreshing={refreshing} />
    </WorkbenchGroups>
  )
}
