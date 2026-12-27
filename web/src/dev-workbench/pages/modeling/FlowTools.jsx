import React, { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Tag } from 'antd'
import { ToolbarButton as Button } from '@/common/components/ToolbarButton.jsx'
import Picker from '@/common/components/select/FixedFilterPicker.jsx'
import { WorkbenchSurface as Surface } from '../../components/WorkbenchPattern.jsx'
import { BusinessMapToolbar as Toolbar } from '../../components/flow-state/BusinessMapViewSwitch.jsx'
import { DEV_FLOW_DEFAULT_SCENE as make } from '../../config/devRoutes.mjs'
import { PURCHASE_CHAIN_KEY as buy } from '../../config/devPurchaseChainContracts.mjs'
import { workspaceURL } from '../../config/devModelWorkspace.mjs'
import { modelSubprocesses } from '../../config/devBusinessModeling.mjs'
import BusinessMapVersions from '../../components/flow-state/BusinessMapVersions.jsx'
import PurchaseFlowReceipt from '../../components/flow-state/PurchaseFlowReceipt.jsx'
import ProductionCycleCase from '../../components/flow-state/ProductionCycleCase.jsx'
import VersionDiff from './VersionDiff.jsx'
import { ProcessDefinitionCard } from '../../components/flow-state/RuntimeView.jsx'
import { ModelTopicDirectory, Split, TextRow, Slice, options } from './ModelParts.jsx'
import { ProcessReview, Atlas } from './ProcessReview.jsx'
import ModelDirectory from './ModelDirectory.jsx'
import { Compose, Wires } from './Composition.jsx'
import { Drawing, Chains, InboundExample } from './ModelExercises.jsx'
import '../../styles/dev-flow-state-observatory.css'

function Checks({ catalog, scenes, chain, selected }) {
  const navigate = useNavigate()
  const { state } = useLocation()
  const scene = scenes.find((s) => s.key === chain)
  const [position, pick] = useState(0)
  const check = scene.checks.find((s) => s.key === selected) || scene.checks[0]
  const scenario = catalog.businessChains
    .find((c) => c.key === chain)
    .acceptanceScenarios.find((c) => c.kind === check.key)
  const row = check.rows[position] || check.rows[0]
  const uses = scene.sections.flatMap((s) =>
    s.rows.filter((x) => x.stepKey === row.stepKey || x.nodeID === row.nodeID).map((x) => [s, x])
  )
  const set = (key, kind) => {
    pick(0)
    navigate(workspaceURL('checks', key, kind), { replace: true, state })
  }
  return (
    <>
      <Toolbar surface>
        <Picker label="业务链" options={options(scenes)} value={chain} onChange={(key) => set(key)} />
      </Toolbar>
      <Split
        width={262}
        left={
          <ModelTopicDirectory
            title="验证情形"
            items={scene.checks.map((c) => ({
              key: c.key,
              label: c.title,
              sub: `${c.rows.length} 个检查点`,
            }))}
            value={check.key}
            onPick={(key) => set(chain, key)}
          />
        }
      >
        <div className="erp-model-stack">
          <div className="erp-model-row erp-model-apart">
            <h2>{check.title}</h2>
            <Tag>检查预期 · 未读取实测</Tag>
          </div>
          <div className="erp-model-note">
            <TextRow title="预期">{row.result}</TextRow>
            <TextRow title="所需证据">
              {scenario.evidenceModes
                .map((m) => ({ contract_test: '契约测试', browser: '浏览器验证', dataset: '样本核对' })[m])
                .join('、')}
            </TextRow>
          </div>
          <Slice title={`检查点 · ${check.rows.length}`}>
            <div className="erp-model-row">
              {check.rows.map((r, i) => (
                <Button key={r.id} type={row === r ? 'primary' : 'default'} onClick={() => pick(i)}>
                  {i + 1} {r.label}
                </Button>
              ))}
            </div>
            <TextRow title="执行岗位">{row.roles.join('、') || '按动作确认'}</TextRow>
            <TextRow title="核对输入">{row.input}</TextRow>
            <TextRow title="核对条件">{row.condition}</TextRow>
            {uses.map(([s, x]) => (
              <TextRow key={s.key + x.id} title={s.title}>
                {x.label} · {x.result}
              </TextRow>
            ))}
          </Slice>
          {catalog.factDefinitions
            .filter((f) => scenario.factKeys.includes(f.factKey))
            .map((f) => (
              <TextRow key={f.factKey} title={f.label}>
                {f.occurrenceCondition}
              </TextRow>
            ))}
        </div>
      </Split>
    </>
  )
}

function Versions({ chain, catalog, selected, library }) {
  const navigate = useNavigate()
  const { state } = useLocation()
  const [step, setStep] = useState(null)
  const scoped = chain
    ? modelSubprocesses(library.chainDefinitions.get(chain), catalog)
    : catalog.processDefinitions
  const definition =
    scoped.find((d) => d.key === selected) ||
    scoped.find((d) => d.variantKey === 'approval_engineering_pmc') ||
    scoped[0]
  const choose = (key) => {
    setStep(null)
    navigate(workspaceURL('versions', chain, key), { state, replace: true })
  }
  const peers = definition
    ? catalog.processDefinitions.filter(
        (d) => d.processKey === definition.processKey && d.processVersion === definition.processVersion
      )
    : []
  const scopePicker = (
    <Picker
      label="业务链"
      options={[{ value: 'all', label: '全部链路' }, ...library.chains]}
      value={chain || 'all'}
      onChange={(key) => navigate(workspaceURL('versions', key), { state, replace: true })}
    />
  )
  return (
    <>
      <VersionDiff key={definition?.key || 'none'} {...{ definition, scopePicker, peers, scoped, choose }} />
      <Surface className="erp-model-stack">
        {definition && (
          <ProcessDefinitionCard
            key={definition.key}
            definition={definition}
            selectedNodeKey={step}
            onSelectNode={setStep}
          />
        )}
        <BusinessMapVersions chainKey={chain} />
      </Surface>
    </>
  )
}

export default function FlowTools(props) {
  const { workspace, scenes } = props
  const [group, setGroup] = useState(buy)
  if (workspace === 'directory') return <ModelDirectory />
  if (workspace === 'process') return <ProcessReview {...props} />
  if (workspace === 'atlas') {
    return (
      <>
        <Toolbar surface />
        <Atlas {...props} />
      </>
    )
  }
  if (workspace === 'versions') return <Versions {...props} />
  if (workspace === 'compose') return <Compose {...props} />
  if (workspace === 'connections') return <Wires {...props} />
  if (workspace === 'handoffs') return <Chains {...props} />
  if (workspace === 'drawing') return <Drawing {...props} />
  if (workspace === 'checks') return <Checks {...props} />
  const cycle = workspace === 'cycle'
  return (
    <>
      <Toolbar surface>{cycle && <strong>100 只熊整单案例</strong>}</Toolbar>
      <Surface className="erp-model-stack">
        {workspace === 'receipt' ? (
          <InboundExample />
        ) : cycle ? (
          <ProductionCycleCase scene={scenes.find((s) => s.key === make)} />
        ) : (
          <PurchaseFlowReceipt chainKey={group} onChangeChain={setGroup} />
        )}
      </Surface>
    </>
  )
}
