import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from 'antd'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import RemoteReferenceSelectControl from '@/erp/components/RemoteReferenceSelectControl.jsx'
import RemoteReferencePickerControl from '@/erp/components/RemoteReferencePickerControl.jsx'

const MATERIALS = Array.from({ length: 12 }, (_, index) => ({
  id: index + 1,
  code: `MAT-DEMO-${String(index + 1).padStart(2, '0')}`,
  name: index === 0 ? '短毛绒' : `演示材料 ${index + 1}`,
  active: index !== 2,
}))
const MATERIAL_RECORDS = [
  ...MATERIALS,
  ...Array.from({ length: 108 }, (_, index) => ({
    id: index + 13, code: `MAT-DEMO-${index + 13}`, name: `演示材料 ${index + 13}`, active: true,
  })),
]
const MATERIAL_COLUMNS = [
  { title: '材料编号', dataIndex: 'code', width: 180 },
  { title: '材料名称', dataIndex: 'name' },
]
const SUPPLIERS = [
  { id: 1, code: 'SUP-DEMO-01', name: '春禾辅料' },
  { id: 2, code: 'SUP-DEMO-02', name: '云帆织造' },
  { id: 3, code: 'SUP-DEMO-03', name: '青桐包装' },
]

function readDemoPage(records, kind, { keyword = '', offset = 0, limit }) {
  const matches = records.filter(({ code, name }) => `${code} ${name}`.toLowerCase().includes(keyword.toLowerCase()))
  return { [kind]: matches.slice(offset, offset + limit), total: matches.length, offset, limit }
}

const supplierDescriptor = {
  list: async (query) => readDemoPage(SUPPLIERS, 'suppliers', query),
  option: ({ id, name }) => ({ value: id, label: name }),
}
const readSupplierIDs = async (_kind, ids) => ({ suppliers: SUPPLIERS.filter(({ id }) => ids.includes(id)) })

export function SupplierSelectExample({ usageExample, onDialogClose, active }) {
  const [supplier, setSupplier] = useState()
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    if (usageExample === 'supplier-search') setOpen(true)
    if (usageExample === 'supplier-clear') {
      setOpen(false)
      setSupplier(SUPPLIERS[0].id)
    }
  }, [usageExample])
  return (
    <div className="erp-control-example-stack">
      <div className="erp-control-input-field erp-control-reference-field" data-sample-part="supplier-select">
        <label htmlFor="demo-source-supplier">演示供应商</label>
        <RemoteReferenceSelectControl
          id="demo-source-supplier"
          label="演示供应商"
          referenceType="suppliers"
          descriptor={supplierDescriptor}
          readByIDs={readSupplierIDs}
          placeholder="按名称或编号选择"
          value={supplier}
          onChange={setSupplier}
          open={active !== false && open}
          onOpenChange={(next) => {
            setOpen(next)
            if (!next && usageExample === 'supplier-search') onDialogClose?.()
          }}
          popupMatchSelectWidth
          showSearch
          options={SUPPLIERS.map(({ id, name }) => ({ value: id, label: name }))}
        />
      </div>
      <div><output aria-label="供应商选择结果" data-sample-part="supplier-result">{SUPPLIERS.find(({ id }) => id === supplier)?.name ?? '尚未选择供应商'}</output></div>
    </div>
  )
}

export default function SourcePickerExample({ usageExample, onDialogClose, active, appendSelection = false }) {
  const [open, setOpen] = useState(false)
  const [state, setState] = useState('ready')
  const [selected, setSelected] = useState([])
  const nextRead = useRef('ready')
  const start = (mode) => {
    nextRead.current = mode
    setOpen(true)
  }
  const close = () => {
    setOpen(false)
    onDialogClose?.()
  }
  const readMaterials = useCallback(async (query, { signal }) => {
    const mode = nextRead.current
    if (mode === 'error') {
      nextRead.current = 'ready'
      throw new Error('演示读取失败，保留上次清单。')
    }
    if (mode === 'loading') {
      await new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
      })
    }
    if (mode === 'empty') {
      nextRead.current = 'ready'
      return readDemoPage([], 'materials', query)
    }
    return readDemoPage(mode === 'many' ? MATERIAL_RECORDS : MATERIALS, 'materials', query)
  }, [])
  const descriptor = useMemo(() => ({ list: readMaterials }), [readMaterials])
  useLayoutEffect(() => {
    if (!usageExample?.startsWith('source-')) return
    setState(usageExample === 'source-error' ? 'error' : 'ready')
    const mode = { 'source-error': 'error', 'source-many': 'many' }[usageExample] ?? 'ready'
    if (usageExample !== 'source-clear-result') start(mode)
    if (['source-close', 'source-clear-result'].includes(usageExample)) {
      setSelected((current) => current.length ? current : [MATERIALS[0]])
    }
  }, [usageExample])

  return (
    <div className="erp-control-example-stack">
      <Segmented
        aria-label="来源清单状态"
        value={state}
        disabled={open}
        onChange={setState}
        options={[
          { value: 'ready', label: '正常' },
          { value: 'loading', label: '加载中' },
          { value: 'empty', label: '空列表' },
          { value: 'error', label: '读取失败' },
        ]}
      />
      <div className="erp-control-example-row">
        <Button onClick={() => start(state)}>选择演示材料</Button>
        <Button data-sample-part="source-clear" onClick={() => setSelected([])} disabled={!selected.length}>
          清空演示结果
        </Button>
      </div>
      <output aria-label="来源选择示例结果">
        {selected.length
          ? `已添加 ${selected.length} 条：${selected.map((row) => row.name).join('、')}`
          : '尚未添加材料'}
      </output>
      <RemoteReferencePickerControl
        open={active !== false && open}
        referenceType="materials"
        descriptor={descriptor}
        pageSize={5}
        title="从演示材料库添加"
        description="本地模拟按页读取。搜索和翻页都保留已选记录。"
        columns={MATERIAL_COLUMNS}
        importText="添加到演示结果"
        searchPlaceholder="搜索演示材料"
        getSelectedLabel={(row) => row.name}
        isRowDisabled={(row) => !row.active}
        getRowDisabledReason={(row) => (row.active ? '' : '演示材料已停用')}
        emptyDescription="暂无可选演示材料"
        onCancel={close}
        onImport={(rows) => {
          setSelected((previous) => appendSelection
            ? [...new Map([...previous, ...rows].map((row) => [row.id, row])).values()]
            : rows
          )
          close()
        }}
      />
    </div>
  )
}
