import React from 'react'
import {
  ApartmentOutlined,
  MenuFoldOutlined,
} from '@ant-design/icons'
import { Button } from 'antd'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import SearchInput from '@/common/components/SearchInput'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import Directory, {
  DirectoryGroup,
  DirectoryItem,
} from '@/common/components/navigation/Directory.jsx'
import {
  DEV_PROJECT_GRAPH_EXAMPLES,
  DEV_PROJECT_GRAPH_GROUPS,
  DEV_PROJECT_GRAPH_MODELS,
  DEV_PROJECT_GRAPH_TOPIC_GROUPS,
} from '../config/devRelationshipPerspectives.mjs'

const catalogOptions = [
  { value: 'topics', label: '按项目主题' },
  { value: 'models', label: '按图模型' },
]

export default function DevRelationshipCatalog({
  modelCatalog,
  selected,
  query,
  setQuery,
  onModeChange,
  onSelect,
  catalogId,
  onHide,
  searchRef,
}) {
  const groups = modelCatalog
    ? DEV_PROJECT_GRAPH_GROUPS
    : DEV_PROJECT_GRAPH_TOPIC_GROUPS
  const currentKey = modelCatalog ? selected.modelKey : selected.exampleKey
  const items = (group) => (modelCatalog ? group.models : group.examples)
  const keyword = query.trim().toLowerCase()
  const visible = groups
    .map((group) => ({
      ...group,
      hits: items(group)
        .map((key) => {
          const entry = (
            modelCatalog ? DEV_PROJECT_GRAPH_MODELS : DEV_PROJECT_GRAPH_EXAMPLES
          )[key]
          const examples = modelCatalog
            ? entry.examples
                .map((example) => DEV_PROJECT_GRAPH_EXAMPLES[example].name)
                .join(' ')
            : ''
          return {
            key,
            name: entry.name,
            searchable:
              `${group.label} ${entry.name} ${examples}`.toLowerCase(),
          }
        })
        .filter(({ searchable }) => searchable.includes(keyword)),
    }))
    .filter(({ hits }) => hits.length)
  const count = visible.reduce((sum, { hits }) => sum + hits.length, 0)

  return (
    <Directory
      className="erp-dev-relations__catalog erp-directory-list"
      id={catalogId}
      scopeKey={modelCatalog}
      collapsible={!keyword}
      aria-label={modelCatalog ? '图模型分类' : '项目关系主题'}
      title={
        <strong>
          <ApartmentOutlined aria-hidden="true" /> 关系图目录
        </strong>
      }
      actions={onHide ? (
        <Button
          type="text"
          size="small"
          icon={<MenuFoldOutlined />}
          aria-label="关闭关系图目录"
          onClick={onHide}
        />
      ) : null}
    >
      <div className="erp-dev-relations__catalog-inputs">
        <FilterChipGroup
          aria-label="关系图目录方式"
          value={modelCatalog ? 'models' : 'topics'}
          options={catalogOptions}
          onChange={onModeChange}
        />
        <SearchInput
          ref={searchRef}
          aria-label="搜索关系图目录"
          placeholder="搜索目录"
          maxLength={90}
          allowClear
          value={query}
          onFilter={setQuery}
        />
      </div>
      <div className="erp-dev-relations__catalog-meta">
        <span role="status">
          {modelCatalog ? '图模型' : '项目专题'} · {count}
        </span>
      </div>
      {visible.map(({ label, hits }) => (
        <DirectoryGroup
          key={label}
          label={<strong>{label}</strong>}
        >
          {hits.map(({ key, name }) => (
            <DirectoryItem
              key={key}
              aria-current={currentKey === key ? 'true' : undefined}
              onClick={() => onSelect(key, modelCatalog)}
            >
              <span>{name}</span>
            </DirectoryItem>
          ))}
        </DirectoryGroup>
      ))}
      {!count ? (
        <div className="erp-dev-relations__catalog-empty">
          没有匹配的目录项。
          <ToolbarButton
            size="small"
            onClick={() => {
              setQuery('')
              searchRef.current?.focus()
            }}
          >
            清空搜索
          </ToolbarButton>
        </div>
      ) : null}
    </Directory>
  )
}
