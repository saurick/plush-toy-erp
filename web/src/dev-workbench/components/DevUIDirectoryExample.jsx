import React, { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Directory, { DirectoryGroup, DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import useDirectoryReading from '../hooks/useDirectoryReading.js'

const introduction = { key: 'overview', title: '交接总览', text: '先确认采购单范围和接手人，再核对随单资料与待办。' }
const preparation = [
  { key: 'materials', title: '随单资料', text: '按采购单整理物料明细、供应商交期和变更确认记录。' },
]
const review = [
  { key: 'checklist', title: '核对清单', text: '逐项确认物料、数量和到货日期，把差异登记到对应明细。' },
  { key: 'missing', title: '缺件处理', text: '登记缺项、补齐人和承诺时间，交接时说明待办。' },
]
const submission = { key: 'submit', title: '提交与归档', text: '资料齐备后请接手人确认当前版本与待办，再归档交接记录。' }
const subsections = [
  { key: 'confirm', title: '交接确认', text: '接手人检查采购单编号，确认收到的资料和未结事项。' },
  { key: 'archive', title: '留档记录', text: '把采购单、随单资料、核对记录和交接确认归到同一份交接记录。' },
]
const sections = [introduction, ...preparation, ...review, submission, ...subsections]
const groups = [
  { key: 'prepare', title: '交接准备', entries: [introduction, ...preparation], anchor: { 'data-sample-part': 'directory-prepare' } },
  { key: 'review', title: '交接核对', entries: review },
  { key: submission.key, title: submission.title, entries: [{ ...submission, chapterStart: true }, ...subsections], anchor: { 'data-directory-example-chapter': submission.key } },
]

export default function DevUIDirectoryExample({ variant, usageExample }) {
  const hierarchical = variant !== 'flat'
  const prefix = useId()
  const scrollRef = useRef(null)
  const contentRef = useRef(null)
  const [collapsedGroups, setCollapsedGroups] = useState(() => new Set())
  const ids = useMemo(() => sections.map(({ key }) => `${prefix}-${key}`), [prefix])
  const { currentId, jumpTo } = useDirectoryReading(ids, contentRef, scrollRef)
  useLayoutEffect(() => {
    if (usageExample !== 'directory-submit') return
    setCollapsedGroups((current) => current.has(submission.key)
      ? new Set([...current].filter((key) => key !== submission.key)) : current)
    jumpTo(`${prefix}-submit`)
  }, [jumpTo, prefix, usageExample])

  const renderLink = ({ key, title, chapterStart }) => {
    const id = `${prefix}-${key}`
    return (
      <DirectoryItem
        key={key}
        href={`#${id}`}
        data-directory-example-item={key}
        aria-current={currentId === id ? 'location' : undefined}
        aria-label={chapterStart ? `本章开头 · ${title}` : undefined}
        onClick={(event) => {
          event.preventDefault()
          jumpTo(id)
        }}
      >
        <span>{chapterStart ? '本章开头' : title}</span>
      </DirectoryItem>
    )
  }

  return (
    <div className="erp-control-navigation-comparison">
      <Directory
        className="erp-directory-list"
        aria-label="目录导航样例"
        title={<strong>目录</strong>}
      >
        {hierarchical ? groups.map(({ key, title, entries, anchor }) => {
          const collapsed = collapsedGroups.has(key)
          return (
            <DirectoryGroup
              key={key}
              label={<span>{title}</span>}
              expanded={!collapsed}
              onToggle={() => setCollapsedGroups((current) => {
                const next = new Set(current)
                if (!next.delete(key)) next.add(key)
                return next
              })}
              itemProps={{
                ...anchor,
                'aria-current': collapsed && entries.some((entry) => currentId === `${prefix}-${entry.key}`) ? 'location' : undefined,
              }}
            >
              {entries.map(renderLink)}
            </DirectoryGroup>
          )
        }) : sections.map(renderLink)}
      </Directory>
      <section className="erp-control-directory-reader erp-control-example-result" aria-label="当前目录内容" ref={scrollRef}>
        <article ref={contentRef}>
          {sections.map(({ key, title, text }) => (
            <section
              key={key}
              className="erp-control-directory-reader__section"
              data-sample-part={key === submission.key ? 'directory-submit-content' : undefined}
            >
              <h4 id={`${prefix}-${key}`} data-sample-part={key === 'submit' ? 'directory-submit-content' : undefined}>{title}</h4>
              <p>{text}</p>
            </section>
          ))}
        </article>
      </section>
    </div>
  )
}
