import React from 'react'
import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import { isEffectiveFieldVisible } from '../../utils/adminProfileSync.mjs'
import { hasActionPermission } from '../../utils/masterDataOrderView.mjs'
import { supplierDraft, supplierHeaders } from '../../utils/draftWorkbooks.mjs'
import {
  listAllProducts, listAllProcesses, listAllProductSKUs,
  listAllMaterials,
  listAllSuppliers,
  listAllUnits,
} from '../../api/masterDataOrderApi.mjs'
import TemplateDraftImport from './TemplateDraftImport.jsx'

export default function SupplierDraftImport({
  profile,
  outsourcingReferences,
  disabled,
  apply,
}) {
  const outsourcing = Boolean(outsourcingReferences)
  const allowed = (key) => hasActionPermission(profile, key)
  if (
    !allowed(PermissionCode.SUPPLIER_READ) ||
    !allowed(PermissionCode.MATERIAL_READ) ||
    !isEffectiveFieldVisible(profile, 'suppliers.default', 'supplier_code') ||
    (outsourcing &&
      (!allowed(PermissionCode.PROCESS_READ) ||
        !allowed(PermissionCode.PRODUCT_READ) ||
        !allowed(PermissionCode.PRODUCT_SKU_READ)))
  ) {
    return null
  }
  const prices = allowed(PermissionCode.FIELD_PROCUREMENT_COMMERCIAL_READ)
  const prepare = async (rows, signal) => {
    let refs = outsourcingReferences
    if (outsourcing) {
      const opts = { signal }
      const [partners, materials, products, skus, processes] = await Promise.all([
        listAllSuppliers({ active_only: true, supplier_types: ['outsourcing', 'mixed'] }, opts),
        listAllMaterials({ active_only: true }, opts), listAllProducts({ active_only: true }, opts),
        listAllProductSKUs({}, opts), listAllProcesses({ active_only: true }, opts),
      ])
      refs = { ...refs, suppliers: partners.suppliers, materials: materials.materials, products: products.products, skus: skus.product_skus, processes: processes.processes }
    } else {
      const opts = { signal }
      const [supplierData, materialData, unitData] = await Promise.all([
        listAllSuppliers({ active_only: true }, opts),
        listAllMaterials({ active_only: true }, opts),
        listAllUnits({ active_only: true }, opts),
      ])
      refs = {
        suppliers: supplierData.suppliers,
        materials: materialData.materials,
        units: unitData.units,
      }
    }
    const draft = supplierDraft(rows, refs, { outsourcing, prices })
    const ids = new Set(draft.values.items.map((item) => item.material_id))
    return {
      ...draft,
      materials: refs.materials.filter((item) => ids.has(item.id)),
    }
  }
  return (
    <TemplateDraftImport
      key={[profile.id, profile.user_id, prices, outsourcing].join(':')}
      title={outsourcing ? '加工合同' : '采购订单'}
      headers={supplierHeaders(outsourcing, prices)}
      guide={
        outsourcing
          ? '每份文件一张合同，每行一个加工项目。加工品类填产品或材料，工序须已启用委外。'
          : '每份文件一张采购单，每行填写相同单号、供应商编号和币种。材料按默认单位计量。'
      }
      disabled={disabled}
      prepare={prepare}
      apply={apply}
    />
  )
}
