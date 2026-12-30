import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { Button, ConfigProvider, Form, Input, Space, Tag } from 'antd'
import AppTable from '../../src/common/components/table/AppTable'
import { AppMatrixTable, AppReadTable } from '../../src/common/components/table/AppReadTable.jsx'
import ERPThemeToggle from '../../src/common/components/theme/ERPThemeToggle'
import { ERPThemeProvider, useERPTheme } from '../../src/common/theme/erpTheme'
import { createERPAntdTheme } from '../../src/common/theme/erpAntdTheme.mjs'
import { BusinessDataTable } from '../../src/erp/components/business-list/BusinessListLayout'
import { ColumnOrderModal } from '../../src/erp/components/business-list/ColumnOrderModal'
import BusinessTextArea from '../../src/erp/components/business-list/BusinessTextArea'
import BusinessLineItemsTable, {
  BusinessLineItemRow,
} from '../../src/erp/components/business-list/BusinessLineItemsTable'
import EngineeringMaterialSummarySheet from '../../src/erp/components/sales-orders/EngineeringMaterialSummarySheet'
import BusinessCompactFieldTable, {
  BusinessCompactFieldRow,
} from '../../src/erp/components/business-list/BusinessCompactFieldTable'
import ContactFormList from '../../src/erp/components/master-data/ContactFormList'
import { applyModuleColumnOrder } from '../../src/erp/utils/moduleTableColumns.mjs'
import 'antd/dist/reset.css'
import '../../src/erp/styles/app.css'
import '../../src/erp/components/sales-orders/EngineeringMaterialRequest.css'
import '../../src/dev-workbench/styles/index.css'

const renderExpandedNote = (row) => <p>{row.note}</p>

const rows = [
  {
    key: 1,
    code: 'MAT-001',
    name: '黑色毛绒',
    unit: 'Y',
    quantity: 434.36,
    status: '待审核',
    note: '需要逐项核对规格、数量与厂商，备注较长时应保持完整阅读。'.repeat(3),
  },
  {
    key: 2,
    code: 'MAT-002',
    name: '透明胶按扣（过美规）',
    unit: '套',
    quantity: 10244,
    status: '已批准',
    note: '公扣、母扣各一个为一套。',
  },
]
const columns = [
  {
    title: '材料编号',
    dataIndex: 'code',
    key: 'code',
    width: 180,
    fixed: 'left',
    copyable: true,
  },
  {
    title: '品名',
    dataIndex: 'name',
    key: 'name',
    width: 220,
    align: 'left',
    copyable: true,
  },
  { title: '单位', dataIndex: 'unit', key: 'unit', width: 130 },
  {
    title: '数量',
    dataIndex: 'quantity',
    key: 'quantity',
    width: 90,
    align: 'right',
    sorter: (a, b) => a.quantity - b.quantity,
  },
  {
    title: '状态',
    dataIndex: 'status',
    key: 'status',
    width: 160,
    render: (value) => <Tag>{value}</Tag>,
  },
  { title: '备注', dataIndex: 'note', key: 'note', width: 280, align: 'left' },
]
const request = {
  order_no: 'SO-TABLE-QA',
  items: rows.map((row) => ({
    material_id: row.key,
    unit_id: row.key,
    material_name: row.name,
    unit_name: row.unit,
    spec: row.key === 1 ? '51"' : '10mm',
    supplier_item_no: 'TEST-001',
    supplier_name: '模拟厂商',
    required_quantity: String(row.quantity),
  })),
  sources: rows.map((row) => ({
    material_id: row.key,
    unit_id: row.key,
    sales_order_item_id: 1,
    bom_item_id: row.key,
    product_name: '模拟毛绒产品',
    line_no: 1,
    material_note: row.note,
    bom_version: 'V1',
    position: '面料',
    piece_count: '1',
    unit_usage: '0.5',
    loss_rate: '0.03',
    production_quantity: '100',
    total_usage: '51.5',
  })),
  inventory_reference: {
    status: 'AVAILABLE',
    scope: 'ALL',
    as_of: '2026-09-15T00:00:00Z',
    items: [],
  },
}

function Fixture() {
  const [contactForm] = Form.useForm()
  const { isDark: dark, setThemeMode, accent, appearance } = useERPTheme()
  const [mobile, setMobile] = useState(false)
  const [empty, setEmpty] = useState(false)
  const [order, setOrder] = useState(columns.map((column) => column.key))
  const [columnPanelOpen, setColumnPanelOpen] = useState(false)
  const [textAreaState, setTextAreaState] = useState(0)
  const [textAreaPlaceholder, setTextAreaPlaceholder] = useState(false)
  const [selected, setSelected] = useState([])
  const [radioSelected, setRadioSelected] = useState([])
  const [opened, setOpened] = useState('')
  const listColumns = applyModuleColumnOrder(columns, order).map((column) => ({
    ...column,
    title: (
      <span className="erp-module-column-header-text">{column.title}</span>
    ),
  }))
  return (
    <ConfigProvider
      theme={createERPAntdTheme({ isDark: dark, accent, density: appearance.density })}
    >
      <main
        style={{
          padding: 16,
          display: 'grid',
          gap: 24,
          minWidth: 0,
          color: 'var(--erp-text, #17231c)',
        }}
      >
        <Space wrap>
          <Button
            id="toggle-theme"
            onClick={() => setThemeMode(dark ? 'light' : 'dark')}
          >
            切换主题
          </Button>
          <Button id="toggle-mobile" onClick={() => setMobile(!mobile)}>
            切换手机查看
          </Button>
          <Button id="toggle-empty" onClick={() => setEmpty(!empty)}>
            切换空表
          </Button>
          <Button onClick={() => setColumnPanelOpen(true)}>列设置</Button>
          <ERPThemeToggle />
          <output id="selection-count">{selected.length}</output>
          <output id="opened-record">{opened}</output>
        </Space>
        <ColumnOrderModal
          open={columnPanelOpen}
          columns={columns}
          order={order}
          onChange={setOrder}
          onClose={() => setColumnPanelOpen(false)}
        />
        <section id="business-table" style={{ minWidth: 0 }}>
          <h2>业务列表</h2>
          <BusinessDataTable
            rowKey="key"
            columns={listColumns}
            dataSource={empty ? [] : rows}
            pagination={false}
            rowSelection={{ selectedRowKeys: selected, onChange: setSelected }}
            onOpenRecord={(row) => setOpened(row.code)}
          />
        </section>
        <section id="selection-table" style={{ minWidth: 0 }}>
          <h2>单选与固定表格布局</h2>
          <output id="radio-selection-count">{radioSelected.length}</output>
          <AppTable
            rowKey="key"
            columns={[columns[0], columns[4], columns[1]]}
            dataSource={empty ? [] : rows}
            pagination={false}
            tableLayout="fixed"
            scroll={{ x: 612 }}
            rowSelection={{
              type: 'radio',
              selectedRowKeys: radioSelected,
              onChange: setRadioSelected,
              getCheckboxProps: (row) => ({ disabled: row.key === 2 }),
            }}
          />
        </section>
        <section
          id="plain-table"
          className="erp-dev-quality-history"
          style={{ minWidth: 0 }}
        >
          <h2>弹窗与控制台共用表格</h2>
          <AppTable
            rowKey="key"
            columns={[
              {
                title: '材料资料',
                children: columns
                  .slice(0, 3)
                  .map((column) => ({ ...column, fixed: undefined })),
              },
              columns[3],
              {
                ...columns[4],
                filters: [
                  { text: '待审核', value: '待审核' },
                  { text: '已批准', value: '已批准' },
                ],
                onFilter: (value, row) => row.status === value,
              },
              { ...columns[5], title: '备注 / 需要核对的详细说明' },
            ]}
            dataSource={rows}
            pagination={false}
            scroll={{ x: 1150 }}
            expandable={{ expandedRowRender: renderExpandedNote }}
            summary={() => (
              <AppTable.Summary>
                <AppTable.Summary.Row>
                  <AppTable.Summary.Cell index={0} colSpan={4}>
                    合计
                  </AppTable.Summary.Cell>
                  <AppTable.Summary.Cell index={4} align="right">
                    10678.36
                  </AppTable.Summary.Cell>
                  <AppTable.Summary.Cell index={5} colSpan={2}>
                    两项材料
                  </AppTable.Summary.Cell>
                </AppTable.Summary.Row>
              </AppTable.Summary>
            )}
          />
        </section>
        <section
          id="material-table"
          className={mobile ? 'erp-material-task-action--mobile' : ''}
          style={{ minWidth: 0 }}
        >
          <h2>材料汇总明细</h2>
          <EngineeringMaterialSummarySheet
            request={request}
            mobile={mobile}
            onReload={() => {}}
          />
        </section>
        <section id="native-table" style={{ minWidth: 0 }}>
          <h2>单据编辑明细</h2>
          <Form className="erp-business-form">
            <BusinessLineItemsTable
              columns={[
                { label: '品名', width: 220 },
                { label: '数量', width: 130 },
              ]}
            >
              <BusinessLineItemRow
                index={0}
                cells={[
                  <Form.Item key="name" name="name" initialValue="黑色毛绒">
                    <Input aria-label="编辑品名" />
                  </Form.Item>,
                  <Form.Item key="number" name="quantity" initialValue="434.36">
                    <Input aria-label="编辑数量" inputMode="decimal" />
                  </Form.Item>,
                ]}
                actions={<Button>移除</Button>}
              >
                <p>补充信息中的长说明保持易读。</p>
              </BusinessLineItemRow>
              <BusinessLineItemRow
                index={1}
                cells={[
                  <Form.Item key="name" name="secondName" initialValue="第二条明细的长名称毛绒材料">
                    <Input aria-label="第二条编辑品名" />
                  </Form.Item>,
                  <Form.Item key="number" name="secondQuantity" initialValue="28">
                    <Input aria-label="第二条编辑数量" inputMode="decimal" />
                  </Form.Item>,
                ]}
                actions={<Button>移除</Button>}
              >
                <Form.Item name="secondNote" label="第二条备注">
                  <Input.TextArea aria-label="第二条明细备注" />
                </Form.Item>
              </BusinessLineItemRow>
            </BusinessLineItemsTable>
          </Form>
        </section>
        <section id="compact-table" style={{ minWidth: 0 }}>
          <h2>紧凑录入明细</h2>
          <Form className="erp-business-form">
            <BusinessCompactFieldTable
              label="紧凑录入明细"
              showSequence
              columns={[{ label: '品名' }, { label: '数量' }, { label: '操作' }]}
            >
              <BusinessCompactFieldRow
                sequence={1}
                cells={[
                  <Form.Item key="name" name="compactName" initialValue="森林系列长名称毛绒产品">
                    <Input aria-label="紧凑品名" />
                  </Form.Item>,
                  <Form.Item key="quantity" name="compactQuantity" initialValue="123456789.1234">
                    <Input aria-label="紧凑数量" inputMode="decimal" />
                  </Form.Item>,
                ]}
                actions={<Button>移除</Button>}
              >
                <p>跨列说明只保留真实边界。</p>
              </BusinessCompactFieldRow>
              <BusinessCompactFieldRow
                sequence={2}
                cells={[
                  <Form.Item key="name" name="secondCompactName" initialValue="第二条紧凑明细">
                    <Input aria-label="第二条紧凑品名" />
                  </Form.Item>,
                  <Form.Item key="quantity" name="secondCompactQuantity" initialValue="200">
                    <Input aria-label="第二条紧凑数量" inputMode="decimal" />
                  </Form.Item>,
                ]}
                actions={<Button>移除</Button>}
              >
                <Form.Item name="secondCompactNote" label="第二条补充备注">
                  <Input.TextArea aria-label="第二条紧凑备注" />
                </Form.Item>
              </BusinessCompactFieldRow>
            </BusinessCompactFieldTable>
          </Form>
        </section>
        <section id="contact-table" style={{ minWidth: 0 }}>
          <h2>联系人明细</h2>
          <Form form={contactForm} initialValues={{ contacts: [{ name: '模拟联系人', is_primary: true }] }}>
            <ContactFormList form={contactForm} entityLabel="模拟客户" />
          </Form>
        </section>
        <section id="textarea-controls" style={{ minWidth: 0, maxWidth: 640 }}>
          <h2>文本域行高</h2>
          <Button id="textarea-state-toggle" onClick={() => setTextAreaState((state) => (state + 1) % 3)}>切换文本域状态</Button>
          <Button id="textarea-placeholder-toggle" onClick={() => setTextAreaPlaceholder((visible) => !visible)}>切换文本域提示</Button>
          <output id="textarea-state">{['可编辑', '只读', '禁用'][textAreaState]}</output>
          <Form layout="vertical" className="erp-business-form" disabled={textAreaState === 2}>
            <Form.Item label="单行基准"><Input aria-label="文本域单行基准" /></Form.Item>
            {['plain', 'clear', 'count'].flatMap((variant) => [1, 2, 3].map((minRows) => (
              <Form.Item key={`${variant}-${minRows}`} name={`textarea-${variant}-${minRows}`} label={`${{ plain: '普通', clear: '可清空', count: '带计数' }[variant]} ${minRows} 行`}>
                <BusinessTextArea
                  aria-label={`${variant}-${minRows}`}
                  minRows={minRows}
                  allowClear={variant !== 'plain'}
                  showCount={variant === 'count'}
                  maxLength={2000}
                  readOnly={textAreaState === 1}
                  placeholder={textAreaPlaceholder ? '请保留完整加工说明\n长提示应随屏宽自然换行\n逐项核对后继续办理' : ''}
                />
              </Form.Item>
            )))}
          </Form>
        </section>
        <section id="dev-native-table" style={{ minWidth: 0 }}>
          <h2>研发工具明细</h2>
          <div className="erp-dev-tool-table-wrap">
            <AppReadTable className="erp-dev-tool-table" aria-label="研发工具明细">
              <thead><tr><th scope="col">工具</th><th scope="col">用来做什么</th></tr></thead>
              <tbody>
                <tr><th scope="row">模拟研发工具</th><td>查看共享控件、使用边界与长说明。</td></tr>
              </tbody>
            </AppReadTable>
          </div>
        </section>
        <section id="merged-table" style={{ minWidth: 0 }}>
          <h2>合并与嵌套单元格</h2>
          <AppReadTable aria-label="合并与嵌套单元格">
            <thead><tr><th>对象</th><th>记录</th><th>结果</th></tr></thead>
            <tbody>
              <tr><th scope="row" rowSpan={2}>模拟物料</th><td>123456789.1234</td><td>长名称与数值保持可读</td></tr>
              <tr><td colSpan={2}>合并两列</td></tr>
              <tr><td colSpan={3}>
                <table data-table-lines="fixed" id="nested-fixed-table"><tbody><tr><td>固定版式</td><td>独立内容</td></tr></tbody></table>
              </td></tr>
            </tbody>
            <tfoot><tr><th scope="row" colSpan={2}>合计</th><td>123456789.1234</td></tr></tfoot>
          </AppReadTable>
          <AppMatrixTable aria-label="验收覆盖示例">
            <thead><tr><th scope="col">链路</th><th scope="col">正常办理</th></tr></thead>
            <tbody>
              <tr><th scope="row">收货</th><td>步骤已覆盖</td></tr>
              <tr><th scope="row">检验</th><td>待补证据</td></tr>
            </tbody>
          </AppMatrixTable>
        </section>
      </main>
    </ConfigProvider>
  )
}

createRoot(document.getElementById('root')).render(
  <MemoryRouter>
    <ERPThemeProvider>
      <Fixture />
    </ERPThemeProvider>
  </MemoryRouter>
)
