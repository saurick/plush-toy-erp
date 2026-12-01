import React, { useState } from 'react'
import { Button, Typography } from 'antd'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import { DEV_DELIVERY_TARGETS } from '../../config/devDelivery.mjs'
import { WorkbenchFacts, WorkbenchNotice } from '../../components/WorkbenchPattern.jsx'
import { downloadCustomerConfigFile } from './customerConfigDownload.mjs'

export default function CustomerFlowCandidateReceipt({ candidate }) {
  const [target, setTarget] = useState('')
  const filename = `${candidate.previewRevision}-process-candidate.json`
  const supportedRelease = candidate.customerKey === 'yoyoosun' && Boolean(candidate.baseReleaseRevision)
  const outputDirectory = `output/customers/${candidate.customerKey}/process-candidates/${candidate.previewRevision}`
  const manifestPath = `${outputDirectory}/customer-config-runtime-manifest.json`
  const compile = `node scripts/qa/customer-config-runtime-manifest.mjs --customer ${candidate.customerKey} --mode ${supportedRelease ? 'compile' : 'preview'} --process-candidate "$HOME/Downloads/${filename}" --out ${manifestPath}`
  const plan = target && `node scripts/deploy/customer-config-release-execute.mjs --customer ${candidate.customerKey} --deployment-target ${target} --manifest ${manifestPath} --out ${outputDirectory}/plan/${target}`
  return (
    <section className="erp-dev-reading-section" aria-label="候选编译与计划">
      <WorkbenchNotice
        tone="success"
        title="流程候选已通过登记合同校验"
        description={`预览版本 ${candidate.previewRevision}`}
        action={(
          <Button onClick={() => downloadCustomerConfigFile(new Blob([JSON.stringify(candidate, null, 2)], { type: 'application/json' }), filename)}>
            下载流程候选
          </Button>
        )}
      />
      <p>从仓库根目录执行，候选文件按实际下载路径读取。</p>
      <WorkbenchFacts
        items={[
          { label: supportedRelease ? '正式编译' : '预览编译', value: <Typography.Paragraph code copyable>{compile}</Typography.Paragraph> },
          ...(supportedRelease ? [
            {
              label: '计划目标',
              value: (
                <AppSelect
                  aria-label="选择计划目标"
                  value={target || null}
                  options={DEV_DELIVERY_TARGETS.map(({ key, shortLabel }) => ({ value: key, label: shortLabel }))}
                  placeholder="选择一个目标"
                  onChange={(value) => setTarget(value || '')}
                />
              ),
            },
            ...(plan ? [{ label: '本地计划', value: <Typography.Paragraph code copyable>{plan}</Typography.Paragraph> }] : []),
          ] : []),
        ]}
      />
      {supportedRelease ? <p>本地计划读同一份编译清单，记录目标、配置版本和文件摘要。工作台的常规发布交接仍读取登记包，正式发布须另行核对该清单的目标证据。</p> : null}
    </section>
  )
}
