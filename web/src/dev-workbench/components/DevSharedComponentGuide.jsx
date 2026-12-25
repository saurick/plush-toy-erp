import React, { useLayoutEffect, useRef } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import WorkbenchMarkdown from './WorkbenchMarkdown.jsx'
import { slugifyMarkdownHeading } from '@/common/components/markdown/anchors.mjs'
import source from '../../../../docs/engineering/前端实现与交互约定.md?raw'
import {
  findUIDesignChapter,
  readUIDesignChapters,
} from '../config/devUIDesignReading.mjs'
import {
  buildDevDocsLocation,
  resolveDevDocsMarkdownHref,
} from '../pages/devDocsNavigation.mjs'
import { getBusinessPagePresentation } from '@/erp/config/businessUsabilityCatalog.mjs'

const headingId = '组件复用与使用入口--shared-component-entrypoints'
const chapter = findUIDesignChapter(readUIDesignChapters(source), headingId)
export const DATE_SAMPLE_KEYS = new Set(['date', 'date-time', 'date-range', 'inherited-date'])
const RULE_SEARCH_ALIASES = {
  'ERP 与控制台的日期、日期时间及范围筛选': '业务日期 日期范围筛选',
  业务附件展示与办理: '附件上传 上传文件 上传图片 选择文件 添加附件 拖拽上传 上传失败 失败重试 upload',
  公司共用资料目录的维护操作: '维护仓库或付款方式 维护付款方式',
}

export const SHARED_COMPONENT_RULES = chapter.content
  .split(/\n\s*\n/u)
  .filter((block) => block.startsWith('| '))
  .flatMap((block) => block.split('\n').slice(2))
  .map((row) => {
    const [, title, entry, detail] = row.split('|').map((cell) => cell.trim()
      .replace(/\[([^\]]+)\]\([^)]+\)/gu, '$1').replace(/[`*]/gu, ''))
    return {
      key: slugifyMarkdownHeading(title),
      title,
      detail,
      fields: [title, detail, entry, ...(RULE_SEARCH_ALIASES[title] ?? '').split(' ')],
    }
  })

export function DevUIConsumerName({ consumer }) {
  return <span>{consumer.title}</span>
}

export const DEVICE_LABELS = { desktop: '电脑', mobile: '手机', shared: '通用' }

export function ControlDeviceLabel({ device }) {
  return <small className="erp-control-device" data-device={device}>{DEVICE_LABELS[device]}</small>
}

function SampleLink({ topic, routeParams, onNavigate }) {
  const params = new URLSearchParams({ page: 'controls', control: topic.key })
  const device = routeParams.get('controlDevice')
  if (device) params.set('controlDevice', device)
  const query = routeParams.get('controlq')
  if (query) params.set('controlq', query)
  const path = `/__dev/ui-design?${params}`
  const capture = (event) => {
    if (!event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      onNavigate?.(event.currentTarget)
    }
  }
  return (
    <span className="erp-control-library-catalog-links">
      <ControlDeviceLabel device={topic.device} />
      <Link aria-label={`操作${topic.title}示例`} data-control-entry={`guide:${topic.key}:sample`} to={path} onClick={capture}>{topic.title}</Link>
      <Link aria-label={`查看${topic.title}用法要求`} data-control-entry={`guide:${topic.key}:usage`} to={`${path}&controlSection=usage`} onClick={capture}>用法要求</Link>
      {topic.variants?.filter(({ usageRules }) => usageRules?.length).map(({ value, label }) => (
        <Link
          key={value}
          data-usage-variant={value}
          data-control-entry={`guide:${topic.key}:usage:${value}`}
          to={`${path}&controlSection=usage&example=${value}`}
          onClick={capture}
        >
          {label}用法
        </Link>
      ))}
    </span>
  )
}

export function DevDateControlSelection({ topics, onNavigate }) {
  const [routeParams] = useSearchParams()
  return (
    <section className="erp-control-library-catalog" aria-label="日期控件选用">
      <table data-table-lines="fixed">
        <thead>
          <tr>
            <th scope="col">什么时候用</th>
            <th scope="col">何时生效</th>
            <th scope="col">可操作样例</th>
          </tr>
        </thead>
        <tbody>
          {topics.filter(({ key }) => DATE_SAMPLE_KEYS.has(key)).map((topic) => {
            const [scenario, , behavior] = topic.usageRules[0]
            return (
              <tr key={topic.key}>
                <td>{scenario}</td>
                <td>{behavior}</td>
                <td><SampleLink topic={topic} routeParams={routeParams} onNavigate={onNavigate} /></td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}

export default function DevSharedComponentGuide({ topics, labelledBy, rule, onNavigate }) {
  const [routeParams] = useSearchParams()
  const reference = useRef(null)
  useLayoutEffect(() => {
    if (!rule) return
    const row = [...(reference.current?.querySelectorAll('tbody > tr') ?? [])]
      .find((entry) => slugifyMarkdownHeading(entry.cells[0]?.textContent) === rule)
    if (!row) return
    row.setAttribute('data-control-guide-match', '')
    row.tabIndex = -1
    row.scrollIntoView({ block: 'center', inline: 'nearest' })
    row.focus({ preventScroll: true })
    return () => {
      row.removeAttribute('data-control-guide-match')
      row.removeAttribute('tabindex')
    }
  }, [rule])
  return (
    <section className="erp-control-library-catalog" aria-labelledby={labelledBy}>
      {topics.some(({ key }) => DATE_SAMPLE_KEYS.has(key)) && (
        <section className="erp-dev-reading-section">
          <h3>日期控件选用</h3>
          <DevDateControlSelection topics={topics} onNavigate={onNavigate} />
        </section>
      )}
      <section className="erp-dev-reading-section">
        <h3>操作样例与真实页面</h3>
        <section aria-label="组件样例与真实页面">
          <p>样例使用本地虚构数据；真实页面核对沿用业务账号权限。</p>
          <table data-table-lines="fixed">
            <thead>
              <tr>
                <th>可操作示例</th>
                <th>真实页面核对</th>
              </tr>
            </thead>
            <tbody>
              {topics
              .filter((topic) => topic.consumer && !DATE_SAMPLE_KEYS.has(topic.key))
              .map((topic) => (
                <tr key={topic.key}>
                  <td>
                    <SampleLink topic={topic} routeParams={routeParams} onNavigate={onNavigate} />
                  </td>
                  <td>
                    <DevUIConsumerName consumer={topic.consumer} />
                    <p>{topic.consumer.task}</p>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </section>
      <p>
        附件上传样例使用本地文件。实际上传在
        <DevUIConsumerName consumer={getBusinessPagePresentation('material-bom')} />
        的「备注与附件」核对。流程进度在
        <DevUIConsumerName consumer={getBusinessPagePresentation('sales-orders')} />
        选择记录后核对； 合同打印在
        <DevUIConsumerName
          consumer={getBusinessPagePresentation('accessories-purchase')}
        />
        选择记录后进入。 这些组件依赖实际权限与单据，不在样例中模拟业务写入。
      </p>
      <section className="erp-dev-reading-section">
        <h3>正式组件选用说明</h3>
        <div
          className="erp-control-library-reference"
          ref={(element) => {
          reference.current = element
          element?.querySelectorAll('a[href]').forEach((link) => {
            const target = resolveDevDocsMarkdownHref(
              link.getAttribute('href'),
              'docs/engineering/前端实现与交互约定.md'
            )
            if (!target) return
            const next = buildDevDocsLocation(target)
            link.setAttribute(
              'href',
              `${next.pathname}${next.search}${next.hash}`
            )
          })
        }}
        >
          <WorkbenchMarkdown source={chapter.content.replace(/^##[^\n]*\n/u, '')} />
        </div>
      </section>
    </section>
  )
}
