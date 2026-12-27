import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { fileURLToPath } from 'node:url'
import { findBrokenLocalMarkdownLinks } from '../qa/lib/markdown-links.mjs'
import { DOCUMENT_INVENTORY_PATH, RECEIPT_DOCUMENT_TESTS, isReceiptDocumentInput, isWorkbenchDocumentPath, listInventoryDocuments } from './workbench-documents.mjs'
import { SYNC_RECEIPT, createDocumentInspector, documentReviews, generatorFingerprint, isRegular, readVerification } from './document-sync.mjs'

const root = path.resolve(import.meta.dirname, '../..')
const databaseInput = /^server\/(?:docs\/database\/|cmd\/schema-doc\/|internal\/data\/model\/(?:schema|ent\/migrate)\/|go\.(?:mod|sum)$)/u

export function inspectLibrary(directory, verification = null) {
  const inventoryFile = path.join(directory, DOCUMENT_INVENTORY_PATH)
  if (!isRegular(inventoryFile)) throw new Error('文档清单缺失或路径异常')
  const inventory = readFileSync(inventoryFile, 'utf8')
  const documents = listInventoryDocuments(inventory).filter((item) => isWorkbenchDocumentPath(item.path))
  const approved = new Set(documents.map((item) => item.path))
  const inspect = createDocumentInspector({ root: directory, approved, verification })
  const entries = documents.filter(({ bookmark }) => !bookmark).map(({ path: file }) => {
    const absolute = path.join(directory, file)
    if (!isRegular(absolute)) throw new Error('文档缺失或路径异常 ' + file)
    const source = readFileSync(absolute, 'utf8')
    return { file, ...inspect(file, source) }
  })
  for (const file of Object.keys(documentReviews)) {
    if (!entries.some((entry) => entry.file === file)) throw new Error('复核章节所属文档未登记 ' + file)
  }
  return entries
}

function verifyGenerators(record) {
  const receipt = { format: 'plush.document-sync.v1' }
  const destination = path.join(root, SYNC_RECEIPT)
  const results = {}
  for (const [group, executable, args, cwd] of [
    ['api', process.execPath, ['scripts/gen-public-contracts.mjs', '--check'], root],
    ['dictionary', 'go', ['run', './cmd/schema-doc', '--check'], path.join(root, 'server')],
  ]) {
    let before
    try {
      before = generatorFingerprint(root, group)
      execFileSync(executable, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], timeout: 135000 })
      if (!before || !isDeepStrictEqual(before, generatorFingerprint(root, group))) throw new Error('核对期间来源有变化或不完整')
      receipt[group] = { ...before, status: 'passed' }
      results[group] = 'passed'
    } catch (error) {
      console.error(error.stderr?.toString().trim() || error.message)
      if (error.status === 1 && before && isDeepStrictEqual(before, generatorFingerprint(root, group))) {
        receipt[group] = { ...before, status: 'failed' }
      }
      results[group] = receipt[group] ? 'failed' : 'unverified'
      process.exitCode = 1
    }
  }
  // 失败时也替换上次结果，防止页面沿用无法证实的通过状态。
  if (record) {
    let parent = root
    for (const part of path.dirname(SYNC_RECEIPT).split('/')) {
      parent = path.join(parent, part)
      if (!existsSync(parent)) mkdirSync(parent)
      if (realpathSync(parent) !== parent) throw new Error('核对结果目录路径异常')
    }
    const temp = destination + '.' + process.pid
    writeFileSync(temp, JSON.stringify(receipt) + '\n', { flag: 'wx' })
    renameSync(temp, destination)
  }
  return { results, receipt }
}

function run(args) {
  const index = args[0] === '--index'
  if (!index && args.some((arg) => !['--json', '--verify', '--check'].includes(arg))) {
    throw new Error('文档核对支持 --check、--json 和 --verify')
  }
  // 接口合同由 pre-commit 在同一份暂存快照上按正式触发条件核对。
  if (index && args.slice(1).some((file) => databaseInput.test(file))) {
    execFileSync('go', ['run', './cmd/schema-doc', '--check'], { cwd: path.join(root, 'server'), stdio: ['ignore', 2, 2], timeout: 120000 })
  }
  const verification = !index && (args.includes('--verify') || args.includes('--check')) ? verifyGenerators(args.includes('--verify')) : null
  const entries = inspectLibrary(root, index ? null : verification?.receipt ?? readVerification(root))
  const generators = verification?.results ?? null
  const blocked = entries.filter((item) => item.state === 'blocked')
  const review = entries.filter((item) => item.state === 'review')
  // 删除代码或移动目录也要查到文档里的引用，不能只看发生编辑的 Markdown。
  const broken = findBrokenLocalMarkdownLinks({ rootDir: root, sourceFiles: entries.map((item) => item.file) })
  if (blocked.length || broken.length) process.exitCode = 1
  if (!index && args.includes('--json')) {
    console.log(JSON.stringify({ format: 'plush.document-check.v1', generators, entries, broken }, null, 2))
    return
  }
  for (const problem of broken) console.error('[文档核对] 引用失效', problem)
  for (const row of blocked) console.error('[文档核对] 需要修正', row.file, row.reason, row.missing || '')
  for (const row of review) console.warn('[文档核对] 待复核', row.file, row.heading || row.reason)
  console.error('[文档核对] 正文 %d 篇，需修正 %d 篇，待复核 %d 篇。未绑定的说明不推断为最新。', entries.length, blocked.length, review.length)
  // 暂存入口用标准输出传递需加载 Web 依赖的测试路径，诊断不参与选测。
  if (index && args.slice(1).some(isReceiptDocumentInput)) process.stdout.write(RECEIPT_DOCUMENT_TESTS.join('\n'))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    run(process.argv.slice(2))
  } catch (error) {
    console.error('[文档核对] 未完成', error.message)
    process.exitCode = 1
  }
}
