export const customerProcessDraftCheckArgs = [
  'run', '-mod=readonly', './cmd/contract-catalog', '--check-customer-process-draft',
]

export function customerProcessDraftCheckInput(manifest) {
  const { runtimeProcessSelections, approval_settings: approvalSettings } = manifest.compiled_snapshot
  return {
    runtimeProcessSelections,
    approval_settings: approvalSettings,
    module_states: manifest.module_states.map(({ module_key: key, state }) => ({ module_key: key, state })),
  }
}
