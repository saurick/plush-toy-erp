import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Button, Popover, Spin, Tag, Typography } from 'antd'
import { CopyOutlined, ReloadOutlined } from '@ant-design/icons'
import { Link, useSearchParams } from 'react-router-dom'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import SearchInput from '@/common/components/SearchInput'
import { copyTextToClipboard } from '@/common/utils/clipboard.mjs'
import { message } from '@/common/utils/antdApp'
import Directory, { DirectoryHeader, DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import Select from '@/common/components/select/AppSelect'
import DevProjectSkillsExecutionGuide from '../components/DevProjectSkillsExecutionGuide.jsx'
import DevTimestamp from '../components/DevTimestamp.jsx'
import { buildDevDocsLocation } from './devDocsNavigation.mjs'
import { WorkbenchNotice, WorkbenchSection, WorkbenchToolbar } from '../components/WorkbenchPattern.jsx'
import { requestWorkbenchJson } from '../config/devWorkbenchRequest.mjs'
import {
  DEV_PROJECT_SKILLS_API,
  filterProjectSkills,
  findProjectSkillSearchPosition,
  resolveProjectSkillRoute,
} from '../config/devProjectSkills.mjs'
import '../styles/dev-project-skills.css'

const { Title, Text } = Typography
const DEFAULT_SKILL = 'plush-chat-collaboration'
const READING_KEYS = ['topic', 'step', 'conditions']
const checkLabel = { stale: '上次检查 · 待核实', ok: '通过', failed: '需处理' }
const topicKey = (path, topic) => `${path}#${topic.id}`

function SkillCheck({ title, status, checkedAt, children }) {
  return (
    <Popover
      title={title}
      placement="bottomLeft"
      trigger="click"
      content={
        <div className="erp-dev-skills__diagnostics">
          <DevTimestamp value={checkedAt} action="读取时间" />
          {children}
        </div>
      }
    >
      <Button size="small" className="erp-dev-skills__check" data-check={status}>
        {title} · {checkLabel[status]}
      </Button>
    </Popover>
  )
}

function flowDiagnostics(skills, renderErrors) {
  return skills.flatMap((skill) => [
    ...skill.flowIssues.map(({ message: text }) => `${skill.title}：${text}`),
    ...skill.topics.flatMap((topic) => {
      const title = `${skill.title} / ${topic.title}`
      const errors = topic.check.errors.map(({ message: text }) => `${title}：${text}`)
      if (renderErrors.get(topicKey(skill.sourcePath, topic)) === topic.chart) {
        errors.push(`${title}：当前浏览器无法渲染完整图`)
      }
      return errors
    }),
  ])
}

function Issues({ items }) {
  return items.length ? (
    <ul className="erp-dev-skills__issues">
      {items.map((issue, index) => <li key={`${index}:${issue}`}>{issue}</li>)}
    </ul>
  ) : null
}

export default function DevProjectSkillsPage() {
  const [params, setParams] = useSearchParams()
  const [snapshot, setSnapshot] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [reload, setReload] = useState(0)
  const [renderErrors, setRenderErrors] = useState(() => new Map())

  const keyword = params.get('q') || ''
  const selectedName = params.get('skill')
  const requestedTopic = params.get('topic')
  const requestedStep = params.get('step')
  const requestedConditions = params.get('conditions')
  const fullGraph = params.get('view') === 'all'

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError(false)
    requestWorkbenchJson(globalThis.fetch, DEV_PROJECT_SKILLS_API, {
      method: 'GET',
      signal: controller.signal,
      credentials: 'same-origin',
      cache: 'no-store',
    })
      .then((data) => {
        if (
          !Array.isArray(data.skills) || !Array.isArray(data.health?.errors) ||
          !['ok', 'failed'].includes(data.flowHealth?.status) ||
          data.skills.some((item) => !Array.isArray(item.topics) || !Array.isArray(item.flowIssues))
        ) {
          throw new Error('Invalid project skills')
        }
        if (!controller.signal.aborted) setSnapshot(data)
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [reload])

  const graphStatus = useCallback((sourcePath, topic, status) => {
    if (status !== 'rendered' && status !== 'error') return
    const key = topicKey(sourcePath, topic)
    setRenderErrors((current) => {
      if ((status === 'error' && current.get(key) === topic.chart) ||
        (status === 'rendered' && !current.has(key))) return current
      const next = new Map(current)
      if (status === 'error') next.set(key, topic.chart)
      else next.delete(key)
      return next
    })
  }, [])

  const skills = snapshot?.skills || []
  const filtered = useMemo(
    () => filterProjectSkills(snapshot?.skills || [], keyword),
    [snapshot, keyword]
  )
  const diagnosticIssues = useMemo(
    () => flowDiagnostics(snapshot?.skills || [], renderErrors),
    [snapshot, renderErrors]
  )
  const selected = filtered.find((skill) => skill.name === selectedName) ||
    (!keyword && filtered.find((skill) => skill.name === DEFAULT_SKILL)) || filtered[0]
  const topics = selected?.topics || []
  const foundSkill = !selectedName || selected?.name === selectedName
  const topicFromLink = foundSkill && topics.find(({ id }) => id === requestedTopic)
  const position = keyword.trim().toLocaleLowerCase() === selected?.name
    ? {}
    : findProjectSkillSearchPosition(topics, keyword)
  const topic = topicFromLink || topics.find(({ id }) => id === position.topic) || topics[0]
  const topicValid = topic?.check.status === 'ok'
  const withinTopic = foundSkill && (!requestedTopic || Boolean(topicFromLink))
  const choices = withinTopic && requestedConditions ? requestedConditions.split(',') : []
  const route = topicValid ? resolveProjectSkillRoute(topic, choices) : null
  const stepFromLink = withinTopic && topic?.nodes.find(({ id }) => id === requestedStep)
  const stepId = stepFromLink?.id ||
    (topic?.id === position.topic && position.step) ||
    (route?.choices.length ? route.path.at(-1) : topic?.entry)
  const graphError = Boolean(topic && renderErrors.get(topicKey(selected.sourcePath, topic)) === topic.chart)
  const stale = loading || error
  const recovery = []
  if (selectedName && !foundSkill) recovery.push('Skill')
  if (requestedTopic && foundSkill && !topicFromLink && topics.length) recovery.push('专题')
  if (topicValid && withinTopic && requestedStep && !stepFromLink) recovery.push('步骤')
  if (route && withinTopic && route.choices.length !== choices.length) recovery.push('条件')

  const updateQuery = (values, reset = []) => {
    setParams((current) => {
      const next = new URLSearchParams(current)
      reset.forEach((key) => next.delete(key))
      Object.entries(values).forEach(([key, value]) => {
        if (value) next.set(key, value)
        else next.delete(key)
      })
      return next
    }, { replace: true })
  }
  const saveReading = ({
    choices: nextChoices = route?.choices, step = stepId, fullGraph: nextView = fullGraph,
  } = {}) => {
    updateQuery({
      skill: selected?.name,
      topic: topic?.id,
      step,
      conditions: nextChoices?.join(','),
      view: nextView ? 'all' : '',
    })
  }
  const copySkill = async () => {
    try {
      await copyTextToClipboard(`$${selected.name}`)
      message.success('Skill 调用名称已复制')
    } catch {
      message.error('复制失败，请手动复制页面中的调用名称')
    }
  }

  return (
    <main className="erp-dev-skills">
      <WorkbenchToolbar
        tools={
          <Button
            aria-label="刷新与检查"
            icon={<ReloadOutlined />}
            loading={loading}
            onClick={() => setReload((value) => value + 1)}
          >
            刷新与检查
          </Button>
        }
      >
        {snapshot ? (
          <div className="erp-dev-skills__health" role="status">
            <SkillCheck title="文档与链接" status={stale ? 'stale' : snapshot.health.status} checkedAt={snapshot.checkedAt}>
              <p>检查 Skill 文件、元数据、目录登记和正文引用。</p>
              <Issues items={snapshot.health.errors} />
            </SkillCheck>
            <SkillCheck
              title="流程检查"
              status={stale ? 'stale' : diagnosticIssues.length ? 'failed' : snapshot.flowHealth.status}
              checkedAt={snapshot.checkedAt}
            >
              <p>通过 {snapshot.flowHealth.passingTopics} / {snapshot.flowHealth.topicCount} 个专题的结构检查，覆盖连线、可达节点、步骤说明与原文依据。</p>
              {topic ? (
                <p>当前专题「{topic.title}」从入口可达 {topic.check.reachableCount} / {topic.check.nodeCount} 个节点，包含 {topic.check.edgeCount} 条连线。</p>
              ) : null}
              <Issues items={diagnosticIssues} />
            </SkillCheck>
          </div>
        ) : null}
      </WorkbenchToolbar>
      {loading && snapshot ? <WorkbenchNotice tone="loading" title="正在刷新，以下为上次读取的项目 Skill。" /> : null}
      {loading && !snapshot ? (
        <div className="erp-dev-skills__state">
          <Spin tip="正在读取项目 Skill 与检查结果"><div /></Spin>
        </div>
      ) : null}
      {error ? (
        <Alert
          type="error"
          showIcon
          message="项目 Skill 暂时无法读取"
          description={snapshot ? '以下为上次读取，当前文件状态尚未核实。' : '请检查工作区文件或开发服务后重试。'}
          action={<Button onClick={() => setReload((value) => value + 1)}>重新读取</Button>}
        />
      ) : null}
      {snapshot ? (
        <div className="erp-dev-skills__workspace">
          <WorkbenchSection aria-label="项目 Skill 目录">
            <DirectoryHeader>
              <Text strong role="heading" aria-level={2}>Skill 目录</Text>
              <Text type="secondary" role="status">{keyword ? `${filtered.length} / ` : ''}{skills.length} 项</Text>
            </DirectoryHeader>
            <SearchInput
              allowClear
              aria-label="搜索任务或 Skill"
              placeholder="搜任务或步骤"
              searchHint="可搜索任务、Skill 名称、执行专题或步骤"
              value={keyword}
              onSearch={(value) => updateQuery({ q: value }, ['skill', 'view', ...READING_KEYS])}
            />
            {filtered.length ? (
              <Directory className="erp-directory-list erp-dev-skills__list" aria-label="Skill 条目" title={null}>
                {filtered.map((skill) => {
                  const needsAttention = skill.issues.length || skill.flowIssues.length ||
                    skill.topics.some((item) => item.check.status !== 'ok' || renderErrors.get(topicKey(skill.sourcePath, item)) === item.chart)
                  return (
                    <DirectoryItem
                      key={skill.name}
                      className="erp-dev-skills__item"
                      title={skill.summary || skill.scope}
                      aria-pressed={selected?.name === skill.name}
                      onClick={() => updateQuery({ skill: skill.name }, selectedName === skill.name ? [] : ['view', ...READING_KEYS])}
                    >
                      <strong>{skill.title}</strong>
                      {needsAttention ? <Tag color={stale ? 'default' : 'warning'}>需处理</Tag> : null}
                    </DirectoryItem>
                  )
                })}
              </Directory>
            ) : (
              <Empty description={skills.length ? '没有匹配的 Skill' : '项目尚无可读取的 Skill'}>
                {keyword ? (
                  <Button onClick={() => updateQuery({ q: '' }, ['skill', 'view', ...READING_KEYS])}>清除搜索</Button>
                ) : null}
              </Empty>
            )}
          </WorkbenchSection>
          {selected || recovery.length ? (
            <WorkbenchSection className="erp-dev-skills__detail" aria-label="当前 Skill 详情">
              {recovery.length ? (
                <WorkbenchNotice
                  tone="warning"
                  title={`链接中的${recovery.join('、')}已失效`}
                  description="已找到当前可用的阅读位置。"
                  action={<Button size="small" onClick={() => saveReading()}>保存有效位置</Button>}
                />
              ) : null}
              {selected ? (
                <>
                  <div className="erp-dev-skills__detail-head">
                    <Title level={2}>{selected.title}</Title>
                    <Button aria-label="复制调用名称" icon={<CopyOutlined />} onClick={copySkill}>复制调用名称</Button>
                  </div>
                  <p className="erp-dev-skills__scope">{selected.scope || '查看原文了解适用范围。'}</p>
                  <code className="erp-dev-skills__name">${selected.name}</code>
                  {topics.length ? (
                    <div className="erp-dev-skills__topic-tools">
                      <label htmlFor="skill-execution-topic">执行专题</label>
                      <Select
                        id="skill-execution-topic"
                        aria-label="执行专题"
                        allowClear={false} // 不可清空：执行专题保留一个当前流程。
                        showSearch={false}
                        value={topic.id}
                        options={topics.map((item) => ({
                          value: item.id,
                          label: item.check.status === 'ok' ? item.title : `${item.title} · 需处理`,
                        }))}
                        onChange={(nextTopic) => updateQuery({ skill: selected.name, topic: nextTopic }, READING_KEYS)}
                      />
                      <Text type="secondary">{topics.length} 个专题</Text>
                    </div>
                  ) : null}
                  {topic?.summary ? <p className="erp-dev-skills__summary">{topic.summary}</p> : null}
                  {!topicValid ? (
                    <Alert
                      type="error"
                      showIcon
                      message="执行流程暂时无法显示"
                      description={<Issues items={(topic?.check.errors || selected.flowIssues).map(({ message: text }) => text)} />}
                      action={<Link to={buildDevDocsLocation({ path: selected.sourcePath })}>查看 Skill 正文</Link>}
                    />
                  ) : (
                    <DevProjectSkillsExecutionGuide
                      key={topicKey(selected.sourcePath, topic)}
                      topic={topic}
                      sourcePath={selected.sourcePath}
                      route={route}
                      stepId={stepId}
                      fullGraph={fullGraph}
                      graphError={graphError}
                      onChange={saveReading}
                      onGraphStatus={graphStatus}
                    />
                  )}
                </>
              ) : null}
            </WorkbenchSection>
          ) : null}
        </div>
      ) : null}
    </main>
  )
}
