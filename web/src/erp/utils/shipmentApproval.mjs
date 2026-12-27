import { statusTagColor } from './businessStatusTone.mjs'
import { ShipmentFinanceReleaseStatus } from '../../common/consts/statuses.generated.mjs'

const APPROVAL_STATES = Object.freeze({
  [ShipmentFinanceReleaseStatus.PENDING]: { label: '待放行', color: statusTagColor('release', ShipmentFinanceReleaseStatus.PENDING) },
  [ShipmentFinanceReleaseStatus.APPROVED]: { label: '已放行', color: statusTagColor('release', ShipmentFinanceReleaseStatus.APPROVED) },
  [ShipmentFinanceReleaseStatus.REJECTED]: { label: '已退回', color: statusTagColor('release', ShipmentFinanceReleaseStatus.REJECTED) },
})

export function shipmentApprovalState(shipment = {}) {
  // PENDING 同时覆盖尚未提交和已提交的出货单，不能据此推断任务已开始。
  return APPROVAL_STATES[shipment?.finance_release_status] || { label: '待核对', color: 'default' }
}

export function shipmentApprovalSource(shipment) {
  const processID = shipment?.finance_release_process_instance_id
  return {
    sourceType: 'shipment',
    sourceID: Number.isSafeInteger(shipment?.id) && shipment.id > 0 ? shipment.id : null,
    sourceNo: shipment?.shipment_no,
    processID: Number.isSafeInteger(processID) && processID > 0 ? processID : null,
  }
}
