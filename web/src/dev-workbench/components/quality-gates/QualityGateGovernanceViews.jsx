import React, { useState } from 'react'
import {
  Button,
  Descriptions,
  Grid,
  List,
  Spin,
  Space,
  Tag,
  Typography,
} from 'antd'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import Table from '@/common/components/table/AppTable'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import SearchInput from '@/common/components/SearchInput'
import { WorkbenchEmpty, WorkbenchNotice, WorkbenchSection, WorkbenchToolbar } from '../WorkbenchPattern.jsx'
import { RULE_FILTERS, formatQualityGateDuration } from '../../config/devQualityGates.mjs'
import {
  GOVERNANCE_FILTER_OPTIONS,
  GAP_RANGE_OPTIONS,
  GAP_RISK_OPTIONS,
  COVERAGE_STATUS,
} from '../../config/qualityGatePresentation.mjs'
import { QualityGateCoverageMatrix } from './QualityGateEvidenceCharts.jsx'

const { Paragraph, Text, Title } = Typography

const profiles = { full: '完整', strict: '严格' }

function renderGovernanceEvidence(row, catalog) {
  return (
    <Descriptions
      size="small"
      column={1}
      bordered
      items={[
      { key: 'prevents', label: '防范风险', children: row.prevents },
      { key: 'trigger', label: '触发时机', children: row.trigger },
      { key: 'profiles', label: '适用范围', children: row.profiles.map((key) => profiles[key] || key).join('、') },
      ...(catalog ? [] : [
        { key: 'duration', label: '耗时中位数', children: formatQualityGateDuration(row.statistics?.medianDurationMs) },
        { key: 'advice', label: '调整建议', children: row.advice },
      ]),
      { key: 'blocks', label: '失败影响', children: row.blocks },
      ...(row.statistics?.enoughSamples ? [{ key: 'slower', label: '较慢运行参考', children: formatQualityGateDuration(row.statistics.slowerDurationMs) }] : []),
      { key: 'relationship', label: '与其他门禁关系', children: row.relationship },
      { key: 'exit-condition', label: '调整条件', children: row.exitCondition },
    ]}
    />
  )
}

export function GovernanceFilters({ catalog = false, values, onSearch, onFilter }) {
  const narrow = !Grid.useBreakpoint().md
  return (
    <WorkbenchToolbar
      className="erp-dev-quality-view-tools"
      tools={narrow ? null : <Space size={12}><Text type="secondary">● 纳入检查</Text><Text type="secondary">— 不适用</Text></Space>}
    >
      <div className="erp-dev-quality-view-search">
        <SearchInput
          allowClear
          value={values.q || ''}
          placeholder="搜索门禁或风险"
          searchHint="搜索门禁名称或风险"
          onSearch={onSearch}
        />
      </div>
      <FilterChipGroup
        aria-label="门禁范围"
        options={catalog ? RULE_FILTERS : GOVERNANCE_FILTER_OPTIONS}
        value={values.filter}
        onChange={onFilter}
      />
    </WorkbenchToolbar>
  )
}

export function GovernanceView({
  catalog = false,
  data,
  loading,
  error,
  values,
  onSearch,
  onFilter,
  onRetry,
}) {
  const narrow = !Grid.useBreakpoint().md
  const [selectedKey, setSelectedKey] = useState(null)
  const selected = data?.rows.find(({ key }) => key === selectedKey)
  const stale = Boolean(data && (loading || error))
  const columns = [
    {
      align: 'left',
      title: '门禁',
      dataIndex: 'label',
      key: 'label',
      width: narrow ? undefined : 144,
      render: (label, row) => (
        <>
          <span>{label}</span>
          {narrow && catalog ? <div>{row.prevents}<br />触发时机 · {row.trigger}<br />失败影响 · {row.blocks}</div> : null}
          {narrow && !catalog ? <div><Text type="secondary">{row.profiles.map((key) => profiles[key] || key).join(' · ')}</Text></div> : null}
        </>
      ),
    },
    {
      align: 'left',
      title: '防范风险',
      dataIndex: 'prevents',
      key: 'prevents',
      width: 220,
    },
    {
      align: 'left',
      title: '触发时机',
      dataIndex: 'trigger',
      key: 'trigger',
      width: 200,
    },
    ...Object.entries(profiles).map(([key, label]) => ({
      key,
      title: label,
      align: 'center',
      width: 64,
      render: (_, row) => {
        const included = row.profiles.includes(key)
        const title = `${label}门禁${included ? '包含' : '不包含'}此项`
        return <span className="erp-dev-quality-profile" data-included={included} role="img" aria-label={title} title={title}>{included ? '●' : '—'}</span>
      },
    })),
    catalog ? {
      title: '失败影响',
      key: 'result',
      dataIndex: 'blocks',
      width: 190,
    } : {
      title: '当前证据',
      key: 'result',
      width: 110,
      render: (_, row) => (
        <Tag color={stale ? 'default' : row.current ? 'success' : 'warning'}>
          {stale ? '上次读取 · 待核对' : row.current
            ? '当前有效'
            : row.recentResult === 'missing'
              ? '缺回执'
              : '待复验'}
        </Tag>
      ),
    },
  ]

  return (
    <WorkbenchSection flat className="erp-dev-quality-governance-view" aria-label="门禁目录结果">
      {loading && data ? <WorkbenchNotice tone="loading" title="正在刷新；以下为上次读取的门禁目录。" /> : null}
      {error ? <WorkbenchNotice tone="error" title="门禁目录读取失败" description={data ? '以下为上次读取，当前状态尚未核实。' : error} action={<Button onClick={onRetry}>重新读取</Button>} /> : null}
      <Table
        aria-label="门禁目录"
        rowKey="key"
        onRow={(row) => ({
          ...recordRowAction(() => setSelectedKey(row.key)),
          'aria-expanded': selected === row,
        })}
        size="small"
        loading={loading && !data}
        pagination={false}
        dataSource={data?.rows || []}
        columns={narrow ? columns.filter(({ key }) => key === 'label' || (catalog ? key in profiles : key === 'result')) : columns}
        scroll={narrow ? undefined : { x: catalog ? 880 : 738 }}
        locale={{
          emptyText:
            loading || error ? (
              '尚未取得门禁目录'
            ) : (
              <WorkbenchEmpty
                className="erp-dev-quality-empty"
                title={data?.changedCount === 0 && values.filter === 'relevant' && !values.q
                  ? '当前没有待核对的改动' : '当前筛选下没有相关门禁'}
                action={values.filter !== 'all' || values.q ? (
                  <ToolbarButton onClick={() => values.q ? onSearch('') : onFilter('all')}>
                    {values.q ? '清除搜索' : '查看全部门禁'}
                  </ToolbarButton>
                ) : null}
              />
            ),
        }}
      />
      <AppPanel key={selected?.key} title={selected?.label || '门禁证据'} width={760} open={Boolean(selected)} onClose={() => setSelectedKey(null)} destroyOnHidden>
        {selected ? renderGovernanceEvidence(selected, catalog) : null}
      </AppPanel>

      {data?.complexity?.length ? (
        <section className="erp-dev-quality-complexity">
          <h3>
            门禁调整建议 · {data.complexity.length} 项
            <Text className="erp-dev-quality-complexity__signals" type="secondary">{[...new Set(data.complexity.map((item) => item.signal))].join('、')}</Text>
          </h3>
          <List
            dataSource={data.complexity}
            renderItem={(item) => (
              <List.Item>
                <List.Item.Meta
                  title={
                    <Space wrap>
                      <Text strong>{item.signal}</Text>
                      <Tag
                        color={
                          item.severity === 'success'
                            ? 'success'
                            : item.severity === 'warning'
                              ? 'warning'
                              : 'default'
                        }
                      >
                        {item.recommendation}
                      </Tag>
                    </Space>
                  }
                  description={item.detail}
                />
              </List.Item>
            )}
          />
        </section>
      ) : null}
    </WorkbenchSection>
  )
}

export function GapsView({ selectedKey, gateKey, onSelect, tools, data, loading, error, values, onRange, onRisk, onRetry }) {
  const stale = Boolean(data && (loading || error))
  const categories = data?.categories || []
  const category = categories.find((item) => item.key === selectedKey) ||
    categories.find((item) => item.highRisk && item.missing.length) || categories[0]
  const gate = category && category.key === selectedKey && category.gateResults.find((item) => item.gateKey === gateKey)
  const related = gate ? categories.filter((item) => item.gateResults.some((itemGate) => itemGate.gateKey === gate.gateKey)) : []
  const noChanges = data?.changedCount === 0
  const emptyTitle = noChanges
    ? values.range === 'staged'
      ? '当前没有已暂存改动'
      : '当前没有待核对的改动'
    : values.risk === 'high'
      ? '当前筛选下没有高风险匹配项'
      : '当前改动没有匹配门禁'
  return (
    <WorkbenchSection flat className="erp-dev-quality-gaps-view" aria-label="改动缺口结果">
      <WorkbenchToolbar surface className="erp-dev-quality-view-tools" tools={tools}>
        <FilterChipGroup
          aria-label="改动范围"
          options={GAP_RANGE_OPTIONS}
          value={values.range}
          onChange={onRange}
        />
        <FilterChipGroup
          aria-label="风险范围"
          options={GAP_RISK_OPTIONS}
          value={values.risk}
          onChange={onRisk}
        />
      </WorkbenchToolbar>
      <WorkbenchSection>
        {loading && data ? <WorkbenchNotice tone="loading" title="正在刷新；以下为上次读取的改动缺口。" /> : null}
        {error ? <WorkbenchNotice tone="error" title="改动缺口读取失败" description={data ? '以下为上次读取，当前状态尚未核实。' : error} action={<Button onClick={onRetry}>重新读取</Button>} /> : null}
        {loading && !data ? (
          <Spin tip="正在核对改动缺口">
            <div className="erp-dev-quality-loading" />
          </Spin>
        ) : null}
        {data && !data.matched ? (
          <WorkbenchNotice
            className="erp-dev-quality-gap-empty"
            tone={noChanges || values.risk === 'high' ? 'info' : 'warning'}
            title={stale ? `上次读取：${emptyTitle}` : emptyTitle}
            description={
              noChanges
                ? '此范围暂无需要比对的文件；服务器 CI 与当前执行端的诊断记录可分别查看。'
                : values.risk === 'high'
                  ? '可切回全部风险查看其他匹配项；未匹配不代表已验证安全。'
                  : '改动尚未匹配已登记的风险规则。需先分析影响范围，再补验证。'
            }
            action={
              values.risk === 'high' ? (
                <Button onClick={() => onRisk('all')}>查看全部风险</Button>
              ) : null
            }
          />
        ) : null}
        {category ? (
          <>
            <QualityGateCoverageMatrix categories={categories} stale={stale} selectedKey={category.key} selectedGate={gate?.gateKey} onSelect={onSelect} />
            <section key={category.key} id={`quality-risk-${category.key}`} tabIndex={-1} className="erp-dev-quality-gap-category">
              <WorkbenchToolbar>
                <Title level={3}>{category.label}</Title>
                {category.highRisk ? <Tag color="error">高风险</Tag> : null}
                {stale ? <Tag>上次读取 · 待核对</Tag> : category.missing.length
                  ? <Text>待补 · {category.gateResults.filter((item) => item.status !== 'current').map((item) => item.label).join('、')}</Text>
                  : <Tag color="success">当前证据齐全</Tag>}
              </WorkbenchToolbar>
              <Paragraph>{category.risk}</Paragraph>
              {gate ? (
                <div className="erp-dev-quality-related" role="group" aria-label="同一门禁关联">
                  <Space wrap>
                    <Text strong>{gate.label}</Text>
                    <Tag>{stale ? '上次读取 · 待核实' : COVERAGE_STATUS[gate.status]?.label || '待核实'}</Tag>
                    <Text>当前范围关联 {related.length} 类风险</Text>
                    <ToolbarButton size="small" onClick={() => onSelect(category.key)}>查看本风险全部门禁</ToolbarButton>
                  </Space>
                  <Space wrap>
                    {related.map((row) => (
                      <Button
                        key={row.key}
                        size="small"
                        type={row === category ? 'primary' : 'default'}
                        aria-pressed={row === category}
                        onClick={() => onSelect(row.key, gate.gateKey)}
                      >{row.label}
                      </Button>
                    ))}
                  </Space>
                </div>
              ) : null}
              <section className="erp-dev-reading-section">
                <h3>风险证据清单 · {category.evidence.length} 项</h3>
                <ul>
                  {category.evidence.map((item) => <li key={item}>{item}</li>)}
                </ul>
              </section>
            </section>
          </>
        ) : null}
        {data?.boundaries.length ? (
          <section className="erp-dev-quality-boundary">
            <h3>证据边界</h3>
            <ul>{data.boundaries.map((item) => <li key={item}>{item}</li>)}</ul>
          </section>
        ) : null}
      </WorkbenchSection>
    </WorkbenchSection>
  )
}
