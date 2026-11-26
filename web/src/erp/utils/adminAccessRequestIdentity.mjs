function sortedIdentityStrings(values = [], mapValue = (value) => value) {
  if (!Array.isArray(values)) return []
  return values
    .map(mapValue)
    .map((value) => String(value || '').trim())
    .filter(Boolean)
    .sort()
}

export function adminAccessRequestIdentity(adminProfile = {}) {
  const session =
    adminProfile?.effective_session &&
    typeof adminProfile.effective_session === 'object'
      ? adminProfile.effective_session
      : {}
  return JSON.stringify([
    Number(adminProfile?.id || 0),
    adminProfile?.is_super_admin === true,
    sortedIdentityStrings(
      adminProfile?.roles,
      (role) => role?.role_key || role?.key || ''
    ),
    sortedIdentityStrings(adminProfile?.permissions),
    String(session?.customer?.key || session?.customer_key || '').trim(),
    String(session?.config_revision || session?.configRevision || '').trim(),
    String(session?.config_hash || session?.configHash || '').trim(),
    sortedIdentityStrings(session?.actions),
    sortedIdentityStrings(session?.roles),
  ])
}
