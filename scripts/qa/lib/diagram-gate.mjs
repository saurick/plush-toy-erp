import { lstatSync, readFileSync } from 'node:fs'
import path from 'node:path'

export const DIAGRAM_TEST = 'web/scripts/style-l1/diagramGeometry.test.mjs'

// 按路径选中新增、删除和改名两端，不能依赖改动后的文件仍保留绘图组件名。
export function isDiagramInput(file, root) {
  if (/^web\/src\/(?:common|erp|dev-workbench)\/.*\.[jt]sx$/u.test(file)) return true
  if (/^web\/src\/(?:dev-workbench\/|common\/components\/diagram\/|.*[Dd]iagram).*\.(?:js|mjs|ts|css|scss|sass)$/u.test(file)) return true
  if (/^web\/src\/common\/.*\.(?:css|scss|sass)$/u.test(file)) return true
  if (/^web\/scripts\/(?:styleL1\.mjs|style-l1\/.*\.mjs)$/u.test(file)) return true
  if (/^scripts\/(?:git-hooks\/pre-commit\.sh|qa\/(?:lib\/diagram-gate|affected)\.mjs)$/u.test(file)) return true
  if (file === 'scripts/qa/ci-diagram.sh') return true
  if (!file.endsWith('.md')) return false
  const target = path.join(root, file)
  return lstatSync(target, { throwIfNoEntry: false })?.isFile() && /^\s*(?:`{3,}|~{3,})\s*(?:mermaid|erp-diagram)\b/mu.test(readFileSync(target, 'utf8'))
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  if (process.argv.slice(2).some((file) => isDiagramInput(file, process.cwd()))) process.stdout.write(DIAGRAM_TEST)
}
