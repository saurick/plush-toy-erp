export const customerProcessDraftCheckArgs = [
  'run', '-mod=readonly', './cmd/contract-catalog', '--check-customer-process-draft',
]

export function customerProcessDraftCheckInput(manifest) {
  const { runtimeProcessSelections, approval_settings: approvalSettings } = manifest.compiled_snapshot
  return {
    runtimeProcessSelections,
    approval_settings: approvalSettings,
    candidate: {
      CustomerKey: manifest.customer_key,
      ModuleStates: manifest.module_states.map(({ module_key: ModuleKey, state: State }) => ({ ModuleKey, State })),
      RoleProfiles: manifest.role_profiles.map(({ role_key: RoleKey, disabled: Disabled, revokes: Revokes }) => ({ RoleKey, Disabled, Revokes })),
      AccessEntitlements: manifest.access_entitlements.map(({
        role_key: RoleKey, capability_key: CapabilityKey, scope_type: ScopeType, scope_value: ScopeValue, enabled: Enabled,
      }) => ({ RoleKey, CapabilityKey, ScopeType, ScopeValue, Enabled })),
      WorkPools: manifest.work_pools.map(({ pool_key: PoolKey, module_key: ModuleKey }) => ({ PoolKey, ModuleKey })),
      WorkPoolMemberships: manifest.work_pool_memberships.map(({
        pool_key: PoolKey, role_key: RoleKey, user_id: UserID, strategy: Strategy, priority: Priority, enabled: Enabled,
      }) => ({ PoolKey, RoleKey, UserID, Strategy, Priority, Enabled })),
    },
  }
}
