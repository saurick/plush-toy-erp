import React, { useLayoutEffect, useRef } from 'react'
import { Button } from 'antd'
import {
  BgColorsOutlined,
  CheckCircleFilled,
  FileTextOutlined,
  PrinterOutlined,
  ReadOutlined,
  TableOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import { useSearchParams, useOutletContext } from 'react-router-dom'
import { revealChildInScrollContainer } from '@/common/components/scroll/revealChildInScrollContainer.mjs'
import Directory, { DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import { PageHeaderCard } from '../components/business-list/BusinessListLayout.jsx'
import { message } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { printTemplateCatalog } from '../config/printTemplates.mjs'
import PrintTemplateGuide, { PrintDirectoryPaper } from '../components/print/PrintTemplateGuide.jsx'
import '../styles/app/print-template-guide.css'
import {
  PRINT_WORKSPACE_DRAFT_MODE,
  PRINT_WORKSPACE_ENTRY_SOURCE,
  isSupportedPrintWorkspaceTemplate,
  openPrintWorkspaceWindow,
  resolvePrintWorkspaceEntrySource,
  resolvePrintWorkspaceDraftMode,
} from '../utils/printWorkspace.js'

const PRINT_TEMPLATE_ICONS = {
  'material-purchase-contract': FileTextOutlined,
  'processing-contract': ToolOutlined,
  'engineering-material-detail': TableOutlined,
  'engineering-color-card': BgColorsOutlined,
  'engineering-work-instruction': ReadOutlined,
}

export default function PrintCenterPage() {
  const { adminProfile } = useOutletContext() || {}
  const draftScope = {
    accountKey: adminProfile?.id,
    customerKey: adminProfile?.effective_session?.customer?.key || '',
    configRevision: adminProfile?.effective_session?.config_revision || '',
  }
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedTemplateKey = String(searchParams.get('template') || '').trim()
  const requestedEntrySource = resolvePrintWorkspaceEntrySource(searchParams)
  const requestedDraftMode =
    requestedEntrySource === PRINT_WORKSPACE_ENTRY_SOURCE.MENU
      ? PRINT_WORKSPACE_DRAFT_MODE.FRESH
      : resolvePrintWorkspaceDraftMode(searchParams)
  const activeKey = isSupportedPrintWorkspaceTemplate(requestedTemplateKey)
    ? requestedTemplateKey
    : printTemplateCatalog[0]?.key || ''

  const directoryRef = useRef(null)
  useLayoutEffect(() => {
    const directory = directoryRef.current
    const selected = directory.querySelector('[aria-pressed="true"]')
    if (!selected) return
    const reveal = () => revealChildInScrollContainer(directory, selected)
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(directory)
    observer.observe(selected)
    return () => observer.disconnect()
  }, [activeKey])

  const activeTemplate = printTemplateCatalog.find(
    (item) => item.key === activeKey
  )
  const selectTemplate = (template) => {
    const nextSearchParams = new URLSearchParams(searchParams)
    nextSearchParams.set('template', template.key)
    setSearchParams(nextSearchParams, { replace: true })
  }

  const handleOpenEditablePrint = (templateKey) => {
    try {
      if (isSupportedPrintWorkspaceTemplate(templateKey)) {
        openPrintWorkspaceWindow(templateKey, {
          ...draftScope,
          entrySource: requestedEntrySource,
          draftMode: requestedDraftMode,
        })
        return
      }
      window.location.assign(`/erp/print-center/${templateKey}`)
    } catch (error) {
      message.error(getActionErrorMessage(error, '打开模板'))
    }
  }

  return (
    <div className="erp-business-page-layout erp-print-center-page erp-template-center">
      <PageHeaderCard compact title="模板打印中心" />
      <PrintTemplateGuide
        template={activeTemplate}
        action={(
          <Button
            type="primary"
            icon={<PrinterOutlined aria-hidden="true" />}
            onClick={() => handleOpenEditablePrint(activeKey)}
          >
            打开编辑与打印
          </Button>
        )}
      >
        <Directory ref={directoryRef} className="erp-print-center-nav-panel" aria-label="打印模板目录" title={<strong>打印模板目录</strong>}>
          <div className="erp-directory-list erp-print-center-template-list">
            {printTemplateCatalog.map((template) => {
              const isActive = template.key === activeTemplate.key
              const TemplateIcon =
                PRINT_TEMPLATE_ICONS[template.key] || FileTextOutlined
              return (
                <div className="erp-template-choice" key={template.key}>
                  <PrintDirectoryPaper template={template} />
                  <DirectoryItem
                    className="erp-print-center-template-btn"
                    aria-pressed={isActive}
                    onClick={() => selectTemplate(template)}
                    onDoubleClick={() => handleOpenEditablePrint(template.key)}
                  >
                    <span className="erp-print-center-template-title">
                      <TemplateIcon
                        className="erp-print-center-template-icon"
                        aria-hidden="true"
                      />
                      <span>{template.title}</span>
                    </span>
                    {isActive ? <CheckCircleFilled aria-hidden="true" /> : null}
                  </DirectoryItem>
                </div>
              )
            })}
          </div>
        </Directory>
      </PrintTemplateGuide>
    </div>
  )
}
