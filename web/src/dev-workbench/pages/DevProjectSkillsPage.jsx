import React, { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { Alert, Button, Popover, Tag, Typography } from 'antd'
import { CopyOutlined } from '@ant-design/icons'
import { useSearchParams } from 'react-router-dom'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav, { useDevWorkspaceNavigation } from '../components/DevPageNav.jsx'
import DevProjectSkillsState from '../components/DevProjectSkillsState.jsx'
import { DEV_PAGE_TITLE_BY_ROUTE, DEV_PROJECT_SKILLS_ROUTE } from '../config/devRoutes.mjs'
import { DevReferenceLink } from '../components/DevReadingNavigation.jsx'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import SearchInput from '@/common/components/SearchInput'
import { copyTextToClipboard } from '@/common/utils/clipboard.mjs'
import { message } from '@/common/utils/antdApp'
import Directory, { DirectoryHeader, DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import DevProjectSkillsExecutionGuide from '../components/DevProjectSkillsExecutionGuide.jsx'
import DevProjectSkillsRoles from '../components/DevProjectSkillsRoles.jsx'
import { COLLABORATION_SKILL } from '../config/devProjectSkillsRoles.mjs'
import { AGENT_ROLES_VIEW, HARNESS_VIEW, PROJECT_RULES_VIEW } from '../config/devWorkspaceDocumentViews.mjs'
import DevTimestamp from '../components/DevTimestamp.jsx'
import { buildDevDocsLocation } from './devDocsNavigation.mjs'
import { WorkbenchNotice, WorkbenchSection, WorkbenchSurface, WorkbenchToolbar } from '../components/WorkbenchPattern.jsx'
import { requestWorkbenchJson } from '../config/devWorkbenchRequest.mjs'
import {
  DEV_PROJECT_SKILLS_API,
  checkProjectSkillRoutes,
  filterProjectSkills,
  findProjectSkillSearchPosition,
  resolveProjectSkillRoute,
} from '../config/devProjectSkills.mjs'
import '../styles/dev-project-skills.css'

const DevProjectSkillsHarness = React.lazy(() => import('../components/DevProjectSkillsHarness.jsx'))
const DevProjectRules = React.lazy(() => import('../components/DevProjectSkillsRules.jsx'))
const { Title, Text } = Typography
const READING_KEYS = ['topic', 'step', 'conditions']
const topicKey = (path, topic) => `${path}#${topic.id}`

function SkillCheckProblem({ title, checkedAt, children }) {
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
      <Button size="small" danger>
        {title} · 需处理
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
  const { location, currentTool } = useDevWorkspaceNavigation()
  const [positions, setPositions] = useState({})
  // 只在显式切换时记住各页签的位置，直达链接和浏览器历史始终按原查询读取。
  const rememberView = (view, active) => {
    if (!active && view.sourceKey === 'project-skills') {
      const { pathname, search, hash } = location
      setPositions((previous) => ({ ...previous, [currentTool.primaryView.search]: { pathname, search, hash } }))
    }
  }
  const updateQuery = (values, reset = []) => {
    setParams((current) => {
      const next = new URLSearchParams(current)
      reset.forEach((key) => next.delete(key))
      Object.entries(values).forEach(([key, value]) => {
        if (value) next.set(key, value)
        else next.delete(key)
      })
      return next
    }, { replace: true, preventScrollReset: true, state: { ...location.state, flowRestoreFrame: null } })
  }

  return (
    <div className="erp-dev-workspace-page erp-dev-tool-page">
      <DevPageNav />
      <DevPageHeader
        title={<h1>{DEV_PAGE_TITLE_BY_ROUTE[DEV_PROJECT_SKILLS_ROUTE]}</h1>}
        workspaceViewLocation={(view) => positions[view.search]}
        onWorkspaceViewChange={rememberView}
      />
      <main className="erp-dev-skills">
        <React.Suspense fallback={<DevProjectSkillsState title="正在打开视图" />}>
          {params.get('view') === HARNESS_VIEW
            ? <DevProjectSkillsHarness params={params} updateQuery={updateQuery} />
            : <SkillGuidance params={params} updateQuery={updateQuery} />}
        </React.Suspense>
      </main>
    </div>
  )
}

function SkillGuidance({ params, updateQuery }) {
  const catalogId = useId()
  const [snapshot, setSnapshot] = useState(null)
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)
  const [renderErrors, setRenderErrors] = useState(() => new Map())

  const keyword = params.get('q') || ''
  const selectedName = params.get('skill')
  const requestedTopic = params.get('topic')
  const requestedStep = params.get('step')
  const requestedConditions = params.get('conditions')
  const showRules = params.get('view') === PROJECT_RULES_VIEW
  const showRoles = params.get('view') === AGENT_ROLES_VIEW

  const onReload = useCallback(() => setReload((value) => value + 1), [])
  useEffect(() => {
    if (!import.meta.hot) return
    // 编辑器替换文件时可能连续发出删除、创建和修改事件。
    let timer
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(onReload, 150)
    }
    import.meta.hot.on('plush:project-skills-update', schedule)
    return () => {
      clearTimeout(timer)
      import.meta.hot.off('plush:project-skills-update', schedule)
    }
  }, [onReload])

  useEffect(() => {
    const controller = new AbortController()
    setError(false)
    setLoading(true)
    requestWorkbenchJson(globalThis.fetch, DEV_PROJECT_SKILLS_API, {
      method: 'GET',
      signal: controller.signal,
      credentials: 'same-origin',
      cache: 'no-store',
    })
      .then((data) => {
        if (
          !Array.isArray(data.skills) || !Array.isArray(data.health?.errors) ||
          !['ok', 'failed'].includes(data.health.status) ||
          !['ok', 'failed'].includes(data.flowHealth?.status) ||
          data.skills.some((item) => !Array.isArray(item.topics) || !Array.isArray(item.flowIssues))
        ) {
          throw new Error('Invalid project skills')
        }
        if (controller.signal.aborted) return
        const skills = data.skills.map((skill) => ({
          ...skill,
          topics: skill.topics.map(checkProjectSkillRoutes),
        }))
        const passingTopics = skills.flatMap((skill) => skill.topics).filter((item) => item.check.status === 'ok').length
        setSnapshot({ ...data, skills, flowHealth: { ...data.flowHealth, passingTopics } })
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true)
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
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
    (!keyword && filtered.find((skill) => skill.name === COLLABORATION_SKILL)) || filtered[0]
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
  const staleChoice = route && withinTopic && route.choices.length !== choices.length
  const stepFromLink = withinTopic && topic?.nodes.find(({ id }) => id === requestedStep)
  const stepId = staleChoice ? route.path.at(-1) : stepFromLink?.id ||
    (topic?.id === position.topic && position.step) ||
    (route?.choices.length ? route.path.at(-1) : topic?.entry)
  const documentProblem = snapshot && (snapshot.health.status === 'failed' || snapshot.health.errors.length > 0)
  const flowProblem = snapshot && (snapshot.flowHealth.status === 'failed' || diagnosticIssues.length > 0)
  const recovery = []
  if (selectedName && !foundSkill) recovery.push('Skill')
  if (requestedTopic && foundSkill && !topicFromLink && topics.length) recovery.push('专题')
  if (topicValid && withinTopic && requestedStep && !stepFromLink) recovery.push('步骤')
  if (staleChoice) recovery.push('条件')

  const saveReading = ({
    choices: nextChoices = route?.choices, step = stepId,
  } = {}) => {
    updateQuery({
      skill: selected?.name,
      topic: topic?.id,
      step,
      conditions: nextChoices?.join(','),
      view: '',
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

  const health = documentProblem || flowProblem ? (
    <div className="erp-dev-skills__health" role="status">
      {documentProblem ? (
        <SkillCheckProblem title="文档与链接" checkedAt={snapshot.checkedAt}>
          <p>检查 Skill 文件、元数据、目录登记和正文引用。</p>
          <Issues items={snapshot.health.errors} />
        </SkillCheckProblem>
      ) : null}
      {flowProblem ? (
        <SkillCheckProblem title="流程检查" checkedAt={snapshot.checkedAt}>
          <p>通过 {snapshot.flowHealth.passingTopics} / {snapshot.flowHealth.topicCount} 个专题的结构检查，覆盖连线、分支条件、可达节点、路线出口与步骤依据。</p>
          {topic ? (
            <p>当前专题「{topic.title}」从入口可达 {topic.check.reachableCount} / {topic.check.nodeCount} 个节点，包含 {topic.check.edgeCount} 条连线。</p>
          ) : null}
          {topicValid ? (
            <p>正常终点 {topic.check.endCount} 个，停止点 {topic.stopIds.length} 个。流程图只供查阅，执行结果以实际回执为准。</p>
          ) : null}
          <Issues items={diagnosticIssues} />
        </SkillCheckProblem>
      ) : null}
    </div>
  ) : null
  if (showRules) {
    return <DevProjectRules
      params={params}
      updateQuery={updateQuery}
      skills={error || loading ? null : skills}
      loading={loading}
      reload={reload}
      onReload={onReload}
      health={health}
    />
  }
  if (error) {
    return <DevProjectSkillsState title="项目 Skill 暂时无法读取" description="请检查工作区文件或开发服务后重试。" onReload={onReload} />
  }
  if (!snapshot) return <DevProjectSkillsState title="正在读取项目 Skill 与检查结果" />
  if (showRoles) {
    return <DevProjectSkillsRoles
      loading={loading}
      roles={skills.find((skill) => skill.name === COLLABORATION_SKILL)?.agentRoles}
      params={params}
      updateQuery={updateQuery}
      onReload={onReload}
      health={health}
    />
  }
  return (
    <>
      <WorkbenchSurface kind="operations">
        <WorkbenchToolbar actions={health}>
          <SearchInput
            allowClear
            aria-label="搜索任务或 Skill"
            placeholder="搜任务或步骤"
            searchHint="可搜索任务、Skill 名称、执行专题或步骤"
            value={keyword}
            onSearch={(value) => updateQuery({ q: value }, ['skill', 'view', ...READING_KEYS])}
          />
        </WorkbenchToolbar>
      </WorkbenchSurface>
      {!filtered.length ? (
        <WorkbenchSurface>
          <Empty description={skills.length ? '没有匹配的 Skill' : '项目尚无可读取的 Skill'}>
            {keyword ? (
              <ToolbarButton onClick={() => updateQuery({ q: '' }, ['skill', 'view', ...READING_KEYS])}>清除搜索</ToolbarButton>
            ) : null}
          </Empty>
        </WorkbenchSurface>
      ) : (
        <SplitLayout
          className="erp-dev-skills__workspace"
          data-workbench-area="content"
          resizable
          active
          label="调整 Skill 目录宽度"
          controls={catalogId}
          storageKey="plush_dev_skill_catalog_width"
          initialRatio={0.25}
          min={190}
          max={420}
          minOther={500}
          stackAt={760}
        >
          <WorkbenchSection id={catalogId} aria-label="项目 Skill 目录">
            <DirectoryHeader>
              <Text strong role="heading" aria-level={2}>Skill 目录</Text>
              <Text type="secondary" role="status">{keyword ? `${filtered.length} / ` : ''}{skills.length} 项</Text>
            </DirectoryHeader>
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
                    <Text strong>{skill.title}</Text>
                    {needsAttention ? <Tag color="warning">需处理</Tag> : null}
                  </DirectoryItem>
                )
              })}
            </Directory>
          </WorkbenchSection>
          {selected || recovery.length ? (
            <WorkbenchSection className="erp-dev-skills__detail" aria-label="当前 Skill 详情">
              {recovery.length ? (
                <WorkbenchNotice
                  tone="warning"
                  title={`链接中的${recovery.join('、')}已失效`}
                  description={staleChoice ? '已保留有效路径，请重新判断当前条件。' : '已找到当前可用的阅读位置。'}
                  action={<Button size="small" onClick={() => saveReading()}>保存有效位置</Button>}
                />
              ) : null}
              {selected ? (
                <>
                  <div className="erp-dev-skills__detail-head">
                    <Title level={2}>{selected.title}</Title>
                    <code className="erp-dev-skills__name">${selected.name}</code>
                    <Button size="small" type="text" aria-label="复制调用名称" icon={<CopyOutlined />} onClick={copySkill} />
                    <DevReferenceLink buttonType="default" to={buildDevDocsLocation({ path: selected.sourcePath })}>查看 Skill 正文</DevReferenceLink>
                  </div>
                  {selected.scope ? <p className="erp-dev-skills__scope">{selected.scope}</p> : null}
                  {topics.length > 1 ? (
                    <SlidingTabList
                      className="erp-dev-skills__topics"
                      boxed
                      aria-label="执行专题"
                      horizontalScroll
                      value={topic.id}
                      options={topics.map((item) => ({
                        value: item.id,
                        label: item.check.status === 'ok' ? item.title : `${item.title} · 需处理`,
                      }))}
                      onChange={(nextTopic) => updateQuery({ skill: selected.name, topic: nextTopic }, ['view', ...READING_KEYS])}
                    />
                  ) : null}
                  {topic?.summary ? <p className="erp-dev-skills__summary">{topic.summary}</p> : null}
                  {!topicValid ? (
                    <Alert
                      type="error"
                      showIcon
                      message="执行流程暂时无法显示"
                      description={<Issues items={(topic?.check.errors || selected.flowIssues).map(({ message: text }) => text)} />}
                    />
                  ) : (
                    <DevProjectSkillsExecutionGuide
                      key={topicKey(selected.sourcePath, topic)}
                      topic={topic}
                      sourcePath={selected.sourcePath}
                      route={route}
                      stepId={stepId}
                      onChange={saveReading}
                      onGraphStatus={graphStatus}
                    />
                  )}
                </>
              ) : null}
            </WorkbenchSection>
          ) : null}
        </SplitLayout>
      )}
    </>
  )
}
