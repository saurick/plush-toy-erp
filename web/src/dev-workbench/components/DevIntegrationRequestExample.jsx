import { useState } from 'react'
import { Button } from 'antd'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import { RpcErrorCode } from '@/common/consts/errorCodes.generated.js'
import { WorkbenchFacts, WorkbenchSection } from './WorkbenchPattern.jsx'

const EXAMPLES = [
  { key: 'valid', label: '正常提交', code: RpcErrorCode.OK, detail: '确认权限、仓库和质检条件后，返回已过账的采购入库单。' },
  { key: 'permission', label: '无权限', code: RpcErrorCode.PERMISSION_DENIED, detail: '缺少确认入库权限，停止办理。' },
  { key: 'state', label: '状态条件不满足', code: RpcErrorCode.INVALID_PARAM, detail: '单据状态不允许确认入库，保留原单并重新读取。' },
  { key: 'replay', label: '重复确认', code: RpcErrorCode.OK, detail: '相同入库单已过账时读回原结果。库存流水沿用首次结果。' },
]

export default function DevIntegrationRequestExample({ documentation, onSequence, sequenceRef, remembered }) {
  const [scenario, setScenario] = useState(remembered?.current?.scenario || EXAMPLES[0].key)
  const [result, setResult] = useState(remembered?.current?.result || null)
  const readResult = () => {
    const next = EXAMPLES.find(({ key }) => key === scenario)
    setResult(next)
    if (remembered) remembered.current = { scenario, result: next }
  }
  return (
    <WorkbenchSection flat title="接入验证示例" description="使用生成合同的模拟报文，在当前页面模拟读回。">
      <AppSelect
        label="验证场景"
        aria-label="接入验证场景"
        options={EXAMPLES.map(({ key, label }) => ({ value: key, label }))}
        value={scenario}
        onChange={(next) => {
        const key = next || EXAMPLES[0].key
        setScenario(key)
        setResult(null)
        if (remembered) remembered.current = { scenario: key, result: null }
      }}
      />
      <Button onClick={readResult}>查看示例结果</Button>
      <Button ref={sequenceRef} type="link" onClick={onSequence}>查看请求时序</Button>
      {result ? (
        <div role="status">
          <WorkbenchFacts items={[
            { label: '验证场景', value: result.label },
            { label: '示例响应码', value: <code>{result.code}</code> },
            { label: '页面应核对', value: result.detail },
          ]}
          />
          {result.code === RpcErrorCode.OK && documentation?.response?.example ? (
            <pre className="erp-dev-integration__example"><code>{JSON.stringify(documentation.response.example, null, 2)}</code></pre>
          ) : null}
        </div>
      ) : null}
    </WorkbenchSection>
  )
}
