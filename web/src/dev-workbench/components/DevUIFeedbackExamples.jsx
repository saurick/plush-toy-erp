import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  App,
  Button,
  Form,
  Input,
  Space,
  Tooltip,
  Upload,
} from 'antd'
import DevSimulationControls from './DevSimulationControls.jsx'
import Select from '@/common/components/select/AppSelect'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import BusinessFormModal from '@/erp/components/business-list/BusinessFormModal'
import BusinessTextArea from '@/erp/components/business-list/BusinessTextArea.jsx'
import BusinessModal from '@/erp/components/business-list/BusinessModal'
import AlertDialog from '@/common/components/modal/AlertDialog'
import AppModal from '@/common/components/modal/AppModal'
import SidePanelLayout from '@/common/components/layout/SidePanelLayout.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import { canRestoreOverlayFocus, useOverlayScope } from '@/common/components/overlay/OverlayScopeContext.mjs'
import { showCopySuccess } from '@/common/components/feedback/copyFeedback.jsx'
import {
  MESSAGE_CONFIG,
  NOTIFICATION_CONFIG,
} from '@/common/utils/feedbackConfig.mjs'
import { useModal, withMessageSemantics } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { isRpcAbortError } from '@/common/utils/jsonRpc'
import { attachmentTooLarge, attachmentSizeError } from '@/common/utils/attachmentUpload.mjs'
import DevControlUsageTable from './DevControlUsageTable.jsx'
import '../styles/dev-ui-feedback.css'

export function useDemoFeedback() {
  const { message: api, notification } = App.useApp()
  const message = useMemo(() => withMessageSemantics(api), [api])
  const key = useId()
  useEffect(
    () => () => {
      message.destroy()
      notification.destroy(key)
    },
    [key, message, notification]
  )
  return { message, notification, key }
}

function useDemoDelay() {
  const controller = useRef(null)
  useEffect(() => {
    controller.current = new AbortController()
    return () => controller.current.abort()
  }, [])
  return (duration = 900) =>
    new Promise((resolve, reject) => {
      const { signal } = controller.current
      const cancel = () => {
        window.clearTimeout(timer)
        reject(new DOMException('Aborted', 'AbortError'))
      }
      const timer = window.setTimeout(() => {
        signal.removeEventListener('abort', cancel)
        resolve()
      }, duration)
      if (signal.aborted) cancel()
      else signal.addEventListener('abort', cancel, { once: true })
    })
}

const PART_HIGHLIGHT = 'erp-control-usage-highlight'
const EDITOR_DIALOG_SECTIONS = ['header', 'body', 'footer']
const DEMO_SAVE_FAILURE = '本次样例未保存，输入已保留，请重试。'

const SAVE_OUTCOMES = [
  { value: 'success', label: '保存成功' },
  { value: 'failure', label: '首次失败，可重试' },
  { value: 'unknown', label: '结果未知，先查询' },
]

function EditorExample({ size = 'localAction', usageRules, usageId, simulating }) {
  const [form] = Form.useForm()
  const { message, key } = useDemoFeedback()
  const delay = useDemoDelay()
  const [open, setOpen] = useState(false)
  const [highlightedPart, setHighlightedPart] = useState(null)
  const [dirty, setDirty] = useState(false)
  const [scenario, setScenario] = useState('success')
  const [state, setState] = useState('editing')
  const [failure, setFailure] = useState('')
  const [receipt, setReceipt] = useState('尚未保存样例')
  const [attempts, setAttempts] = useState(0)
  const busy = state === 'saving' || state === 'querying'
  const busyRef = useRef(false)
  const failedOnce = useRef(false)
  const save = async () => {
    if (busyRef.current || state === 'unknown') return
    busyRef.current = true
    try {
      const values = await form.validateFields()
      setState('saving')
      setFailure('')
      setAttempts((count) => count + 1)
      await delay()
      if (scenario === 'unknown') {
        setState('unknown')
        return
      }
      if (scenario === 'failure' && !failedOnce.current) {
        failedOnce.current = true
        setState('failed')
        setFailure(DEMO_SAVE_FAILURE)
        return
      }
      setReceipt(`已保存样例：${values.subject}`)
      setDirty(false)
      setState('saved')
      setOpen(false)
      message.success({ key, content: '样例已保存' })
    } catch (error) {
      if (isRpcAbortError(error)) return
      if (error?.errorFields) throw error
      setState('failed')
      setFailure(getActionErrorMessage(error, '保存样例'))
    } finally {
      busyRef.current = false
    }
  }
  const query = async () => {
    if (busyRef.current) return
    busyRef.current = true
    setState('querying')
    try {
      await delay()
      setReceipt(`已查询确认：${form.getFieldValue('subject')}`)
      setState('saved')
      setDirty(false)
      setOpen(false)
      message.success({ key, content: '已查到样例保存结果，无需再次提交' })
    } catch (error) {
      if (!isRpcAbortError(error)) setState('unknown')
    } finally {
      busyRef.current = false
    }
  }
  const reset = () => {
    form.resetFields()
    setDirty(false)
    setState('editing')
    setFailure('')
    setReceipt('尚未保存样例')
    setAttempts(0)
    failedOnce.current = false
  }
  const openEditor = (part = null) => {
    setHighlightedPart(part)
    setOpen(true)
  }
  const locateUsage = (part) => {
    if (['failure', 'unknown', 'cancel'].includes(part) && !form.getFieldValue('subject')?.trim()) {
      form.setFieldsValue({ subject: '确认里布交期' })
    }
    if (part === 'failure' || part === 'unknown') {
      const failed = part === 'failure'
      setScenario(part)
      setState(failed ? 'failed' : 'unknown')
      setFailure(failed ? DEMO_SAVE_FAILURE : '')
      failedOnce.current = failed
    } else if (part === 'cancel') {
      setState('editing')
      setDirty(true)
    }
    openEditor(part)
  }
  const chooseOutcome = (value) => {
    reset()
    setScenario(value)
    setHighlightedPart(null)
  }
  return (
    <div className="erp-feedback-example" data-feedback-example="editor">
      {simulating && (
        <DevSimulationControls options={SAVE_OUTCOMES} value={scenario} disabled={open || busy} onChange={chooseOutcome} />
      )}
      <Space wrap>
        {!simulating && (
          <>
            <label htmlFor={`scenario-${key}`}>保存结果</label>
            <Select
              placeholder="样例保存结果"
              id={`scenario-${key}`}
              aria-label="样例保存结果"
              value={scenario}
              disabled={open || busy}
              onChange={chooseOutcome}
              options={SAVE_OUTCOMES}
            />
          </>
        )}
        <Button type="primary" disabled={!scenario} onClick={() => openEditor()}>
          打开编辑弹窗
        </Button>
        <Button
          onClick={() => {
            reset()
            setHighlightedPart(null)
          }}
          disabled={busy}
        >
          重置样例
        </Button>
      </Space>
      <p role="status">
        {receipt} · 提交 {attempts} 次
      </p>
      {usageRules && (
        <DevControlUsageTable
          id={usageId}
          rows={usageRules}
          hint="点整行可打开弹窗并高亮对应部位或状态"
          activeTarget={highlightedPart}
          dialogTargets={usageRules.map((row) => row[3])}
          onLocate={locateUsage}
        />
      )}
      <BusinessFormModal
        title="补充采购说明"
        description="样例采购单 PO-DEMO · 局部操作，保留来源页面"
        open={open}
        forceRender
        form={form}
        size={size}
        dirty={dirty && state !== 'unknown'}
        confirmLoading={busy}
        classNames={EDITOR_DIALOG_SECTIONS.includes(highlightedPart) ? { [highlightedPart]: PART_HIGHLIGHT } : undefined}
        cancelButtonProps={highlightedPart === 'cancel' ? { className: PART_HIGHLIGHT } : undefined}
        onCancel={() => {
          setOpen(false)
          if (state !== 'unknown') reset()
        }}
        onOk={save}
        okText="保存说明"
        okButtonProps={{ disabled: state === 'unknown' }}
      >
        {failure ? (
          <Alert type="error" showIcon message={failure} className={highlightedPart === 'failure' ? PART_HIGHLIGHT : undefined} />
        ) : null}
        {state === 'unknown' || state === 'querying' ? (
          <Alert
            type="warning"
            showIcon
            className={highlightedPart === 'unknown' ? PART_HIGHLIGHT : undefined}
            message="还不能确认是否保存成功"
            description="保留本次内容，查询结果后再继续；关闭后重新打开仍保留待确认状态。"
            action={
              <Button loading={busy} onClick={query}>
                查询结果
              </Button>
            }
          />
        ) : null}
        <Form
          form={form}
          name={`feedback-form-${key.replace(/:/gu, '')}`}
          layout="vertical"
          disabled={busy || state === 'unknown'}
          initialValues={{ subject: '', category: '交期', note: '' }}
          onValuesChange={() => {
            setDirty(true)
            setFailure('')
          }}
        >
          <Form.Item
            name="subject"
            label="说明标题"
            rules={[
              { required: true, whitespace: true, message: '请填写说明标题' },
            ]}
          >
            <Input placeholder="如核对到货时间" />
          </Form.Item>
          <Form.Item name="category" label="事项">
            <Select
              placeholder="请选择事项"
              options={['交期', '包装', '其他'].map((value) => ({
                value,
                label: value,
              }))}
            />
          </Form.Item>
          <Form.Item name="note" label="补充内容">
            <BusinessTextArea
              minRows={4}
              placeholder="填写演示备注"
            />
          </Form.Item>
        </Form>
        <p className={`erp-feedback-note ${highlightedPart === 'cancel' ? PART_HIGHLIGHT : ''}`.trim()}>
          {busy ? '正在处理，请稍候' : dirty ? '有未保存修改' : '尚未修改'}
          。本演示不写入业务数据。
        </p>
      </BusinessFormModal>
    </div>
  )
}

function FeedbackExample({ usageExample, simulating }) {
  const { message, notification, key } = useDemoFeedback()
  const delay = useDemoDelay()
  const [failure, setFailure] = useState('')
  const [working, setWorking] = useState(false)
  const [result, setResult] = useState('')
  const workingRef = useRef(false)
  useLayoutEffect(() => {
    if (usageExample === 'feedback-result') setResult('已应用本次样例条件。可继续查看结果。')
    if (usageExample === 'feedback-error') setFailure('读取样例失败，当前条件已保留。')
  }, [usageExample])
  const load = async () => {
    if (workingRef.current) return
    workingRef.current = true
    setWorking(true)
    message.loading({ key, content: '正在生成演示导出文件', duration: 0 })
    try {
      await delay()
      message.success({ key, content: '演示文件已生成（未触发下载）' })
      setResult('演示文件已生成，可继续操作。')
      setFailure('')
    } catch (error) {
      if (!isRpcAbortError(error))
        { setFailure(getActionErrorMessage(error, '生成演示文件')) }
    } finally {
      workingRef.current = false
      setWorking(false)
    }
  }
  return (
    <div className="erp-feedback-example" data-feedback-example="feedback">
      {simulating && (
        <DevSimulationControls
          options={['未操作', '成功', '失败']}
          value={failure ? '失败' : result ? '成功' : '未操作'}
          disabled={working}
          onChange={(next) => {
            message.destroy()
            notification.destroy(key)
            setResult(next === '成功' ? '演示文件已生成，可继续操作。' : '')
            setFailure(next === '失败' ? '生成失败，当前条件已保留。' : '')
          }}
        />
      )}
      <Space wrap>
        <Button
          data-feedback-part="message"
          onClick={() => {
            message.success({ key, content: '已应用本次样例条件' })
            setResult('已应用本次样例条件。可继续查看结果。')
          }}
        >
          短暂成功 Toast
        </Button>
        <Button
          data-feedback-part="copy"
          onClick={(event) => showCopySuccess('样例编号', event.currentTarget, message)}
        >
          复制成功 Toast（可关闭）
        </Button>
        <Button
          onClick={() =>
            message.info({
              key,
              content:
                '同一操作使用同一个 key，连续点击更新这一条消息。较长的说明在视口内换行，不遮住整页内容。',
            })
          }
        >
          长消息 / 同条更新
        </Button>
        <Button loading={working} onClick={load}>
          加载后更新成功
        </Button>
        <Button
          data-feedback-part="recovery"
          onClick={() =>
            setFailure(
              getActionErrorMessage(new Error('Network error'), '读取样例')
            )
          }
        >
          区域错误
        </Button>
        <Button
          onClick={() =>
            notification.warning({
              key,
              message: '演示导出未完成',
              description: '当前条件已保留，请查看恢复入口。此通知需手动关闭。',
              role: 'alert',
              actions: (
                <Button
                  onClick={() => {
                    notification.destroy(key)
                    setFailure('演示文件未生成，请重新生成。')
                  }}
                >
                  查看恢复入口
                </Button>
              ),
            })
          }
        >
          持续通知
        </Button>
        <Button
          onClick={() => {
            const cancelled = new DOMException('Aborted', 'AbortError')
            if (!isRpcAbortError(cancelled)) message.error('请求失败')
          }}
        >
          取消读取（无失败提示）
        </Button>
        <Button
          disabled={working}
          onClick={() => {
            message.destroy()
            notification.destroy(key)
            setFailure('')
            setResult('')
          }}
        >
          重置反馈
        </Button>
      </Space>
      {result && <p data-sample-part="feedback-result" className="erp-feedback-note" role="status">{result}</p>}
      {failure ? (
        <Alert
          type="error"
          showIcon
          data-sample-part="feedback-error"
          message={failure}
          action={
            <Button loading={working} onClick={load}>
              重新生成
            </Button>
          }
        />
      ) : null}
      <p className="erp-feedback-note">
        Toast 不移走焦点；重要错误保留在操作处。同一问题只选一处说明与恢复。
      </p>
    </div>
  )
}

function StandardModal({ open, close, classNames, part }) {
  return (
    <AppModal
      open={open}
      title="共享标准弹窗"
      width={560}
      classNames={classNames}
      onCancel={close}
      footer={<Button className={part === 'footer' ? PART_HIGHLIGHT : undefined} onClick={close}>关闭</Button>}
    >
      <p>系统设置与只读信息使用标准弹窗，尺寸和内容按当前任务提供。</p>
    </AppModal>
  )
}

function ContextPanel({ open, close, classNames, part, onPartChange, panelRef, afterOpenChange }) {
  const previewTrigger = useRef(null)
  const [ready, setReady] = useState(false)
  const { message } = useDemoFeedback()
  const [attachmentName, setAttachmentName] = useState('采购说明.txt')
  const preview = part === 'preview' || part === 'return' || part === 'manual-preview'
  return (
    <>
      <AppPanel
        title="任务摘要"
        extra={
          <Button
            ref={previewTrigger}
            className={part === 'body' ? PART_HIGHLIGHT : undefined}
            onClick={(event) => {
              event.currentTarget.focus({ preventScroll: true })
              onPartChange('manual-preview')
            }}
          >
            打开附件预览
          </Button>
        }
        open={open}
        onClose={close}
        panelRef={panelRef}
        afterOpenChange={(visible) => {
          // 从用法表直接打开两层时，先确定预览关闭后的焦点。
          if (visible && preview) previewTrigger.current?.focus({ preventScroll: true })
          setReady(visible)
          afterOpenChange(visible)
        }}
        width={420}
        classNames={classNames}
      >
        <p data-sample-part="attachment-source" className={part === 'heading' ? PART_HIGHLIGHT : undefined}>PO-DEMO · 补齐采购说明</p>
        <p data-sample-part="drawer-due-date" className={part === 'body' ? PART_HIGHLIGHT : undefined}>样例交期 2026-10-24</p>
        <p>附件：{attachmentName}</p>
        <Upload
          beforeUpload={(file) => {
            if (attachmentTooLarge(file.size)) message.warning(attachmentSizeError(file.name))
            else setAttachmentName(file.name)
            return Upload.LIST_IGNORE
          }}
          showUploadList={false}
        >
          <Button>选择演示附件</Button>
        </Upload>
      </AppPanel>
      <RecordModal
        open={open && ready && preview}
        close={() => onPartChange(null)}
        classNames={part === 'preview' ? { body: PART_HIGHLIGHT } : undefined}
        markClose={part === 'return'}
      >
        <p>{attachmentName}</p>
        <p>这里只演示逐层返回，文件留在本地。</p>
      </RecordModal>
    </>
  )
}

function RecordModal({ open, close, classNames, markClose, children }) {
  return (
    <BusinessModal
      title="附件预览样例"
      open={open}
      size="recordDetails"
      classNames={classNames}
      onCancel={close}
      footer={<Button className={markClose ? PART_HIGHLIGHT : undefined} onClick={close}>关闭预览</Button>}
    >
      {children}
    </BusinessModal>
  )
}

function SessionAlertExample({ open, close, part }) {
  const delay = useDemoDelay()
  const firstAttempt = useRef(true)
  useEffect(() => {
    if (open) firstAttempt.current = true
  }, [open])
  return (
    <AlertDialog
      open={open}
      title="登录状态已失效"
      message="请重新登录后继续使用。"
      confirmText="重新登录"
      className={part ? `erp-feedback-alert-part--${part}` : undefined}
      onConfirm={part === 'action' ? async () => {
        await delay()
        if (firstAttempt.current) {
          firstAttempt.current = false
          throw new Error('Network error')
        }
      } : undefined}
      onClose={close}
    />
  )
}

const STANDALONE_OVERLAYS = {
  standard: { label: '打开标准弹窗', Component: StandardModal },
  record: { label: '打开业务弹窗', Component: RecordModal, content: '包装说明 · 演示附件 · 只读预览' },
  drawer: { label: '打开上下文面板', Component: ContextPanel },
  alert: { label: '打开会话提示', Component: SessionAlertExample },
}

const OVERLAY_PARTS = {
  heading: ['header', 'body'],
  frame: ['content'],
  footer: ['content'],
  body: ['body'],
}

function focusDrawerTarget(target) {
  if (!target?.isConnected || target === document.activeElement || target.closest('[inert]') || !target.getClientRects().length) return
  target.focus({ preventScroll: true })
}

function StandaloneOverlayExample({ type, usageId, usageRules, onEditorExample, simulating }) {
  const [open, setOpen] = useState(false)
  const [part, setPart] = useState(null)
  const scope = useOverlayScope()
  const drawerInvoker = useRef(null)
  const drawerPanel = useRef(null)
  const drawerWasOpen = useRef(false)
  const drawerOpen = type === 'drawer' && open
  const { label, Component, content } = STANDALONE_OVERLAYS[type]
  const openPart = (nextPart, button) => {
    if (nextPart === 'editor') {
      onEditorExample()
      return
    }
    // WebKit 鼠标点击按钮时未必聚焦，打开前确定关闭后要回到的入口。
    button?.focus({ preventScroll: true })
    if (type === 'drawer') drawerInvoker.current = button
    setPart(nextPart)
    setOpen(true)
  }
  const drawerCloseTarget = useCallback(() => {
    const active = document.activeElement
    const drawer = drawerPanel.current?.closest('.app-panel')
    if (active && active !== document.body && !drawer?.contains(active)) return active
    return canRestoreOverlayFocus(scope) ? drawerInvoker.current : null
  }, [scope])
  useLayoutEffect(() => {
    const wasOpen = drawerWasOpen.current
    drawerWasOpen.current = drawerOpen
    // 在面板首次挂载前关闭时也要恢复焦点。
    if (wasOpen && !drawerOpen) focusDrawerTarget(drawerCloseTarget())
  }, [drawerCloseTarget, drawerOpen])
  const fields = type === 'drawer' && part === 'heading' ? ['header']
    : type === 'drawer' && part === 'body' ? ['content'] : OVERLAY_PARTS[part]
  const classNames = fields
    ? Object.fromEntries(fields.map((name) => [name, PART_HIGHLIGHT]))
    : undefined
  const options = [
    { value: 'closed', label: '已关闭' },
    { value: 'open', label: '打开' },
    ...(type === 'drawer' ? [{ value: 'manual-preview', label: '附件预览' }] : []),
    ...(type === 'alert' ? [{ value: 'action', label: '首次确认失败' }] : []),
  ]
  const trigger = <Button onClick={(event) => openPart(null, event.currentTarget)}>{label}</Button>
  return (
    <div className="erp-feedback-example">
      {simulating && (
        <DevSimulationControls
          options={options}
          value={open ? part ?? 'open' : 'closed'}
          onChange={(next) => {
            if (next === 'closed') setOpen(false)
            else openPart(next === 'open' ? null : next, document.activeElement)
          }}
        />
      )}
      {type === 'drawer' ? <Tooltip title="单击查看已有摘要，不离开当前页面">{trigger}</Tooltip> : trigger}
      <Component
        open={open}
        close={() => setOpen(false)}
        part={part}
        classNames={classNames}
        onPartChange={setPart}
        panelRef={type === 'drawer' ? drawerPanel : undefined}
        afterOpenChange={type === 'drawer' ? (visible) => {
          if (visible || drawerWasOpen.current) return
          const target = drawerCloseTarget()
          // 收起与恢复入口之间，用户可能已将焦点移到组件搜索。
          queueMicrotask(() => {
            const current = document.activeElement
            if (!drawerWasOpen.current && (current === document.body || current === drawerInvoker.current)) {
              focusDrawerTarget(target)
            }
          })
        } : undefined}
      >
        {content && <p>{content}</p>}
      </Component>
      {usageRules && (
        <DevControlUsageTable
          id={usageId}
          rows={usageRules}
          hint="点整行可打开样例并高亮对应部位"
          activeTarget={part}
          dialogTargets={usageRules.map((row) => row[3]).filter((target) => target !== 'editor')}
          onLocate={openPart}
        />
      )}
    </div>
  )
}

function DangerConfirmExample({ usageExample, onDialogClose, simulating }) {
  const [confirming, setConfirming] = useState(false)
  const modal = useModal()
  const [voided, setVoided] = useState(false)
  const confirmation = useRef(null)
  useEffect(() => () => confirmation.current?.destroy(), [])
  const confirmVoid = useCallback((part) => {
    if (confirmation.current) return
    setConfirming(true)
    confirmation.current = modal.confirm({
      maskClosable: true,
      title: <span data-sample-part="danger-title">作废样例草稿 PO-DEMO？</span>,
      content: <span data-sample-part="danger-description">仅终止这份尚未生效的样例草稿，库存保持原值。作废后可重新新建。</span>,
      okText: '作废草稿',
      cancelText: <span data-sample-part={part === 'danger-cancel' ? 'danger-cancel' : undefined}>保留草稿</span>,
      okButtonProps: { danger: true },
      onOk: () => setVoided(true),
      afterClose: () => {
        setConfirming(false)
        confirmation.current = null
        if (part) onDialogClose?.()
      },
    })
  }, [modal, onDialogClose])
  useLayoutEffect(() => {
    if (usageExample === 'danger-result') setVoided(true)
    if (usageExample === 'danger-consequence' || usageExample === 'danger-cancel') confirmVoid(usageExample)
  }, [confirmVoid, usageExample])
  return (
    <div className="erp-feedback-example" data-feedback-example="danger-confirm">
      {simulating && (
        <DevSimulationControls
          options={['未生效', '待确认', '已作废']}
          value={confirming ? '待确认' : voided ? '已作废' : '未生效'}
          onChange={(next) => {
            setVoided(next === '已作废')
            if (next === '待确认') confirmVoid()
          }}
        />
      )}
      <Space wrap>
        <Button
          danger
          disabled={voided}
          data-sample-part="danger-trigger"
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true })
            confirmVoid()
          }}
        >
          危险操作确认
        </Button>
        <Button onClick={() => setVoided(false)}>重置草稿</Button>
      </Space>
      <p role="status" data-sample-part="danger-result">样例草稿：{voided ? '已作废' : '未生效'}</p>
    </div>
  )
}

const FEEDBACK_SCENES = {
  editor: { label: '编辑与提交', Component: EditorExample },
  feedback: { label: '消息与恢复', Component: FeedbackExample },
  drawer: { label: '详情分栏', Component: (props) => <StandaloneOverlayExample type="drawer" {...props} /> },
  'danger-confirm': { label: '危险操作确认', Component: DangerConfirmExample },
}
const SCENE_OPTIONS = Object.entries(FEEDBACK_SCENES).map(([value, { label }]) => ({ value, label }))

function Examples({ topic, size }) {
  const initial =
    topic === 'feedback'
      ? 'feedback'
      : topic === 'closing'
        ? 'drawer'
        : 'editor'
  const [scene, setScene] = useState(initial)
  const { Component } = FEEDBACK_SCENES[scene]
  return (
    <section className="erp-feedback-examples" aria-label="真实共享组件演示">
      <div className="erp-feedback-example-heading">
        <strong>动手试一试</strong>
        <Segmented
          aria-label="反馈演示场景"
          value={scene}
          onChange={setScene}
          options={SCENE_OPTIONS}
        />
      </div>
      <Component size={size} />
    </section>
  )
}

export default function DevUIFeedbackExamples({ sample, ...props }) {
  const Sample = FEEDBACK_SCENES[sample]?.Component
  const host = useOverlayScope()?.host
  const getContainer = host ? () => host : undefined
  return (
    <App message={{ ...MESSAGE_CONFIG, getContainer }} notification={{ ...NOTIFICATION_CONFIG, getContainer }}>
      <div className="erp-feedback-panel-example">
        <SidePanelLayout>
          {Sample ? <Sample {...props} /> : sample ? <StandaloneOverlayExample type={sample} {...props} /> : <Examples {...props} />}
        </SidePanelLayout>
      </div>
    </App>
  )
}
