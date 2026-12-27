export const DOCUMENT_INVENTORY_PATH = 'docs/文档清单.md'

export const RECEIPT_DOCUMENT_TESTS = [
  'web/src/dev-workbench/config/devReceiptConsistency.test.mjs',
  'web/src/dev-workbench/config/devDecisionCatalog.test.mjs',
  'web/src/dev-workbench/config/devModeling.test.mjs',
]

export function isReceiptDocumentInput(file) {
  return file === 'docs/business/warehouse/仓库与品质业务.md' ||
    file === 'server/internal/data/testdata/receipt-gates.json' ||
    file === 'server/internal/biz/workflow_task_catalog.json' ||
    file === 'web/src/common/consts/workflowTaskDiscovery.generated.mjs' ||
    RECEIPT_DOCUMENT_TESTS.includes(file) ||
    /^web\/src\/dev-workbench\/config\/devDecision(?:Definitions|Catalog)\.mjs$/u.test(file) ||
    /^server\/internal\/(?:biz|data)\/(?:quality_inspection|purchase_receipt)(?:_\w+)?\.go$/u.test(file) ||
    /^web\/src\/dev-workbench\/.*\/(?:devModeling|devFulfillmentRelations|devFulfillmentSubflow|devTaskHandling|devTaskSwimlanes|devBpmn|devFlowStateCatalog|devReceiptConsistency|DevReceiptConsistency|DecisionRulesView|TaskSwimlanes)\.(?:mjs|jsx)$/u.test(file)
}

export function listInventoryDocuments(inventory) {
  return Array.from(inventory.matchAll(/^\|[ \t]*`([^`\r\n]+\.md)`[ \t]*\|([^\r\n]*)/gmu), ([, path, use]) => ({
    path,
    bookmark: use.trimStart().startsWith('旧书签入口 · '),
  }))
}

export function listInventoryMarkdownPaths(inventory) {
  return listInventoryDocuments(inventory).map(({ path }) => path)
}

export function isCoreWorkbenchDocumentPath(file) {
  return file === 'docs/README.md' || /^docs\/(?:product|business|architecture|design|engineering|manuals)\//u.test(file)
}

export function readWorkbenchBookmarks(source) {
  const anchors = new Set()
  const rows = source.split(/\r?\n/u).flatMap((line) => {
    const match = /^\|\s*(?:<a id="([\p{L}\p{N}][\p{L}\p{M}\p{N}._:-]*)"><\/a>\s*[^|]*|默认入口)\s*\|\s*\[[^\]]+\]\(([^\s)]+\.md(?:#[^\s)]+)?)\)\s*\|\s*$/u.exec(line)
    if (!match) return []
    const anchor = match[1] || ''
    if (anchors.has(anchor)) throw new Error(`重复的文档书签 ${anchor || '默认入口'}`)
    anchors.add(anchor)
    return [[anchor, match[2]]]
  })
  if (!anchors.has('')) throw new Error('文档书签入口需要明确默认目标')
  return Object.fromEntries(rows)
}

export function isWorkbenchDocumentPath(file) {
  if (['README.md', 'AGENTS.md', 'progress.md', 'tools/plush-erp-mcp/README.md'].includes(file)) return true
  if (!/^(?:config|deployments|docs|scripts|server|web|\.agents\/skills)\/.+\.md$/u.test(file) ||
      /[\\:%?#\u0000]/u.test(file) || file.split('/').slice(1).some((part) => !part || part.startsWith('.'))) {
    return false
  }

  if (/(?:^|\/)(?:raw-source-files|private|assets|output|tmp|node_modules)(?:\/|$)/iu.test(file) ||
      file.endsWith('/甲方反馈记录.md') ||
      file.startsWith('docs/archive/') ||
      /^deployments\/[^/]+\/env\//u.test(file)) {
    return false
  }

  // Deployment evidence is read from its controlled release channel. Only its
  // descriptive README files and templates are part of the document library.
  const evidence = /^deployments\/[^/]+\/evidence\/(.+)$/u.exec(file)?.[1]
  return !evidence || /^(?:[^/]+\/)?(?:README\.md|[^/]+-template\.md)$/u.test(evidence)
}
