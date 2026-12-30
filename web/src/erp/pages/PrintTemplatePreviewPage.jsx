import React from 'react'
import { Alert, Button, Card, Space, Typography } from 'antd'
import { PrinterOutlined } from '@ant-design/icons'
import { Link, Navigate, useParams, useOutletContext } from 'react-router-dom'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import PrintTemplateRenderer from '../components/print/PrintTemplateRenderer.jsx'
import { printTemplateCatalog } from '../config/printTemplates.mjs'
import {
  buildPrintCenterPath,
  isSupportedPrintWorkspaceTemplate,
  openPrintWorkspaceWindow,
} from '../utils/printWorkspace.js'

const { Text, Title } = Typography

export default function PrintTemplatePreviewPage() {
  const { adminProfile } = useOutletContext() || {}
  const draftScope = {
    accountKey: adminProfile?.id,
    customerKey: adminProfile?.effective_session?.customer?.key || '',
    configRevision: adminProfile?.effective_session?.config_revision || '',
  }
  const { templateKey } = useParams()
  const [failure, setFailure] = React.useState(null)
  const template = printTemplateCatalog.find((item) => item.key === templateKey)

  if (!template) {
    return <Navigate to="/erp/print-center" replace />
  }

  const openWorkspace = () => {
    setFailure(null)
    try {
      openPrintWorkspaceWindow(template.key, draftScope)
    } catch (error) {
      const message = getActionErrorMessage(error, '打开打印窗口', { fallback: '打印窗口未打开，请允许本站弹窗后重试' })
      setFailure({ key: template.key, message })
    }
  }
  const supportsWorkspace = isSupportedPrintWorkspaceTemplate(template.key)

  return (
    <Card className="erp-page-card" variant="borderless">
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        <div>
          <Text className="erp-print-center-detail-eyebrow">
            {supportsWorkspace ? '模板预览入口' : '模板预览'}
          </Text>
          <Title level={3} className="erp-print-center-section-title">
            {template.title}
          </Title>
        </div>

        <div className="erp-print-center-note-list">
          {(template.helpNotes || template.notes || []).map((note) => (
            <div key={note} className="erp-print-center-note-item">
              <span className="erp-print-center-note-dot" />
              <Text className="erp-print-center-note-text">{note}</Text>
            </div>
          ))}
        </div>

        {supportsWorkspace ? (
          <>
            {failure?.key === template.key && (
              <Alert
                type="error"
                showIcon
                message={failure.message}
                action={<Button onClick={openWorkspace}>重试打开打印窗口</Button>}
              />
            )}
            <Space wrap>
              <Button
                type="primary"
                icon={<PrinterOutlined />}
                onClick={openWorkspace}
              >
                打开可编辑打印窗口
              </Button>
              <Link to={buildPrintCenterPath(template.key)}>返回打印中心</Link>
            </Space>
            <PrintTemplateRenderer template={template} />
          </>
        ) : (
          <>
            <div className="rounded-3xl border border-amber-300/20 bg-amber-300/10 px-4 py-3 text-sm leading-6 text-amber-50">
              当前模板支持固定预览和浏览器打印；如需业务数据，请从对应业务页面打开模板。
            </div>
            <PrintTemplateRenderer template={template} />
            <Link to={buildPrintCenterPath(template.key)}>返回打印中心</Link>
          </>
        )}
      </Space>
    </Card>
  )
}
