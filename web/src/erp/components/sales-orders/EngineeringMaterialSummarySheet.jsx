import React, { useMemo, useState } from 'react'
import { Alert, Button, Space } from 'antd'
import {
  ReloadOutlined,
  TableOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import { MaterialRequestStatus } from '@/common/consts/statuses.generated.mjs'
import useMaterialPurchaseLines from './useMaterialPurchaseLines.js'
import { BOM_VERSION_LABEL } from '../../config/businessModules.mjs'
import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import { hasActionPermission } from '../../utils/masterDataOrderView.mjs'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import BusinessFormSection from '../business-list/BusinessFormSection.jsx'
import BusinessModal from '../business-list/BusinessModal.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import Table from '@/common/components/table/AppTable'
import { tableColumnsMinimumWidth } from '@/common/components/table/tableColumns.mjs'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import { ProductThumbnail } from '../master-data/ProductIdentity.jsx'
import {
  BusinessHelpLabel,
} from '../help/BusinessContextHelp.jsx'
import { bomLossRateToPercent } from '../../utils/bomMaterialGroups.mjs'
import {
  formatMaterialQuantity as quantity,
  formatMaterialSourceQuantity,
  materialRowKey,
  materialProductUsage,
  materialStockQuantity,
  materialSummaryProducts,
  materialSummaryRows,
  materialSummaryTotals,
} from '../../utils/engineeringMaterialSummary.mjs'

function MaterialParts({ parts }) {
  return (
    <Table
      className="erp-material-parts"
      size="small"
      rowKey={(part) => `${part.sales_order_item_id}:${part.bom_item_id}`}
      dataSource={parts}
      pagination={false}
      scroll={{ x: 1185 }}
      columns={[
        {
          align: 'left',
          title: '产品与订单行',
          width: 150,
          render: (_, part) =>
            `${part.product_name || '—'} · 第 ${part.line_no} 行`,
        },
        {
          title: BOM_VERSION_LABEL,
          dataIndex: 'bom_version',
          width: 170,
          render: (version) => version || '—',
        },
        { align: 'left', title: '部位', dataIndex: 'position', width: 110 },
        {
          align: 'right',
          title: '片数',
          dataIndex: 'piece_count',
          width: 65,
        },
        {
          title: '单位用量',
          dataIndex: 'unit_usage',
          width: 110,
          align: 'right',
          render: (value, part) => <span title={value}>{formatMaterialSourceQuantity(value, part.unit_usage_format)}</span>,
        },
        {
          title: '损耗 %',
          dataIndex: 'loss_rate',
          width: 85,
          align: 'right',
          render: bomLossRateToPercent,
        },
        {
          title: '生产数量',
          dataIndex: 'production_quantity',
          width: 100,
          align: 'right',
          render: (value) => quantity(value, true),
        },
        {
          title: '含损耗用量',
          dataIndex: 'total_usage',
          width: 115,
          align: 'right',
          render: (value, part) => <span title={value}>{formatMaterialSourceQuantity(value, part.total_usage_format)}</span>,
        },
        {
          align: 'left',
          title: '加工方式',
          width: 140,
          render: (_, part) => <MaterialNotes notes={[...new Set([part.process_base, part.process_method].filter(Boolean))]} />,
        },
        {
          align: 'left',
          title: '备注',
          dataIndex: 'material_note',
          width: 140,
          render: (value) => value || '—',
        },
      ]}
    />
  )
}

function MaterialNotes({ notes }) {
  if (!notes.length) return '—'
  return notes.map((note) => <div key={note}>{note}</div>)
}

// 只读详情与分区目录并排，留足部位按钮和长备注的空间。
const detailColumnWidths = {
  sequence: 52,
  material: 122,
  supplier: 130,
  spec: 94,
  unit_name: 56,
  products: 156,
  usage: 88,
  required: 104,
  stock: 104,
  parts: 158,
  material_note: 184,
}

export default function EngineeringMaterialSummarySheet({
  request,
  saving,
  mobile,
  details = false,
  onReload,
}) {
  const [mobileView, setMobileView] = useState('cards')
  const [selectedMaterial, setSelectedMaterial] = useState(null)
  const rows = useMemo(() => materialSummaryRows(request), [request])
  // 每个产品单独占一行，产品名称换行时耗量仍对齐。材料级信息只显示一次。
  const tableRows = useMemo(() => mobile ? rows : rows.flatMap((item) => {
    const usages = materialProductUsage(item.parts)
    if (!usages.length) return [item]
    return usages.map((usage, index) => ({
      ...item,
      usage,
      materialRowSpan: index === 0 ? usages.length : 0,
    }))
  }), [mobile, rows])
  const material = rows.find((item) => materialRowKey(item) === selectedMaterial)
  const products = useMemo(
    () => materialSummaryProducts(request.sources),
    [request.sources]
  )
  const totals = materialSummaryTotals(request.items)
  const inventory = request.inventory_reference
  const { adminProfile } = useBusinessPageContext() || {}
  const commercial = hasActionPermission(adminProfile, PermissionCode.FIELD_PROCUREMENT_COMMERCIAL_READ)
  const canCompare = !mobile && request.status === MaterialRequestStatus.APPROVED &&
    request.purchase_orders?.length > 0 && hasActionPermission(adminProfile, PermissionCode.PURCHASE_ORDER_READ)
  const purchases = useMaterialPurchaseLines(request, adminProfile, canCompare, commercial)
  const purchaseCell = (field) => (_, item) => {
    const lines = purchases.lines?.get(materialRowKey(item))
    if (!lines?.length) return '—'
    return lines.map((line) => (
      <div key={line.id}>
        {field === 'orderNo' ? line.orderNo : field === 'quantity' ? quantity(line.quantity) :
          line[field] == null ? '—' : `${line[field]} ${line.currency || ''}`}
      </div>
    ))
  }
  const displayQuantity = (value) => (
    <span
      className="erp-material-number"
      title={value == null ? undefined : String(value)}
    >
      {quantity(value)}
    </span>
  )
  const stock = (item) => {
    if (inventory?.status === 'FORBIDDEN') {
      return <span className="erp-material-summary-hint">未开放查看</span>
    }
    if (inventory?.status !== 'AVAILABLE') {
      return <span className="erp-material-summary-hint">暂不可用</span>
    }
    const value = materialStockQuantity(inventory, item)
    return value === null ? '单位待核对' : displayQuantity(value)
  }
  const notes = (item) => <MaterialNotes notes={item.material_notes} />
  const materialPartsAction = (item) => item.parts.length ? (
    <Button data-business-cell-interaction="report-drilldown" className="erp-icon-action" icon={recordActionIcons.view} type="link" aria-label={`查看${item.material_name}部位用量`} aria-haspopup="dialog" onClick={() => setSelectedMaterial(materialRowKey(item))}>
      部位用量（{item.parts.length}）
    </Button>
  ) : '—'
  const columns = [
    {
      title: '序号',
      key: 'sequence',
      fixed: 'left',
      width: mobile ? 50 : 56,
      render: (_, item) => item.index + 1,
    },
    {
      align: 'left',
      title: '材料品名',
      key: 'material',
      fixed: 'left',
      width: mobile ? 140 : 167,
      render: (_, item) => (
        <div className="erp-material-name">
          <strong>{item.material_name}</strong>
          {item.color ? <small>{item.color}</small> : null}
        </div>
      ),
    },
    {
      align: 'left',
      title: '厂商料号与厂商',
      key: 'supplier',
      width: 176,
      render: (_, item) => (
        <div>
          <div>{item.supplier_item_no || '—'}</div>
          <small className="erp-material-summary-hint">
            {item.supplier_name || '待补厂商'}
          </small>
        </div>
      ),
    },
    {
      title: '规格',
      dataIndex: 'spec',
      width: 110,
      render: (value) => value || '—',
    },
    { title: '单位', dataIndex: 'unit_name', width: 65 },
    ...(!mobile ? [
      {
        title: '产品编号与名称',
        key: 'products',
        width: 210,
        align: 'left',
        render: (_, { usage }) => [usage?.product.customer_product_no, usage?.product.product_name].filter(Boolean).join(' ') || '—',
      },
      {
        title: '材料耗量',
        key: 'usage',
        width: 112,
        align: 'right',
        render: (_, { usage }) => usage ? displayQuantity(usage.quantity) : '—',
      },
    ] : []),
    {
      title: (
        <BusinessHelpLabel
          label="总用数量"
          pageKey="engineering-material-request"
          itemKey="total-quantity"
        />
      ),
      key: 'required',
      width: 112,
      align: 'right',
      render: (_, item) => (
        <strong>{displayQuantity(item.required_quantity)}</strong>
      ),
    },
    {
      title: (
        <BusinessHelpLabel
          label="当前库存"
          pageKey="engineering-material-request"
          itemKey="stock-reference"
        />
      ),
      key: 'stock',
      width: 112,
      align: 'right',
      render: (_, item) => stock(item),
    },
    ...(purchases.lines ? [
      { title: '采购订单', key: 'orderNo', width: 190, render: purchaseCell('orderNo') },
      { title: '实际采购数量', key: 'purchased', align: 'right', width: 130, render: purchaseCell('quantity') },
      ...(commercial ? [
        { title: '单价', key: 'price', align: 'right', width: 128, render: purchaseCell('price') },
        { title: '金额', key: 'amount', align: 'right', width: 148, render: purchaseCell('amount') },
      ] : []),
    ] : []),
    { title: '部位', key: 'parts', width: 124, render: (_, item) => materialPartsAction(item) },
    {
      align: 'left',
      title: '材料备注',
      key: 'material_note',
      width: 210,
      render: (_, item) => notes(item),
    },
  ].map((column) => {
    if (mobile) return column
    const width = details && detailColumnWidths[column.key || column.dataIndex]
    const sized = width ? { ...column, width } : column
    if (['products', 'usage'].includes(column.key)) return sized
    return { ...sized, onCell: (item) => ({ rowSpan: item.materialRowSpan ?? 1 }) }
  })

  return (
    <section
      className={`erp-material-sheet${mobile ? ' erp-material-sheet--mobile' : ''}`}
      aria-label="材料汇总明细"
    >
      {mobile && <p className="erp-material-sheet__order">订单编号：{request.order_no}</p>}
      <div className="erp-material-sheet__products">
        {products.map((product) => (
          <article
            key={product.sales_order_item_id}
            className="erp-material-product"
          >
            <ProductThumbnail
              productId={product.product_id}
              name={product.product_name}
              code={product.product_code}
            />
            <div className="erp-material-product__identity">
              <h3>{product.product_name || '产品名称未记录'}</h3>
              <div>
                产品编号：
                {product.customer_product_no || '未记录'}
                {product.product_code && product.product_code !== product.customer_product_no ? ` · 系统编号 ${product.product_code}` : ''}
                {products.length > 1 ? ` · 订单第 ${product.line_no} 行` : ''}
              </div>
              <div className="erp-material-summary-hint">
                订单日期：{product.order_date || '未记录'} · BOM：
                {product.bom_version || '—'}
              </div>
            </div>
            <div className="erp-material-product__quantity">
              <span>产品总数量</span>
              <strong>
                {quantity(product.production_quantity, true)}{' '}
                <small>{product.product_unit_name || ''}</small>
              </strong>
              {Number(product.pre_shipment_sample_quantity) > 0 ? (
                <small>
                  订单 {quantity(product.ordered_quantity, true)} · 船头样{' '}
                  {quantity(product.pre_shipment_sample_quantity, true)}
                </small>
              ) : null}
            </div>
            {product.process_requirement ? (
              <section className="erp-material-product__note">
                <h4>订单说明</h4>
                <p>{product.process_requirement}</p>
              </section>
            ) : null}
          </article>
        ))}
      </div>
      <div className="erp-material-sheet__toolbar">
        <strong>{request.items.length} 种材料</strong>
        {canCompare ? (
          <Button className="erp-icon-action" icon={purchases.error ? recordActionIcons.reload : purchases.active ? recordActionIcons.back : recordActionIcons.inspect} loading={purchases.loading} onClick={purchases.active && !purchases.error ? purchases.close : purchases.read}>
            {purchases.error ? '重新核对采购单' : purchases.active ? '返回用料汇总' : '核对采购单'}
          </Button>
        ) : null}
        {mobile || inventory?.status === 'UNAVAILABLE' ? (
          <Button
            type="text"
            aria-label="重新读取"
            icon={<ReloadOutlined aria-hidden />}
            disabled={saving}
            onClick={onReload}
          >
            {!mobile ? '重新读取' : null}
          </Button>
        ) : null}
        {mobile ? (
          <Segmented
            className="erp-material-view-switch"
            block
            aria-label="汇总查看方式"
            value={mobileView}
            onChange={setMobileView}
            options={[
              {
                label: '逐项查看',
                value: 'cards',
                icon: <UnorderedListOutlined aria-hidden />,
              },
              {
                label: '整表对照',
                value: 'table',
                icon: <TableOutlined aria-hidden />,
              },
            ]}
          />
        ) : null}
      </div>
      {purchases.error && <Alert type="warning" message="采购单暂时无法核对，仍可查看送审时的材料用量。" showIcon />}
      <p className="erp-material-sheet__purchase-basis">
        <strong>采购口径：</strong>
        财务批准后，采购订单按本表总用数量生成；当前库存仅供参考，未自动抵扣。
        {purchases.lines ? '按本次有效采购单逐行列示，未关联的补采不计入。横线表示无可核对值。' : null}
      </p>
      {mobile && mobileView === 'cards' ? (
        <div className="erp-material-cards">
          {!rows.length ? (
            <Empty description="暂无材料明细，请先补齐订单工程资料与 BOM" />
          ) : null}
          {rows.map((item) => (
            <article key={materialRowKey(item)} className="erp-material-card">
              <h3>
                <span className="erp-material-sequence">{item.index + 1}</span>
                {item.material_name}
              </h3>
              <p>
                {item.supplier_item_no || '料号未填'} ·{' '}
                {item.supplier_name || '待补厂商'}
              </p>
              <p className="erp-material-summary-hint">
                {[item.spec, item.color].filter(Boolean).join(' · ') ||
                  '规格未填'}{' '}
                · 单位：{item.unit_name}
              </p>
              <dl>
                <div>
                  <dt>
                    <BusinessHelpLabel
                      label="总用数量"
                      pageKey="engineering-material-request"
                      itemKey="total-quantity"
                    />
                  </dt>
                  <dd>{displayQuantity(item.required_quantity)}</dd>
                </div>
                <div>
                  <dt>
                    <BusinessHelpLabel
                      label="当前库存"
                      pageKey="engineering-material-request"
                      itemKey="stock-reference"
                    />
                  </dt>
                  <dd>{stock(item)}</dd>
                </div>
              </dl>
              {item.material_notes.length ? (
                <div className="erp-material-card__notes">
                  <strong>材料备注</strong>
                  {notes(item)}
                </div>
              ) : null}
              {materialPartsAction(item)}
            </article>
          ))}
        </div>
      ) : (
        <div className="erp-material-sheet__table">
          <Table
            size="small"
            bordered
            rowKey={(item) => item.materialRowSpan === 0
              ? `${materialRowKey(item)}:${item.usage.product.sales_order_item_id}`
              : materialRowKey(item)}
            columns={columns}
            dataSource={tableRows}
            pagination={false}
            locale={{
              emptyText: '暂无材料明细，请先补齐订单工程资料与 BOM',
            }}
            scroll={{
              x: tableColumnsMinimumWidth(columns),
              y: mobile ? '58dvh' : '52dvh',
            }}
          />
        </div>
      )}
      <div className="erp-material-sheet__totals" aria-label="全部材料合计">
        <div>
          <strong>全部材料用量</strong>
          <Space wrap>
            {totals.units.map((unit) => (
              <span key={unit.id}>
                {quantity(unit.quantity)} {unit.name}
              </span>
            ))}
          </Space>
        </div>
      </div>
      <BusinessModal
        title={material ? `${material.material_name} · 部位用量` : undefined}
        open={Boolean(material)}
        onCancel={() => setSelectedMaterial(null)}
        footer={null}
        size="recordDetails"
        destroyOnHidden
      >
        {material ? <MaterialParts parts={material.parts} /> : null}
      </BusinessModal>
      {!details && <EngineeringMaterialBasis inventory={inventory} />}
    </section>
  )
}

export function EngineeringMaterialBasis({ inventory, details }) {
  const title = '用料计算与采购生成依据'
  const basis = (
    <div className="erp-material-sheet__help">
      {!details && <h3>{title}</h3>}
      <ol>
        <li>
          <strong>生产数量：</strong>订单数量加船头样数量。
        </li>
        <li>
          <strong>部位用量：</strong>生产数量乘 BOM
          单位用量，再计入损耗率。片数已包含在单位用量中，不重复相乘。
        </li>
        <li>
          <strong>材料汇总：</strong>
          相同材料和单位的部位用量合并，不同单位分开合计；数量按标准单位精度显示，点材料的「部位用量」可查看明细。
        </li>
        <li>
          <strong>采购生成：</strong>
          财务批准后按厂商分单，并以本表总用数量作为采购数量；单价、金额和预计到货日期生成时留空，后续在采购订单中补充。
        </li>
      </ol>
      <p>
        自动送审时会冻结本次订单、BOM
        和用量依据；已提交申请继续显示冻结内容，后续资料变更不会自动改写。需要调整时，先退回工程；工程修订后点击“完成工程资料”，校验通过后自动重新送审。
      </p>
      <p>
        {inventory?.status === 'AVAILABLE'
          ? `当前库存为${inventory.scope === 'ALL' ? '全部仓库' : '有权查看的仓库'}账面结存，读取于 ${new Date(inventory.as_of).toLocaleString('zh-CN', { hour12: false })}。`
          : inventory?.status === 'FORBIDDEN'
            ? '当前岗位未开放库存查看。'
            : '当前库存暂不可用，可重新读取。'}
        库存仅作参考，不代表已为此订单预留，不自动抵扣采购数量。
      </p>
    </div>
  )
  return details ? (
    <BusinessFormSection title={title} layout="content">{basis}</BusinessFormSection>
  ) : basis
}
