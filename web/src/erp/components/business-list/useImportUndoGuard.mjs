import { useEffect, useRef } from 'react'
import { Form } from 'antd'

// useWatch 在首次挂载时注册选择器，连续导入时仍须核对最新一次的快照。
// 只订阅能否撤销的变化，失效后停止序列化；撤销动作仍要用当前表单独立核验。
export default function useImportUndoGuard(form, undo, setUndo, canUndo) {
  const pending = useRef(null)
  pending.current = undo && !undo.invalidated ? undo : null
  const changed = Form.useWatch(
    (values) => Boolean(pending.current && !canUndo(pending.current, values)),
    { form, preserve: true }
  )
  useEffect(() => {
    if (!undo || undo.invalidated || canUndo(undo, form.getFieldsValue(true))) return
    setUndo?.((current) => current === undo ? { ...current, invalidated: true } : current)
  }, [changed, form, undo, setUndo, canUndo])
}
