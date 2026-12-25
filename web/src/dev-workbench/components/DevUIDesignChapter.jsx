import React from 'react'
import { RightOutlined } from '@ant-design/icons'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { DevReferenceLink, DevRouteAction } from './DevReadingNavigation.jsx'
import Directory, { DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import Segmented from '@/common/components/navigation/SlidingSegmented.jsx'
import { getUIDesignRuleKey, TASK_FILTER_QUESTIONS } from '../config/devUIDesignReading.mjs'
import DevUIDesignTaskFilterDemo from './DevUIDesignTaskFilterDemo.jsx'

export default function DevUIDesignChapter({
  chapter, question, questionRule, showExample, counterpart, onQuestion, onRead, onFull, sourceLocation,
}) {
  const index = (
    <Directory title={null} aria-label="本章入口" className="erp-design-chapter-index">
      {[chapter, ...chapter.sections].map((entry) => {
        const key = getUIDesignRuleKey(entry)
        const focusKey = `index:${key}`
        return (
          <DirectoryItem key={key} data-reading-focus={focusKey} onClick={() => onRead(entry, focusKey)}>
            <span>{entry === chapter ? '本章开头' : entry.title}</span>
            <RightOutlined aria-hidden="true" />
          </DirectoryItem>
        )
      })}
    </Directory>
  )
  return (
    <section aria-label={chapter.title} className="erp-design-chapter">
      <header className="erp-design-chapter-header">
        <h2>{chapter.title}</h2>
        {counterpart && <DevRouteAction to={counterpart.to}>{counterpart.label}</DevRouteAction>}
      </header>
      {showExample && (
        <>
          <Segmented
            className="erp-design-chapter-questions"
            aria-label="按问题阅读"
            hierarchy="secondary"
            options={TASK_FILTER_QUESTIONS}
            value={question.value}
            onChange={onQuestion}
          />
          <DevUIDesignTaskFilterDemo question={question.value} />
        </>
      )}
      {questionRule && (
        <div className="erp-design-chapter-actions">
          <ToolbarButton
            data-reading-focus="question-rule"
            onClick={() => onRead(questionRule, 'question-rule')}
          >
            阅读规则 · {questionRule.title}
          </ToolbarButton>
          <DevReferenceLink buttonType="default" to={sourceLocation(questionRule)} aria-label={`${questionRule.title}的正式原文`}>正式原文</DevReferenceLink>
        </div>
      )}
      {showExample ? (
        <section data-reading-group className="erp-design-chapter-details">
          <h3>本章全部入口</h3>
          {index}
        </section>
      ) : index}
      <div className="erp-design-chapter-actions">
        <ToolbarButton data-reading-focus="full-chapter" onClick={onFull}>查看整章正文</ToolbarButton>
        <DevReferenceLink buttonType="default" to={sourceLocation(chapter)} aria-label={`${chapter.title}的正式原文`}>正式原文</DevReferenceLink>
      </div>
    </section>
  )
}
