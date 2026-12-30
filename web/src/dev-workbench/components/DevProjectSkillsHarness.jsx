import { useCallback } from 'react'
import { Alert } from 'antd'
import { CopyOutlined } from '@ant-design/icons'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import SupplementalHelp from '@/common/components/help/SupplementalHelp.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import SearchInput from '@/common/components/SearchInput'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { message } from '@/common/utils/antdApp'
import { copyTextToClipboard } from '@/common/utils/clipboard.mjs'
import { filterHarnessChecks, harnessChecks, harnessDomains, harnessNode } from '../config/devProjectSkillsHarness.mjs'
import { DevDocumentReferenceLink, DevReferenceLink } from './DevReadingNavigation.jsx'
import { WorkbenchSection, WorkbenchToolbar, useWorkbenchPanelFocus } from './WorkbenchPattern.jsx'

async function copyCommand(command) {
  try {
    await copyTextToClipboard(command)
    message.success('已复制核验命令')
  } catch {
    message.error('复制失败，请手动复制面板中的命令')
  }
}

function CheckDetails({ check }) {
  const { source, related, evidence } = check
  return (
    <article className="erp-workbench-stack erp-dev-skills__check">
      <h3>{check.label}</h3>
      <p>{check.constraint}</p>
      <div>
        <strong>约束来源</strong>{' '}
        {source.path ? (
          <DevDocumentReferenceLink path={source.path} headingId={source.headingId}>{source.label}</DevDocumentReferenceLink>
        ) : (
          <DevReferenceLink to={source.to}>{source.label}</DevReferenceLink>
        )}
      </div>
      <h4>只读核验 · 仓库根目录</h4>
      {check.commands.map((command) => (
        <div className="erp-dev-skills__command" key={command}>
          <code>{command}</code>
          <ToolbarButton icon={<CopyOutlined />} onClick={() => copyCommand(command)}>复制命令</ToolbarButton>
        </div>
      ))}
      <h4>拦截反例 · {check.gate}</h4>
      <p>{check.example}</p>
      <h4>查证入口</h4>
      <DevReferenceLink to={evidence.to}>查看{evidence.label}</DevReferenceLink>
      {related && <DevReferenceLink to={related.to}>查看{related.label}</DevReferenceLink>}
    </article>
  )
}

export default function DevProjectSkillsHarness({ params, updateQuery }) {
  const domain = params.get('domain') || ''
  const keyword = params.get('q') || ''
  const rows = filterHarnessChecks(domain, keyword)
  const selected = rows.find(({ id }) => id === params.get('check'))
  const { remember, close, afterOpenChange } = useWorkbenchPanelFocus()
  const rememberRow = useCallback((node) => { if (node) remember(node) }, [remember])
  const reset = () => updateQuery({}, ['domain', 'q', 'check'])
  return (
    <>
      <WorkbenchToolbar
        surface
        className="erp-dev-skills-harness-tools"
        tools={
          <SupplementalHelp
            toolbar
            label="核验"
            aria-label="核验说明"
            title={harnessNode.label}
            content={
              <div className="erp-dev-skills__diagnostics">
                <p>{harnessNode.description}</p>
                <p>点行查看命令与拦截反例。复制不会运行命令。请在查证入口核对版本、范围和回执，缺少回执时保留为未核实。</p>
              </div>
            }
          >
            核验说明
          </SupplementalHelp>
        }
      >
        <FilterChipGroup
          aria-label="按约束领域筛选"
          options={harnessDomains}
          value={domain}
          onChange={(value) => updateQuery({ domain: value }, ['check'])}
        />
        <SearchInput
          aria-label="搜索约束与门禁"
          placeholder="搜索约束或命令"
          allowClear
          searchHint="搜索规则、命令、拦截反例或查证入口"
          value={keyword}
          onFilter={(q) => updateQuery({ q }, ['check'])}
        />
      </WorkbenchToolbar>
      <WorkbenchSection
        className="erp-dev-skills__mapping"
        title="软约束与硬门禁"
        description={<span role="status">{rows.length} / {harnessChecks.length} 项 · 点行查命令和反例。此处列出检查规则，执行结果请查同版回执。</span>}
      >
        {params.has('check') && !selected && rows.length > 0 && (
          <Alert type="warning" showIcon message="当前范围内未找到该映射" action={<ToolbarButton onClick={reset}>返回全部</ToolbarButton>} />
        )}
        {rows.length ? (
          <AppReadTable aria-label="CLI 与门禁映射" className="erp-dev-skills__checks">
            <thead>
              <tr>
                <th scope="col">软约束</th>
                <th scope="col">CLI 核验</th>
                <th scope="col">硬门禁</th>
                <th scope="col">查证入口</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.id}
                  aria-expanded={selected === row}
                  ref={selected === row ? rememberRow : undefined}
                  {...recordRowAction(() => updateQuery({ check: row.id }))}
                >
                  <th scope="row">{row.label}</th>
                  <td data-label="CLI 核验">
                    <div>
                      {row.inspect}
                      {row.commands.map((command) => <code key={command}>{command}</code>)}
                    </div>
                  </td>
                  <td data-label="硬门禁">{row.gate}</td>
                  <td data-label="查证入口">{row.evidence.label}</td>
                </tr>
              ))}
            </tbody>
          </AppReadTable>
        ) : (
          <Empty description="没有匹配的约束或门禁">
            <ToolbarButton onClick={reset}>清除筛选</ToolbarButton>
          </Empty>
        )}
      </WorkbenchSection>
      <AppPanel
        title="核验与查证"
        closable={{ placement: 'end', 'aria-label': '关闭核验与查证' }}
        sidePanel={{ purpose: 'project-harness', minOther: 780 }}
        open={Boolean(selected)}
        onClose={() => { close(); updateQuery({}, ['check']) }}
        afterOpenChange={afterOpenChange}
        destroyOnHidden
      >
        {selected && <CheckDetails key={selected.id} check={selected} />}
      </AppPanel>
    </>
  )
}
