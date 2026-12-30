export const SUBAGENT_POLICY_API = '/__dev/api/codex-subagents'

export const GEMINI_DELEGATION_API = '/__dev/api/gemini-codex-delegation'

export function validDelegation(value) {
  return isPolicyRevision(value?.revision) && typeof value.enabled === 'boolean'
}

export function isPolicyRevision(value) {
  return typeof value === 'string' && /^[a-f0-9]{32}$/u.test(value)
}

export const SUBAGENT_MODES = Object.freeze({ off: '关闭', 'on-demand': '按需', full: '火力全开' })

export function isSubagentMode(mode) {
  return typeof mode === 'string' && Object.hasOwn(SUBAGENT_MODES, mode)
}

function validState(state) {
  return validDelegation(state) && isSubagentMode(state.mode) && state.enabled === (state.mode !== 'off') &&
    (state.day === null || (state.mode === 'on-demand' && typeof state.day === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(state.day)))
}

export function validPolicyPair(value) {
  return validState(value?.local) && (value.remote === null || validState(value.remote))
}

export function policySynced({ local, remote }) {
  return remote !== null && local.mode === remote.mode && local.day === remote.day
}
