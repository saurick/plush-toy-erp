import React, { useEffect, useMemo, useRef } from 'react'
import { Space, Tag } from 'antd'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import BusinessChainDesignPicker from './BusinessChainDesignPicker.jsx'
import {
  buildDevBusinessChainProjection,
  buildDevBusinessChainRoleGuide,
  describeDevBusinessChainNode,
  describeDevBusinessChainResponsibility,
} from '../../config/devBusinessChainProjection.mjs'
import TaskFulfillmentGuide from './TaskFulfillmentGuide.jsx'
import { Paragraph, Text, Title, asArray, KeyValue } from './FlowStateShared.jsx'
import BusinessFlowDiagram from './BusinessFlowDiagram.jsx'

import { buildBusinessChainSelectOptions } from '../../pages/devFlowDefinitionSelectOptions.mjs'

const CHAIN_LAYER_PRESENTATION = Object.freeze({
  source_document: {
    label: '业务单据',
    technicalLabel: 'Source Document',
    color: 'blue',
    responsibility: '由具有该单据权限的业务经办岗位办理。',
    completion:
      '完成该单据允许的当前动作后，才按业务链进入下一步；状态与流转规则不等于业务事实已经生效。',
    exception:
      '单据被退回、取消或关闭时，按该业务对象的状态规则处理，不在本页直接改状态。',
  },
  masterdata_lifecycle: {
    label: '基础资料',
    technicalLabel: 'MasterData',
    color: 'purple',
    responsibility: '由获授权的基础资料维护岗位负责。',
    completion:
      '资料已经生效并满足后续引用条件；停用或缺少有效版本时，依赖它的步骤不能继续。',
    exception: '先修正或启用权威基础资料，再回到业务链继续核对。',
  },
  process_runtime: {
    label: '流程运行',
    technicalLabel: 'ProcessRuntime',
    color: 'orange',
    responsibility:
      '系统按已登记流程推进；需要人工办理时，由对应岗位任务承接。',
    completion:
      '当前流程步骤按正式结果结束并进入已登记的下一步；流程走完不代表业务事实已经生效。',
    exception:
      '在 ERP 任务链中查看等待、阻塞或退回原因，不在本页强改流程状态。',
  },
  workflow_task: {
    label: '岗位协同',
    technicalLabel: 'Workflow Task',
    color: 'green',
    responsibility: '由当前任务的责任人或责任池办理。',
    completion:
      '任务完成、阻塞或退回都会留下协同记录；任务完成不等于库存、出货或财务结果已经生效。',
    exception: '在 ERP 任务链中查看原因、责任人和接棒记录。',
  },
  fact_ledger: {
    label: '已生效业务记录',
    technicalLabel: 'Fact / Ledger',
    color: 'red',
    responsibility:
      '由对应领域动作和有权限的岗位共同形成，权威结果以业务凭证为准。',
    completion: '正式业务凭证已经生效，并能按对应取消、调整或冲正规则纠正。',
    exception: '不能直接改状态；应使用对应业务对象的取消、调整或冲正路径。',
  },
  derived_result: {
    label: '计算结果',
    technicalLabel: 'Derived Result',
    color: 'geekblue',
    responsibility: '由系统根据正式业务记录计算或汇总。',
    completion:
      '上游权威数据完整且计算结果已更新；计算结果本身不会反写业务事实。',
    exception: '返回上游业务记录核对缺失或错误来源，不在计算结果上补造数据。',
  },
})

const CHAIN_EDGE_PRESENTATION = Object.freeze({
  starts_process: '触发流程',
  creates_task: '创建任务',
  calls_domain_command: '调用领域命令',
  requires: '需要前置结果',
  creates_source: '创建来源单据',
  posts_fact: '生成业务事实',
  derives: '形成派生结果',
  reverses: '冲正原影响',
  returns: '退回或回货',
  reworks: '进入返工',
})

function uniqueStrings(values) {
  return [...new Set(asArray(values).filter(Boolean))]
}

function BusinessChainSelector({ catalog, value, onChange }) {
  const [overview, ...groups] = useMemo(() => buildBusinessChainSelectOptions(catalog), [catalog])
  return <BusinessChainDesignPicker kind="topic" overview={overview} groups={groups} value={value} onChange={onChange} />
}

function BusinessChainOverviewView({
  viewTools,
  catalog,
}) {
  return (
    <div className="erp-dev-flow-view-stack" data-business-chain-overview>
      <TaskFulfillmentGuide
        viewTools={viewTools}
        businessCatalog={catalog}
      />
    </div>
  )
}

function BusinessChainView({
  viewTools,
  catalog,
  chain,
  node,
  focusNode = false,
  onSelectChain,
  onSelectNode,
}) {
  const technicalRef = useRef(null)
  const initialNodeFocus = useRef(focusNode)
  useEffect(() => {
    if (!initialNodeFocus.current) return undefined
    const frame = requestAnimationFrame(() => technicalRef.current?.scrollIntoView({ block: 'start' }))
    return () => cancelAnimationFrame(frame)
  }, [])
  const roleSteps = useMemo(
    () => buildDevBusinessChainRoleGuide(catalog, chain.key),
    [catalog, chain.key]
  )
  const relations = chain.edges.filter(
    (edge) => edge.from === node.key || edge.to === node.key
  )
  const outgoingRelations = chain.edges.filter((edge) => edge.from === node.key)

  const nodeProjection = useMemo(
    () =>
      buildDevBusinessChainProjection({
        catalog,
        chainKey: chain.key,
        nodeKey: node.key,
      }),
    [catalog, chain.key, node.key]
  )
  const layer = CHAIN_LAYER_PRESENTATION[node.layer]
  const nodePurpose =
    outgoingRelations.map((edge) => edge.label).join('；') ||
    node.summary ||
    '这个步骤负责承接当前业务结果，详细规则以对应业务对象为准。'
  const actionOutcomes = describeDevBusinessChainNode(catalog, chain, node)
  const responsibilityCopy =
    describeDevBusinessChainResponsibility(nodeProjection.responsibility) ||
    '当前正式合同未定义'
  const exceptionCopy = uniqueStrings(
    nodeProjection.scenarios
      .filter((scenario) => scenario.kind !== 'happy_path')
      .map((scenario) => scenario.label)
  ).join('、')

  return (
    <div className="erp-dev-flow-view-stack">
      <section className="erp-dev-flow-chain-heading">
        <div>
          <div className="erp-dev-flow-chain-title">
            <Title level={2}>{chain.label}</Title>
          </div>
          <Paragraph>{chain.summary}</Paragraph>
        </div>
        <div className="erp-dev-flow-chain-heading__actions">
          <BusinessChainSelector
            catalog={catalog}
            value={chain.key}
            onChange={onSelectChain}
          />
        </div>
      </section>

      <TaskFulfillmentGuide
        viewTools={viewTools}
        scoped
        businessCatalog={catalog}
        steps={roleSteps}
        onExploreNode={(key) => {
          onSelectNode(key)
          requestAnimationFrame(() =>
            technicalRef.current?.scrollIntoView({ block: 'start' })
          )
        }}
      />

      <section
        className="erp-dev-reading-section erp-dev-flow-developer-details"
        data-business-chain-technical
        ref={technicalRef}
      >
        <h3>单据、状态与系统衔接</h3>
        <section className="erp-dev-flow-chain-workspace">
          <div className="erp-dev-flow-chain-map">
            <div className="erp-dev-flow-section-heading">
              <div>
                <Text strong>业务对象与关联</Text>
                <Text type="secondary">
                  点击业务对象查看正式动作和状态规则；下图展示关联关系。
                </Text>
              </div>
              <Space wrap className="erp-dev-flow-chain-legend">
                {Object.entries(CHAIN_LAYER_PRESENTATION).map(([key, item]) => (
                  <Tag color={item.color} key={key}>
                    {item.label}
                  </Tag>
                ))}
              </Space>
            </div>
            <div className="erp-dev-flow-chain-graph">
              <BusinessFlowDiagram
                notation="dependency"
                flow={chain}
                label={`${chain.label}关系图`}
                selectedKey={node.key}
                onSelect={onSelectNode}
                relationships
              />
            </div>
          </div>
          <aside
            className="erp-dev-flow-node-detail"
            data-selected-chain-node={node.key}
          >
            <div className="erp-dev-flow-node-detail__title">
              <Tag color={layer.color}>{layer.label}</Tag>
              <Title level={2}>{node.label}</Title>
            </div>
            <div className="erp-dev-flow-node-answers">
              <section>
                <h3>这一步做什么</h3>
                <p>{nodePurpose}</p>
              </section>
              <section>
                <h3>谁来处理</h3>
                <p>{responsibilityCopy}</p>
              </section>
              <section>
                <h3>怎样算完成</h3>
                <p>按所选动作分别核对；拒绝与冲正是独立分支。</p>
                <ul>
                  {actionOutcomes.map((outcome) => (
                    <li key={outcome.key}>
                      <strong>{outcome.label}</strong>
                      {outcome.condition ? `（${outcome.condition}）` : ''}：
                      {outcome.preconditions.length
                        ? `前提：${outcome.preconditions.join('；')}；结果：`
                        : ''}
                      {outcome.results.join('；') ||
                        '核对对应领域结果，本动作不直接改变业务状态。'}
                    </li>
                  ))}
                </ul>
              </section>
              <section>
                <h3>异常时怎么办</h3>
                <p>
                  {exceptionCopy
                    ? `只执行已登记的${exceptionCopy}场景；未登记组合不生成数据。`
                    : layer.exception}
                </p>
              </section>
            </div>
            <section className="erp-dev-flow-node-relations">
              <h3>这一步与哪些步骤相连</h3>
              {relations.length > 0 ? (
                <ul>
                  {relations.map((edge) => {
                    const peerKey = edge.from === node.key ? edge.to : edge.from
                    const peer = chain.nodes.find(
                      (item) => item.key === peerKey
                    )
                    return (
                      <li key={edge.key}>
                        <Tag>{CHAIN_EDGE_PRESENTATION[edge.kind]}</Tag>
                        <strong>{edge.label}</strong>
                        <span>
                          {edge.from === node.key ? '流向' : '来自'}：
                          {peer?.label || peerKey}
                        </span>
                        <section className="erp-dev-reading-section">
                          <h3>业务完成的判断边界</h3>
                          <p>{edge.factBoundary}</p>

                        </section>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <Empty
                  description="当前节点没有直接关系"
                />
              )}
            </section>

          </aside>
        </section>
        <section className="erp-dev-reading-section erp-dev-flow-cross-cutting">
          <h3>
            其他公共规则与特殊情况（
            {catalog.businessChainCoverage.excludedMachineKeys.length}）
          </h3>
          <dl>
            {catalog.businessChainCoverage.excludedMachineKeys.map((key) => (
              <div key={key}>
                <dt>
                  <KeyValue value={key} />
                </dt>
                <dd>{catalog.businessChainCoverage.exclusionReasons[key]}</dd>
              </div>
            ))}
          </dl>
        </section>
      </section>
    </div>
  )
}

export { BusinessChainOverviewView, BusinessChainView }
