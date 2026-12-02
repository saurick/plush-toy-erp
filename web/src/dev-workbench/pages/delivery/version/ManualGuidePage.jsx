import { ToolOutlined } from '@ant-design/icons'
import { Typography } from 'antd'
import { useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import DevCiWorkflowGuide from '../../../components/DevCiWorkflowGuide.jsx'
import DevPageHeader from '../../../components/DevPageHeader.jsx'
import DevPageNav from '../../../components/DevPageNav.jsx'
import { DevReadingReturn } from '../../../components/DevReadingNavigation.jsx'
import DevTaskNav from '../../../components/DevTaskNav.jsx'
import Directory, { DirectoryGroup, DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import { CI_WORKFLOW_SECTIONS } from '../../../config/devCiWorkflow.mjs'
import useDirectoryReading from '../../../hooks/useDirectoryReading.js'
import { ManualTakeoverGuide } from './shared.jsx'

const ciHeading = 'dev-version-guide-ci'
const ciChapters = [
  {
    key: 'ci',
    title: 'CI/CD 流程与原理',
    href: `#${ciHeading}`,
    children: CI_WORKFLOW_SECTIONS.map(({ key, label }) => ({
      key,
      title: label,
      href: `#${ciHeading}-${key}`,
    })),
  },
]
const operationChapters = [
  {
    key: 'scope',
    title: '四处操作各管什么',
    href: '#dev-version-takeover-scope-title',
  },
  {
    key: 'conditions',
    title: '先判断能不能继续',
    href: '#dev-version-takeover-conditions-title',
  },
  {
    key: 'automation',
    title: '自动续办怎么交接',
    href: '#dev-version-takeover-automation-title',
  },
  {
    key: 'lock',
    title: 'Git 索引锁怎么处理',
    href: '#dev-version-takeover-lock-title',
  },
  {
    key: 'steps',
    title: '手动操作顺序',
    href: '#dev-version-takeover-steps-title',
  },
  {
    key: 'boundary',
    title: '应急边界与交接',
    href: '#dev-version-guide-boundary',
  },
]

const guideViews = [
  { value: 'operation', label: '操作指引' },
  { value: 'ci', label: 'CI/CD 原理' },
]
const chapterIds = (chapters) => chapters.flatMap(({ href, children = [] }) =>
  [href, ...children.map((child) => child.href)].map((item) => item.slice(1))
)
const operationIds = chapterIds(operationChapters)
const ciIds = chapterIds(ciChapters)

export default function ManualGuidePage() {
  const { pathname, search, hash, state } = useLocation()
  const navigate = useNavigate()
  const contentRef = useRef(null)
  const seenAnchors = useRef({})
  const targetId = hash.slice(1)
  const view = ciIds.includes(targetId) ? 'ci' : 'operation'
  const previousView = useRef(view)
  const chapters = view === 'ci' ? ciChapters : operationChapters
  const ids = view === 'ci' ? ciIds : operationIds
  const { currentId, jumpTo } = useDirectoryReading(ids, contentRef)
  useLayoutEffect(() => {
    const viewChanged = previousView.current !== view
    previousView.current = view
    if (ids.includes(targetId)) jumpTo(targetId)
    else if (viewChanged) window.scrollTo({ top: 0 })
  }, [ids, jumpTo, targetId, view])

  const selectView = (value) => {
    if (value === view) return
    seenAnchors.current[view] = (ids.includes(currentId) && `#${currentId}`) || hash
    const nextHash = seenAnchors.current[value] ?? (value === 'ci' ? `#${ciHeading}` : '')
    navigate({ pathname, search, hash: nextHash }, { state })
  }

  const activeHref = `#${currentId}`
  const renderLink = ({ title, href }, { chapterStart = false } = {}) => (
    <DirectoryItem
      href={href}
      aria-current={activeHref === href ? 'location' : undefined}
      aria-label={chapterStart ? `本章开头 · ${title}` : undefined}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        if (hash === href) jumpTo(href.slice(1))
        else navigate({ pathname, search, hash: href }, { replace: true, state })
      }}
    >
      <span>{chapterStart ? '本章开头' : title}</span>
    </DirectoryItem>
  )

  return (
    <div className="erp-dev-workspace-page erp-dev-tool-page">
      <DevPageNav />
      <section className="erp-dev-hub-page erp-dev-version-guide-page">
        <DevPageHeader
          title={
            <div className="erp-dev-hub-header__copy">
              <span className="erp-dev-hub-header__icon">
                <ToolOutlined aria-hidden="true" />
              </span>
              <Typography.Title level={1} className="erp-dev-hub-title">
                手动与应急发布指引
              </Typography.Title>
            </div>
        }
        >
          <DevReadingReturn />
        </DevPageHeader>
        <div className="erp-dev-version-guide-tabs">
          <DevTaskNav compact idPrefix="dev-version-guide-view" ariaLabel="发布指引内容" items={guideViews} value={view} onChange={selectView} />
        </div>
        <aside className="erp-dev-version-guide-toc">
          <Directory
            aria-label={view === 'ci' ? 'CI/CD 原理章节目录' : '操作指引章节目录'}
            className="erp-directory-list"
            title={<h2>章节目录</h2>}
          >
            {chapters.map((chapter) => chapter.children?.length ? (
              <DirectoryGroup
                key={chapter.key}
                label={<span>{chapter.title}</span>}
              >
                {renderLink(chapter, { chapterStart: true })}
                {chapter.children.map((child) => <div key={child.key}>{renderLink(child)}</div>)}
              </DirectoryGroup>
          ) : <div key={chapter.key}>{renderLink(chapter)}</div>)}
          </Directory>
        </aside>
        <main className="erp-dev-version-guide-content" ref={contentRef}>
          {guideViews.map(({ value }) => (
            <div key={value} role="tabpanel" id={`dev-version-guide-view-panel-${value}`} aria-labelledby={`dev-version-guide-view-tab-${value}`} hidden={view !== value}>
              {view === value && (value === 'ci' ? (
                <div id={ciHeading}>
                  <DevCiWorkflowGuide documentMode sectionIdPrefix={`${ciHeading}-`} />
                </div>
            ) : <ManualTakeoverGuide />)}
            </div>
        ))}
        </main>
      </section>
    </div>
  )
}
