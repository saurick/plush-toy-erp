// Stylelint 与提交前图形检查共用。只管图形节点和轨道，普通表单与容器断点不受影响。
const marker = /^data-(?:map-(?:node|branch|level|active)|graph-node|mermaid-node-id|design-node|stage-card|station)$/u
const geometry = /^(?:(?:min-|max-)?(?:width|height|inline-size|block-size)|padding(?:-.+)?|margin(?:-.+)?|border(?:-width)?|border-(?:inline|block|top|right|bottom|left)(?:-start|-end)?(?:-width)?|font(?:-size|-weight)?|line-height|transform|translate|scale|inset(?:-.+)?|top|left|bottom|right|grid(?:-.+)?|(?:row-|column-)?gap)$/u

export function selectionLayoutChanges(rule, selectors) {
  const conditional = selectors.nodes.some((selector) => {
    let node = false
    let selected = false
    let dependsOnBranch = false
    let decoration = false
    selector.walkClasses(({ value }) => {
      if (/^erp-.*__(?:node|graph|station)$/u.test(value)) node = true
    })
    selector.walkAttributes(({ attribute }) => {
      if (marker.test(attribute)) node = true
      if (/^(?:aria-(?:pressed|selected|expanded)|data-(?:selected|map-active|connection-focus))$/u.test(attribute)) selected = true
    })
    selector.walkPseudos((pseudo) => {
      if (/^::?(?:after|before)$/u.test(pseudo.value)) decoration = true
      if (pseudo.value === ':has') pseudo.walkAttributes(({ attribute }) => {
        if (marker.test(attribute)) dependsOnBranch = true
      })
    })
    return !decoration && (dependsOnBranch || (node && selected))
  })
  return conditional ? rule.nodes.filter((decl) => decl.type === 'decl' && geometry.test(decl.prop.toLowerCase())) : []
}
