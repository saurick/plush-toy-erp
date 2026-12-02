import { Remarkable } from 'remarkable'

const CHOICES_HEADING = '选择表达 / Choosing A View'
const DIRECTORY_HEADING = '正式工作台入口 / Workbench Views'
const CHOICE = /^<a id="visual-form-([a-z][a-z-]*)"><\/a>([^<]+)$/u

// The selection table is the rule source for both readers and the workbench.
function readVisualizationRows(source, heading) {
  const tokens = new Remarkable({ html: true }).parse(source, {})
  const isChapter = (token) => token.type === 'heading_open' && token.hLevel <= 2
  const start = tokens.findIndex(
    (token, index) =>
      isChapter(token) && tokens[index + 1]?.content === heading
  )
  if (start < 0) return []
  const end = tokens.findIndex((token, index) => index > start && isChapter(token))
  const chapter = tokens.slice(start + 3, end < 0 ? tokens.length : end)
  const table = chapter.findIndex((token) => token.type === 'table_open')
  const body = chapter.findIndex((token, index) => index > table && token.type === 'tbody_open')
  const close = chapter.findIndex((token, index) => index > body && token.type === 'tbody_close')
  if (table < 0 || body < 0 || close < 0) return []

  const rows = []
  let cells = []
  for (const token of chapter.slice(body + 1, close)) {
    if (token.type === 'tr_open') cells = []
    if (token.type === 'inline') cells.push(token.content.trim())
    if (token.type === 'tr_close') rows.push(cells)
  }
  return rows
}

export function readVisualizationChoices(source) {
  const choices = []
  for (const cells of readVisualizationRows(source, CHOICES_HEADING)) {
    const [identity, question, forms, rule] = cells
    const match = CHOICE.exec(identity || '')
    if (!match || cells.length !== 4 || !question || !forms || !rule) return []
    const [, value, rawLabel] = match
    const label = rawLabel.trim()
    if (!label || choices.some((item) => item.value === value || item.label === label)) return []
    choices.push({ value, label, question, forms, rule })
  }
  return choices
}

export function readVisualizationEntries(source) {
  return readVisualizationRows(source, DIRECTORY_HEADING).flatMap(([label, destinations, note]) => {
    const links = [...(destinations || '').matchAll(/\[([^\]]+)\]\((\/__dev(?:[/?#][^\s)]*)?)\)/gu)]
      .map(([, name, to]) => ({ name, to }))
    return label && links.length ? [{ label, links, note }] : []
  })
}

export function resolveVisualizationChoice(choices, value) {
  return choices.find((choice) => choice.value === value)
    ?? choices[0]
}

export function resolveVisualizationExample(examples, value) {
  return examples.find((example) => example.value === value)
    ?? examples[0]
}

export function filterVisualizationCatalog(catalog, query) {
  const terms = query.normalize('NFKC').trim().toLowerCase().split(/\s+/u)
    .filter(Boolean)
  if (terms.length === 0) return catalog

  const matches = (text) => {
    const normalized = text.normalize('NFKC').toLowerCase()
    return terms.every((term) => normalized.includes(term))
  }
  return catalog.flatMap((category) => {
    if (matches(category.label)) return [category]

    const exampleText = ({ label, title, purpose, keywords }) => [label, title, purpose, keywords].join(' ')
    const exact = category.examples.filter((example) => matches(exampleText(example)))
    const examples = exact.length > 0 ? exact : category.examples.filter((example) =>
      matches([category.label, category.question, category.prompt, exampleText(example)].join(' '))
    )
    return examples.length > 0 ? [{ ...category, examples }] : []
  })
}
