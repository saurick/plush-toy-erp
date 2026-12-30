import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CodeOutlined, CopyOutlined, DownOutlined, RightOutlined, UnorderedListOutlined } from '@ant-design/icons'
import { Button, Tag } from 'antd'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import WorkbenchMarkdown from './WorkbenchMarkdown.jsx'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented'
import { RpcMethod, RpcTransport } from '@/common/consts/rpcMethods.generated.mjs'
import { copyTextToClipboard } from '@/common/utils/clipboard.mjs'
import { buildIntegrationCurl, integrationFieldRows } from '../config/devIntegration.mjs'
import DevIntegrationRequestExample from './DevIntegrationRequestExample.jsx'

function FieldDescription({ field }) {
  const source = field.description || ''
  const guard = /拒绝条件：“([\s\S]*?)”。/u.exec(source)
  const description = source
    .replace(/^解析器 `[^`]+`；调用 `[^`]+`。\s*/u, '')
    .replace(/\s*拒绝条件：“[\s\S]*?”。/u, '')
    .replace(/\s*依据：`[^`]+`。$/u, '')
    .replace(/^后端返回映射字段；/u, '')
    .trim()
  return (
    <>
      {description ? <WorkbenchMarkdown source={description} /> : !guard ? <span className="erp-dev-integration__note" aria-label="暂无字段说明">—</span> : null}
      {guard ? <p>拒绝条件 <code>{guard[1]}</code></p> : null}
    </>
  )
}

function FieldTable({ fields, part, response, onCopy }) {
  const [collapsed, setCollapsed] = useState(new Set())
  const rows = useMemo(() => integrationFieldRows(fields, response), [fields, response])
  const allOptional = !response && part && fields.every((field) => field.required === '可选')
  const showRequired = !response && part && !allOptional
  const toggle = (name) => {
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }
  return (
    <>
      {allOptional ? <p className="erp-dev-integration__note">所有参数均可省略。</p> : null}
      <AppReadTable className="erp-dev-integration__fields" data-shape={response ? 'response' : showRequired ? 'required' : 'simple'}>
        <thead>
          <tr>
            <th scope="col">{part?.fieldHeader || '字段'}</th>
            <th scope="col">{part ? '类型' : '读取类型'}</th>
            {showRequired ? <th scope="col">必填</th> : null}
            <th scope="col">{part ? response ? '含义' : '说明与约束' : '实际读取点'}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ field, label, branch, ancestors }) => {
            if (ancestors.some((parent) => collapsed.has(parent))) return null
            const expanded = !collapsed.has(field.name)
            return (
              <tr key={field.name} style={{ '--field-depth': ancestors.length }}>
                <td aria-label={field.name}>
                  <div className="erp-dev-integration__field-name">
                    {branch ? (
                      <Button
                        type="text"
                        size="small"
                        aria-label={`${expanded ? '收起' : '展开'} ${field.name}`}
                        aria-expanded={expanded}
                        icon={expanded ? <DownOutlined /> : <RightOutlined />}
                        onClick={() => toggle(field.name)}
                      />
                    ) : null}
                    <button
                      type="button"
                      className="erp-dev-integration__copy-field"
                      aria-label={`复制 ${field.name}`}
                      title={`复制 ${field.name}`}
                      onClick={() => onCopy(field.name, '字段路径')}
                    >
                      <code>{label}</code>
                      <CopyOutlined aria-hidden="true" />
                    </button>
                  </div>
                </td>
                <td><code>{field.type}</code></td>
                {showRequired ? <td>{field.required}</td> : null}
                <td>{part ? <FieldDescription field={field} /> : <code>{field.expression}</code>}</td>
              </tr>
            )
          })}
        </tbody>
      </AppReadTable>
    </>
  )
}

export default function DevIntegrationCallDetails({ entry, view, format, showingExample, onExampleChange, onFormatChange, onContract, exampleMemory }) {
  const [copy, setCopy] = useState(null)
  const copyAttempt = useRef(0)
  const manualCopy = useRef(null)
  const part = entry.contract?.documentation?.[view]
  const { inspection } = entry
  const request = view === 'request'
  const indexed = request ? inspection?.parameters : inspection?.response
  const emptyShape = !part && (request ? inspection?.emptyParameters : inspection?.emptyData)
  const fields = part ? part.fields : indexed
  const label = request ? '请求参数' : '返回结果'
  const exampleLabel = request ? '请求示例' : '响应示例'
  const json = part?.example ? JSON.stringify(part.example, null, 2) : ''
  const preview = Boolean(showingExample && json)
  const example = preview && request && format === 'curl' ? buildIntegrationCurl(entry, RpcTransport) : json
  const manual = copy?.state === 'manual'
  useEffect(() => {
    setCopy(null)
    return () => { copyAttempt.current += 1 }
  }, [entry.key, view, format, preview])
  useEffect(() => {
    if (copy?.state !== 'copied') return undefined
    const timer = setTimeout(() => setCopy(null), 2000)
    return () => clearTimeout(timer)
  }, [copy])
  useLayoutEffect(() => {
    if (!manual) return
    const input = manualCopy.current
    input.focus({ preventScroll: true })
    input.select()
    input.scrollIntoView({ block: 'nearest' })
  }, [manual, copy])
  const copyText = async (text, subject) => {
    const attempt = ++copyAttempt.current
    setCopy({ state: 'copying' })
    try {
      await copyTextToClipboard(text)
      if (copyAttempt.current === attempt) setCopy({ state: 'copied', subject })
    } catch {
      if (copyAttempt.current === attempt) setCopy({ state: 'manual', subject, text })
    }
  }

  return (
    <section className="erp-dev-integration__call-contract" aria-label={label}>
      <div className="erp-dev-integration__field-tools">
        <div className="erp-dev-integration__section-heading">
          <h2>{request ? '业务参数' : '响应字段'}{fields || emptyShape ? <span> · {fields?.length || 0} 项</span> : null}</h2>
          {!part ? <Tag color="warning">{inspection ? '约束待核对' : '合同待补齐'}</Tag> : null}
          {json ? (
            <div className="erp-dev-integration__field-actions">
              <ToolbarButton type="primary" icon={preview ? <UnorderedListOutlined aria-hidden="true" /> : <CodeOutlined aria-hidden="true" />} onClick={() => onExampleChange(!preview)}>
                {preview ? '返回字段' : exampleLabel}
              </ToolbarButton>
              {!preview ? (
                <ToolbarButton icon={<CopyOutlined aria-hidden="true" />} loading={copy?.state === 'copying'} onClick={() => copyText(json, '示例')}>复制 JSON</ToolbarButton>
              ) : null}
            </div>
          ) : null}
        </div>
        <p className="erp-dev-integration__copy-feedback" role="status" aria-live="polite">
          {copy?.state === 'copied' ? `${copy.subject}已复制` : manual ? `自动复制不可用，${copy.subject}已选中，可按 ⌘C 或 Ctrl+C 复制。` : ''}
        </p>
        {manual ? (
          <div className="erp-dev-integration__manual-copy">
            <label htmlFor="integration-example-manual-copy">待复制{copy.subject}</label>
            <textarea id="integration-example-manual-copy" ref={manualCopy} readOnly value={copy.text} />
            <ToolbarButton onClick={() => setCopy(null)}>收起复制内容</ToolbarButton>
          </div>
        ) : null}
      </div>
      <div hidden={preview}>
        {!part && inspection ? (
          <p className="erp-dev-integration__note">从实际方法分支生成读取点，必填、条件分支及嵌套结构仍以完整方法合同为准。</p>
        ) : null}
        {fields?.length ? (
          <FieldTable fields={fields} part={part} response={!request} onCopy={copyText} />
        ) : emptyShape ? (
          <p>{request ? '方法显式校验空参数，仅接受空对象。' : '成功结果不携带业务 data；仍通过统一响应封装返回结果码与提示。'}</p>
        ) : null}
        {part?.notesSource ? (
          <div className="erp-dev-integration__note"><WorkbenchMarkdown source={part.notesSource} /></div>
        ) : !fields?.length && !emptyShape ? (
          <Empty description={request ? '字段合同待补齐' : '返回合同待补齐'}>
            <p className="erp-dev-integration__note">尚未逐项登记{label}，请核对已有正式文档。</p>
            <Button onClick={onContract}>查看正式文档关联</Button>
          </Empty>
        ) : null}
        {part?.invalidExample ? <p role="status">示例报文未通过合同格式核对，暂不提供复制。</p> : null}
        {request && entry.key === `purchase.${RpcMethod.purchase.POST_PURCHASE_RECEIPT}` ? (
          <DevIntegrationRequestExample documentation={entry.contract?.documentation} remembered={exampleMemory} />
        ) : null}
      </div>
      {preview ? (
        <section className="erp-dev-integration__example-section" aria-label={exampleLabel}>
          <div className="erp-dev-integration__codebox">
            <div className="erp-dev-integration__example-toolbar">
              <strong>{exampleLabel}</strong>
              {request ? (
                <SlidingSegmented
                  aria-label="请求示例格式"
                  hierarchy="secondary"
                  value={format}
                  options={[{ label: 'JSON', value: 'json' }, { label: 'cURL', value: 'curl' }]}
                  onChange={onFormatChange}
                />
              ) : <span>JSON</span>}
              <ToolbarButton icon={<CopyOutlined aria-hidden="true" />} loading={copy?.state === 'copying'} onClick={() => copyText(example, '示例')}>
                复制示例
              </ToolbarButton>
            </div>
            <pre className="erp-dev-integration__example"><code>{example}</code></pre>
          </div>
          <p className="erp-dev-integration__note">示例使用模拟值，请按实际授权、有效引用和当前版本替换后使用。</p>
        </section>
      ) : !json && (fields?.length || emptyShape || part?.notesSource) ? (
        <div className="erp-dev-integration__missing-example">
          {!part?.invalidExample ? <p className="erp-dev-integration__note">尚未登记可复制的{exampleLabel}。</p> : null}
          <ToolbarButton onClick={onContract}>查看正式文档关联</ToolbarButton>
        </div>
      ) : null}
    </section>
  )
}
