import database from '../../../../server/docs/database/table-catalog.json' with { type: 'json' }

const tableByName = new Map(database.tables.map((table) => [table.name, table]))
const domainFiles = new Map(database.domains.map(({ key, file }) => [key, file]))

export function databaseDictionaryTable(name) {
  const table = tableByName.get(name)
  const file = domainFiles.get(table?.domain)
  if (!file) throw new Error(`Missing database dictionary table for ${name}`)
  return { ...table, document: `server/docs/database/${file}`, anchor: `table-${name.replaceAll('_', '-')}` }
}

function documentedTableSection(source, table) {
  const marker = `<a id="${table.anchor}"></a>`
  const index = source.indexOf(marker)
  return index < 0 ? '' : source.slice(index + marker.length).split('\n<a id="table-', 1)[0]
}

export function readDocumentedTableFields(source, table) {
  const section = documentedTableSection(source, table)
  const columns = section.split('\n### 字段\n')[1]?.split('\n### ', 1)[0] || ''
  const fields = [...columns.matchAll(/^\| `([a-z_]+)` \| `([^`]+)` \| `([^`]+)` \| (非空|可空) \| (.*?) \| (.*?) \|$/gmu)]
    .map(([, name, postgresType, entType, state, attributes, description]) => ({
      name,
postgresType,
entType,
nullable: state === '可空',
primary: attributes.includes('主键'),
      description: description === '—' ? '' : description.replaceAll('`', ''),
    }))
  return fields.length ? fields : null
}

export function readDocumentedForeignKeys(source, table) {
  const section = documentedTableSection(source, table)
  const [columns, afterColumns] = section.split('\n### 外键\n')
  if (afterColumns === undefined) return null
  const keys = afterColumns.split('\n### ', 1)[0]
  const nullable = new Map([...columns.matchAll(/^\| `([a-z_]+)` \| `[^`]+` \| `[^`]+` \| (非空|可空) \|/gmu)]
    .map(([, column, state]) => [column, state === '可空']))
  const indexes = section.split('\n### 索引\n')[1]?.split('\n### ', 1)[0] || ''
  const unique = new Set([...indexes.matchAll(/^\| `[^`]+` \| 是 \| `([a-z_]+)` \| — \|/gmu)]
    .map(([, column]) => column))
  const foreignKeys = [...keys.matchAll(/^\| `[^`]+` \| `([a-z_]+)` \| \[`public\.([a-z_]+)`\]/gmu)]
    .map(([, column, parent]) => ({ column, parent, nullable: nullable.get(column), unique: unique.has(column) }))
  if ((foreignKeys.length === 0 && !keys.includes('无外键')) || foreignKeys.some((key) => key.nullable === undefined)) return null
  return foreignKeys
}
