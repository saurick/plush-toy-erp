// The existing combined identity is the supplier of both materials and processing.
export function supplierRoles(type) {
  if (type === 'mixed') return ['material', 'outsourcing']
  return type ? [type] : []
}

export function supplierTypeForRoles(roles = []) {
  if (roles.length === 2 && roles.includes('material') && roles.includes('outsourcing')) return 'mixed'
  return roles[0] || undefined
}

export function supplierTypesForFilter(type) {
  return ['material', 'outsourcing'].includes(type) ? [type, 'mixed'] : [type]
}
