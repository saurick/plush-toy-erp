import { useState } from 'react'
import { Button } from 'antd'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import { RpcErrorCode } from '@/common/consts/errorCodes.generated.js'
import { WorkbenchFacts, WorkbenchSection } from './WorkbenchPattern.jsx'

const EXAMPLES = [
  { key: 'valid', label: '正常提交', code: RpcErrorCode.OK, detail: '首次入库只处理本次满足条件的行。按明细核对实际入库数量和待检数量。' },
  { key: 'permission', label: '无权限', code: RpcErrorCode.PERMISSION_DENIED, detail: '缺少确认入库权限，停止办理。' },
  { key: 'state', label: '状态条件不满足', code: RpcErrorCode.INVALID_PARAM, detail: '单据状态不允许确认入库，保留原单并重新读取。' },
  { key: 'more', label: '分批继续入库', code: RpcErrorCode.OK, detail: '原单已有入库行，待检行后来合格。仓库范围、采购余量及应付依赖核对通过后，仅新增合格行写入流水。应付仍需独立确认。' },
  { key: 'replay', label: '重复确认', code: RpcErrorCode.OK, detail: '已有入库流水且无新增合格行，只读回已有入库结果。已入库行不重复写入。' },
]

export default function DevIntegrationRequestExample({ documentation, remembered }) {
  const [scenario, setScenario] = useState(remembered?.current?.scenario || EXAMPLES[0].key)
  const [result, setResult] = useState(remembered?.current?.result || null)
  const readResult = () => {
    const next = EXAMPLES.find(({ key }) => key === scenario)
    setResult(next)
    if (remembered) remembered.current = { scenario, result: next }
  }
  return (
    <WorkbenchSection flat title="接入验证示例" description="仅演示判断条件，不提交请求。单头已过账只说明至少一行已入库。">
      <FilterChipGroup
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
      {result ? (
        <div role="status">
          <WorkbenchFacts items={[
            { label: '验证场景', value: result.label },
            { label: '示例响应码', value: <code>{result.code}</code> },
            { label: '页面应核对', value: result.detail },
          ]}
          />
          {result.key !== 'more' && result.code === RpcErrorCode.OK && documentation?.response?.example ? (
            <pre className="erp-dev-integration__example"><code>{JSON.stringify(documentation.response.example, null, 2)}</code></pre>
          ) : null}
        </div>
      ) : null}
    </WorkbenchSection>
  )
}
