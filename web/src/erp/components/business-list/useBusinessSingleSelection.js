import { useCallback, useState } from 'react'

// 只保留选择键。刷新后的状态、金额和权限判断始终使用当前页的记录。
export default function useBusinessSingleSelection(rows, rowKey = 'id', busy = false) {
  const [key, setKey] = useState(null)
  const clear = useCallback(() => setKey(null), [])
  const readKey = typeof rowKey === 'function' ? rowKey : (row) => row[rowKey]
  const record = key == null ? null : rows.find((row) => readKey(row) === key) ?? null
  return {
    record,
    clear,
    rowSelection: {
      type: 'radio',
      selectedRowKeys: record ? [key] : [],
      getCheckboxProps: () => ({ disabled: busy }),
      onChange: ([next]) => { if (!busy) setKey(next) },
    },
  }
}
