import { useEffect } from 'react'
import { message } from '@/common/utils/antdApp'
import { applyBusinessFormReadback } from '../utils/businessFormReadback.mjs'
import { suggestBusinessNumber } from '../api/masterDataOrderApi.mjs'

// 建议号不预占。导入、关联带入和用户自行填写的编号优先。
export default function useSuggestedNumber(form, creating, kind, field) {
  useEffect(() => {
    if (!creating || !kind || form.getFieldValue(field)) return
    const controller = new AbortController()
    suggestBusinessNumber(kind, { signal: controller.signal }).then((number) => {
      if (!controller.signal.aborted && !form.getFieldValue(field) && !form.isFieldTouched(field)) {
        applyBusinessFormReadback(form, { [field]: number })
      }
    }).catch(() => {
      if (!controller.signal.aborted) message.warning('未能读取建议编号，请手动填写或重新打开新建表单')
    })
    return () => controller.abort()
  }, [form, creating, kind, field])
}
