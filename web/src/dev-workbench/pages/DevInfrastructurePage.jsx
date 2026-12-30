import { useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import {
  ApiOutlined,
  CheckCircleOutlined,
  CloudServerOutlined,
  ClusterOutlined,
  DatabaseOutlined,
  DesktopOutlined,
  ExclamationCircleOutlined,
  FileZipOutlined,
  FolderOpenOutlined,
  GlobalOutlined,
  LockOutlined,
  MobileOutlined,
  SafetyCertificateOutlined,
  StopOutlined,
  SwapOutlined,
  UserOutlined,
  WifiOutlined,
} from '@ant-design/icons'
import { Grid, Tag, Typography } from 'antd'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import WorkbenchTopology from '../components/WorkbenchTopology.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import { DevRouteAction } from '../components/DevReadingNavigation.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import WorkbenchObject from '../components/WorkbenchObject.jsx'
import DevPageHeader from '../components/DevPageHeader.jsx'
import { WorkbenchSection, WorkbenchSectionHeading, WorkbenchToolbar } from '../components/WorkbenchPattern.jsx'
import {
  impactLabels,
  infrastructureCases,
  infrastructureNodes,
  resolveInfrastructure,
} from '../config/devInfrastructure.mjs'

const icons = {
  remote: MobileOutlined,
  gateway: SafetyCertificateOutlined,
  tunnel: SwapOutlined,
  sms: ApiOutlined,
  staff: DesktopOutlined,
  lan: WifiOutlined,
  web: GlobalOutlined,
  application: CloudServerOutlined,
  operator: UserOutlined,
  vpn: LockOutlined,
  management: ClusterOutlined,
  data: DatabaseOutlined,
  postgres: DatabaseOutlined,
  attachments: FolderOpenOutlined,
  dump: DatabaseOutlined,
  files: FileZipOutlined,
  backup: LockOutlined,
  restore: SafetyCertificateOutlined,
  access: SafetyCertificateOutlined,
  client: DesktopOutlined,
}

function Status({ text }) {
  const good = ['允许', '可用', '通过'].includes(text)
  const blocked = ['禁止', '不可达', '不可用', '无法登录', '准入拒绝'].includes(text)
  const Icon = good ? CheckCircleOutlined : blocked ? StopOutlined : ExclamationCircleOutlined
  return (
    <span className="erp-infra-status" data-tone={good ? 'app' : blocked ? 'failure' : 'provider'}>
      <Icon aria-hidden /> {text}
    </span>
  )
}

function Matrix({ label, headings, rows, onRow }) {
  return (
    <AppReadTable aria-label={label} className="erp-infra-table">
      <thead>
        <tr>
          {headings.map((item) => (
            <th scope="col" key={item}>
              {item}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(({ key, cells }) => (
          <tr key={key} {...onRow?.(key)}>
            {cells.map((cell, i) => (
              <td key={headings[i]} data-label={headings[i]}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </AppReadTable>
  )
}

function TopologyPanel({ model, update, params }) {
  const { view, graph, selected, edges, scenario, affected } = model
  const [pathKey, setPathKey] = useState('')
  const path = edges.find(({ from, to }) => pathKey === `${from}:${to}`)
  const { md, xl } = Grid.useBreakpoint()
  const impact = params.get('format') === 'impact'
  const table = !md || params.get('format') === 'paths'
  const formats = {
    options: [
      ...(md ? [{ value: 'graph', label: '拓扑图' }] : []),
      { value: 'paths', label: '路径表' },
      { value: 'impact', label: '故障影响' },
    ],
    value: impact ? 'impact' : table ? 'paths' : 'graph',
    onChange: (format) => {
      setPathKey('')
      update({ format })
    },
  }
  const nodeLink = (id) => (
    <ToolbarButton key={id} onClick={() => { setPathKey(''); update({ node: id }) }}>
      {infrastructureNodes[id].label}
    </ToolbarButton>
  )
  const item = infrastructureNodes[selected]
  const selectScenario = (value) => update({ case: value, node: null })
  return (
    <WorkbenchSection flat aria-label={graph.title}>
      <WorkbenchObject
        controls={(
          <WorkbenchToolbar
            tools={md && !xl
              ? <FixedFilterPicker label="视图" {...formats} />
              : <Segmented aria-label="阅读方式" {...formats} />}
          >
            <Tag color="gold">设计推演</Tag>
            <FilterChipGroup
              aria-label="模拟场景"
              value={scenario.value}
              options={infrastructureCases}
              onChange={selectScenario}
            />
          </WorkbenchToolbar>
        )}
        footer={!impact && <p aria-live="polite">{scenario.summary}</p>}
        heading={table ? graph.title : '当前节点'}
        label={item.label}
        summary={<span className="erp-infra-detail">{item.description}</span>}
        detail={(
          <>
            <h3>{item.label}</h3>
            <p>{item.description}</p>
            {edges.filter(({ from, to }) => from === selected || to === selected).map(({ from, to, label }) => (
              <p key={from + to}>{nodeLink(from)} → {label} → {nodeLink(to)}</p>
            ))}
            <strong>{scenario.label}</strong>
            <p>{scenario.summary}</p>
          </>
        )}
      >
        {impact ? (
          <section aria-label="故障影响推演">
            <div className="erp-infra-body" aria-live="polite">
              <span>{scenario.summary}</span>
              <WorkbenchSectionHeading
                headingLevel={3}
                title="故障影响表"
                description="假设其他依赖正常，厂内解析与登录服务独立可用。"
              />
              <Matrix
                label="故障影响对照表"
                headings={['场景', ...impactLabels]}
                onRow={(value) => ({
                  ...recordRowAction(() => selectScenario(value), { title: '查看故障影响', popup: false }),
                  'aria-current': value === scenario.value || undefined,
                })}
                rows={infrastructureCases.map(({ label, value, effects }) => ({
                  key: value,
                  cells: [
                    label,
                    ...effects.map((text, i) => <Status key={impactLabels[i]} text={text} />),
                  ],
                }))}
              />
            </div>
          </section>
        ) : table ? (
          <>
            <Matrix
              label="网络与存储路径"
              headings={['来源', '条件或动作', '去向']}
              onRow={(key) => recordRowAction(() => setPathKey(key))}
              rows={edges.map(({ from, to, label }) => ({
                key: `${from}:${to}`,
                cells: [infrastructureNodes[from].label, label, infrastructureNodes[to].label],
              }))}
            />
            <AppPanel title="路径详情" open={Boolean(path)} onClose={() => setPathKey('')} destroyOnHidden>
              {path && (
                <>
                  <p>{infrastructureNodes[path.from].description}</p>
                  <p>{path.label}</p>
                  <p>{infrastructureNodes[path.to].description}</p>
                  <div>{nodeLink(path.from)} → {nodeLink(path.to)}</div>
                </>
              )}
            </AppPanel>
          </>
        ) : (
          <WorkbenchTopology
            key={view}
            title={graph.title}
            selected={selected}
            onSelect={(node) => update({ node })}
            edges={edges.map((edge) => ({ ...edge, tone: infrastructureNodes[edge.from].group }))}
            nodes={Object.fromEntries(graph.nodes.map((id) => {
              const station = infrastructureNodes[id]
              return [id, {
                Icon: icons[id],
                label: station.label,
                detail: id === affected ? scenario.label : station.detail,
                tone: id === affected ? 'failure' : station.group,
              }]
            }))}
          />
        )}
      </WorkbenchObject>
    </WorkbenchSection>
  )
}

function SecurityPanel({ params, update }) {
  const denied =
    (params.get('admission') ?? (params.get('case') === 'gateway' ? 'denied' : 'passed')) === 'denied'
  const policies = [
    ['厂内员工', '允许', '禁止', '厂内网络及 ERP 登录'],
    ['外出员工', '允许', '禁止', '外网多因素认证及 ERP 登录'],
    ['运维人员', '另授权', '允许', '授权设备、运维 VPN 与管理权限'],
    ['未授权访客', '禁止', '禁止', '拒绝访问，终止请求'],
  ]
  return (
    <WorkbenchSection
      separate
      aria-label="外网准入推演"
      controls={(
        <WorkbenchToolbar
          tools={<DevRouteAction to="/__dev/drill-recovery">查看目标环境实证 → 安全与恢复</DevRouteAction>}
          view={(
            <Segmented
              value={denied ? 'denied' : 'passed'}
              aria-label="网关判断"
              options={[
                { value: 'passed', label: '通过' },
                { value: 'denied', label: '拒绝' },
              ]}
              onChange={(admission) => update({ admission })}
            />
          )}
        >
          <Tag color="gold">设计推演</Tag>
        </WorkbenchToolbar>
      )}
    >
      <div className="erp-infra-body" aria-live="polite">
        <strong>
          {denied
            ? '外出员工 → 身份网关 → 拒绝，终止请求'
            : '外出员工 → 身份网关 → 加密隧道 → ERP 登录 → 岗位核验'}
        </strong>
        <ol>
          <li>核对旧入口和源站不能绕过网关，数据库与管理服务不对普通员工开放。</li>
          <li>核对密码登录限速、失败提示和短信发送频率，分别验证密码与短信登录。</li>
          <li>撤销员工或设备资格后，分别复查网关与 ERP 会话。</li>
        </ol>
      </div>
      <WorkbenchSection flat title="访问权限矩阵" description="建议策略 · 不代表当前环境已启用">
        <Matrix
          label="访问权限矩阵"
          headings={['访问主体', 'ERP 入口', '管理入口', '准入条件']}
          rows={policies.map(([name, erp, admin, rule]) => ({
            key: name,
            cells: [name, <Status key="erp" text={erp} />, <Status key="admin" text={admin} />, rule],
          }))}
        />
      </WorkbenchSection>
    </WorkbenchSection>
  )
}

function RecoveryPanel({ params, update }) {
  const paired = params.get('proof') === 'paired'
  return (
    <WorkbenchSection
      separate
      aria-label="恢复点核验"
      controls={(
        <WorkbenchToolbar
          tools={<DevRouteAction to="/__dev/drill-recovery?view=backups">查看目标环境实证 → 安全与恢复</DevRouteAction>}
          view={(
            <Segmented
              aria-label="模拟回执"
              value={paired ? 'paired' : 'missing'}
              options={[
                { value: 'missing', label: '缺附件回执' },
                { value: 'paired', label: '回执齐全' },
              ]}
              onChange={(proof) => update({ proof })}
            />
          )}
        >
          <Tag color="gold">设计推演</Tag>
        </WorkbenchToolbar>
      )}
    >
      <span>同一备份编号 · 仅模拟回执，不执行恢复</span>
      <Matrix
        label="恢复模拟核对结果"
        headings={['核对对象', '检查依据', '模拟结果']}
        rows={[
          {
            key: 'database',
            cells: ['业务数据库', '隔离恢复并读回业务记录', <Status key="db" text="通过" />],
          },
          {
            key: 'files',
            cells: [
              '附件对象',
              '按清单逐个校验文件与对象键',
              <Status key="files" text={paired ? '通过' : '缺回执'} />,
            ],
          },
          {
            key: 'join',
            cells: [
              '业务关联',
              '单据与文件对应，附件可以打开',
              <Status key="join" text={paired ? '通过' : '待核验'} />,
            ],
          },
        ]}
      />
      <WorkbenchSection flat title="成套恢复顺序">
        <div className="erp-infra-body" aria-live="polite">
          <ol>
            <li>核对目标、时间、备份编号和配套附件清单。</li>
            <li>在隔离环境恢复数据库和附件，逐项核对业务数据与对象关联。</li>
            <li>核对业务对账、允许的数据损失和切回授权。</li>
          </ol>
          <strong>
            {paired ? '样例核验通过 → 继续核对切回条件' : '缺少附件回执 → 暂停切回，补证后重新核对第 2 步'}
          </strong>
        </div>
      </WorkbenchSection>
    </WorkbenchSection>
  )
}

export default function DevInfrastructurePage() {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const model = resolveInfrastructure(params)
  const update = (values) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(values)) {
      if (value === null) next.delete(key)
      else next.set(key, value)
    }
    if (next.toString() !== params.toString()) {
      setParams(next, { state: location.state, preventScrollReset: true })
    }
  }
  return (
    <div className="erp-dev-hub-page erp-dev-workspace-page erp-dev-tool-page">
      <DevPageNav />
      <DevPageHeader
        title={
          <Typography.Title level={1} className="erp-dev-hub-title">
            网络与存储
          </Typography.Title>
        }
      />
      <main className="erp-infra">
        {model.view === 'security' ? (
          <SecurityPanel params={params} update={update} />
        ) : model.view === 'backup' ? (
          <RecoveryPanel params={params} update={update} />
        ) : (
          <TopologyPanel model={model} params={params} update={update} />
        )}
      </main>
    </div>
  )
}
