import { ToolOutlined } from '@ant-design/icons'
import { Typography } from 'antd'
import { useId, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import DevCiWorkflowGuide from '../../../components/DevCiWorkflowGuide.jsx'
import DevPageHeader from '../../../components/DevPageHeader.jsx'
import DevPageNav from '../../../components/DevPageNav.jsx'
import { DevReadingReturn } from '../../../components/DevReadingNavigation.jsx'
import Directory, { DirectoryGroup, DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import { CI_WORKFLOW_SECTIONS } from '../../../config/devCiWorkflow.mjs'
import useDirectoryReading from '../../../hooks/useDirectoryReading.js'
import { ReleaseGuide } from './shared.jsx'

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
    href: '#dev-version-guide-scope-title',
  },
  {
    key: 'conditions',
    title: '先判断能不能继续',
    href: '#dev-version-guide-conditions-title',
  },
  {
    key: 'automation',
    title: '自动续办怎么交接',
    href: '#dev-version-guide-automation-title',
  },
  {
    key: 'lock',
    title: 'Git 索引锁怎么处理',
    href: '#dev-version-guide-lock-title',
  },
  {
    key: 'steps',
    title: '交付核验入口',
    href: '#dev-version-guide-steps-title',
  },
  {
    key: 'boundary',
    title: '发布边界与结果核验',
    href: '#dev-version-guide-boundary',
  },
]

const chapters = [...operationChapters, ...ciChapters]
const chapterIds = (chapters) => chapters.flatMap(({ href, children = [] }) =>
  [href, ...children.map((child) => child.href)].map((item) => item.slice(1))
)
const ids = chapterIds(chapters)

export default function ManualGuidePage() {
  const tocId = useId()
  const { pathname, search, hash, state } = useLocation()
  const navigate = useNavigate()
  const contentRef = useRef(null)
  const targetId = hash.slice(1)
  const { currentId, jumpTo } = useDirectoryReading(ids, contentRef)
  useLayoutEffect(() => {
    if (ids.includes(targetId)) jumpTo(targetId)
  }, [jumpTo, targetId])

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
    <div className="erp-dev-workspace-page erp-dev-tool-page erp-dev-delivery-workspace">
      <DevPageNav />
      <section className="erp-dev-hub-page erp-dev-version-guide-page">
        <DevPageHeader
          primaryNavigation
          title={
            <div className="erp-dev-hub-header__copy">
              <span className="erp-dev-hub-header__icon">
                <ToolOutlined aria-hidden="true" />
              </span>
              <Typography.Title level={1} className="erp-dev-hub-title">
                发布指引
              </Typography.Title>
            </div>
        }
        >
          <DevReadingReturn />
        </DevPageHeader>
        <SplitLayout
          className="erp-dev-version-guide-reader"
          resizable
          label="调整发布指引目录宽度"
          controls={tocId}
          storageKey="plush_dev_version_guide_width"
          initialRatio={0.25}
          min={182}
          max={420}
          minOther={480}
          stackAt={720}
        >
          <aside id={tocId} className="erp-dev-version-guide-toc">
            <Directory
              aria-label="发布指引章节目录"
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
          <main data-workbench-area="content" data-workbench-reading="" className="erp-dev-version-guide-content" ref={contentRef}>
            <ReleaseGuide />
            <div id={ciHeading}>
              <DevCiWorkflowGuide documentMode sectionIdPrefix={`${ciHeading}-`} />
            </div>
          </main>
        </SplitLayout>
      </section>
    </div>
  )
}
