import { useEffect, useRef, useState } from 'react'
import { AUTH_SCOPE, getToken } from '@/common/auth/auth'
import { message } from '@/common/utils/antdApp'
import { downloadBlob } from '@/common/utils/downloadBlob.mjs'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { getBOMVersion } from '../../api/bomApi.mjs'
import { getProduct, listMaterials, listUnits } from '../../api/masterDataOrderApi.mjs'
import { bomAnalysisBlob } from '../../utils/bomAnalysisWorkbook.mjs'
import { loadBOMPrintSnapshot } from '../../utils/bomPrintSnapshot.mjs'
import { WorkbookIssue } from '../../utils/detailWorkbook.mjs'
import { resolveRuntimeCustomerPrintCompanyName } from '../../utils/printWorkspace.js'

export default function useBOMAnalysisExport(version) {
  const pending = useRef(null)
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    setLoading(false)
    return () => {
      pending.current?.abort()
      pending.current = null
    }
  }, [version?.id, version?.edit_version, version?.status])

  async function download() {
    if (!version || pending.current) return
    const controller = new AbortController()
    const owner = getToken(AUTH_SCOPE.ADMIN)
    const current = () => !controller.signal.aborted && owner === getToken(AUTH_SCOPE.ADMIN)
    pending.current = controller
    setLoading(true)
    try {
      const snapshot = await loadBOMPrintSnapshot(
        version.id,
        {
          getBOMVersion,
          getProduct,
          listMaterials,
          listUnits,
        },
        { signal: controller.signal }
      )
      if (!current()) return
      const blob = await bomAnalysisBlob(version, snapshot, resolveRuntimeCustomerPrintCompanyName())
      if (!current()) return
      const suffix = [snapshot.products[0].code, version.version]
        .map((part) => part.replace(/[\\/:*?"<>|]/gu, '-').slice(0, 32))
        .join('-')
      downloadBlob(blob, `材料分析明细表-${suffix}.xlsx`)
    } catch (error) {
      if (current()) {
        const content = error instanceof WorkbookIssue
          ? error.message
          : getActionErrorMessage(error, '导出材料分析明细表')
        message.error({
          key: 'bom-analysis-export-error',
          content,
        })
      }
    } finally {
      if (pending.current === controller) {
        pending.current = null
        setLoading(false)
      }
    }
  }
  return { download, loading }
}
