import React from 'react'
import { ProfileOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import WorkSectionHeading from '../WorkSectionHeading.jsx'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import SearchMatch, { matchesSearchText, SearchMatchContext } from '@/common/components/SearchMatch'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import HorizontalScroll from '@/common/components/scroll/HorizontalScroll.jsx'
import {
  MaterialRequestStatus,
  SalesOrderStatus,
} from '../../../common/consts/statuses.generated.mjs'
import { canProcessEngineeringMaterialTask } from '../../utils/engineeringMaterialTask.mjs'
import {
  formatMaterialQuantity,
  materialReviewRows,
  materialRowKey,
} from '../../utils/engineeringMaterialSummary.mjs'
import './materialCheck.css'

export default function MaterialCheck({
  request,
  embedded = false,
  onChoose,
  task,
  profile,
  tools,
}) {
  const keyword = React.useContext(SearchMatchContext)
  const rows = React.useMemo(() => {
    const items = materialReviewRows(request)
    // 保持来源顺序，同时保证首屏能看到有差异或缺少基准的材料。
    return items
      .filter((row) => row.difference?.sign !== '')
      .concat(items.filter((row) => row.difference?.sign === ''))
  }, [request])
  const changed = rows.filter((row) => row.difference?.sign)
  const missing = rows.filter((row) => !row.difference).length
  const versions = [
    ...new Set(
      (request.sources || []).map((part) => part.bom_version).filter(Boolean)
    ),
  ]
  const version =
    versions.length === 1
      ? /^BOM/iu.test(versions[0])
        ? versions[0]
        : `BOM ${versions[0]}`
      : versions.length > 1
        ? `BOM × ${versions.length}`
        : `共 ${rows.length} 项`
  const ready =
    task &&
    onChoose &&
    request.order_status === SalesOrderStatus.ACTIVE &&
    canProcessEngineeringMaterialTask(profile, task) &&
    ((task.task_group === 'engineering_material_boss_review' &&
      request.status === MaterialRequestStatus.SUBMITTED) ||
      (task.task_group === 'engineering_material_finance_review' &&
        request.status === MaterialRequestStatus.BOSS_APPROVED))
  const first = changed[0]
  return (
    <section
      className={embedded ? 'workflow-material-check' : 'workflow-task-info-card workflow-material-check'}
      aria-label="用料核对"
    >
      <WorkSectionHeading icon={ProfileOutlined} title="用料核对" flat={embedded}>
        <span className="workflow-material-check__meta">
          {version}
          {changed.length > 0 && <strong>{changed.length} 项差异</strong>}
          <span>{rows.length} 项</span>
        </span>
      </WorkSectionHeading>
      {first && (
        <p className="workflow-material-check__note">
          <SearchMatch>{first.material_name || first.material_code}</SearchMatch> {first.difference.sign}
          {formatMaterialQuantity(first.difference.amount)} {first.unit_name}（
          {first.difference.percent}），差异含损耗和取整
        </p>
      )}
      {missing > 0 && <p>{missing} 项缺少完整用量，无法核对差异</p>}
      {rows.length ? (
        <HorizontalScroll
          className="workflow-material-check__scroll"
          data-card-bleed={embedded || undefined}
          tabIndex={0}
          role="region"
          aria-label="用量比较"
        >
          <AppReadTable
            aria-label="按申请时的生产数量和 BOM 单耗核对净用量"
          >
            <thead>
              <tr>
                <th>材料</th>
                <th>净用基准</th>
                <th>申请</th>
                <th>差异</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((item) => (
                <tr
                  key={materialRowKey(item)}
                  data-changed={item.difference?.sign ? 'true' : undefined}
                >
                  <td>
                    <SearchMatch>{item.material_name || item.material_code || '未记录名称'}</SearchMatch>
                    {item.material_name && matchesSearchText(item.material_code, keyword) && (
                      <> <SearchMatch>{item.material_code}</SearchMatch></>
                    )}
                    <span className="workflow-material-check__unit">
                      （{item.unit_name}）
                    </span>
                  </td>
                  <td>
                    {item.net ? (
                      <>
                        {formatMaterialQuantity(item.net)}
                        <span className="workflow-material-check__suffix">
                          {' '}
                          {item.unit_name}
                        </span>
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>
                    {formatMaterialQuantity(item.required_quantity)}
                    <span className="workflow-material-check__suffix">
                      {' '}
                      {item.unit_name}
                    </span>
                  </td>
                  <td>
                    {item.difference?.sign ? (
                      <>
                        {item.difference.sign}
                        {formatMaterialQuantity(item.difference.amount)}
                        <span className="workflow-material-check__suffix">
                          {' '}
                          {item.unit_name}
                        </span>
                      </>
                    ) : item.difference ? (
                      '—'
                    ) : (
                      '待核对'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </AppReadTable>
        </HorizontalScroll>
      ) : (
        <p>暂无可核对的材料</p>
      )}
      {request.issues?.length ? (
        <p role="alert">{[...new Set(request.issues)].join('、')}</p>
      ) : null}
      {(tools || ready) && (
        <div className="workflow-material-check__actions">
          <div className="workflow-material-check__links">{tools}</div>
          {ready && rows.length > 0 ? (
            <div role="group" aria-label="选择审批意见">
              <Button
                className="erp-icon-action"
                icon={recordActionIcons.reject}
                danger
                onClick={() => onChoose('reject', request.version)}
              >
                退回
              </Button>
              <Button
                className="erp-icon-action"
                icon={recordActionIcons.confirm}
                type="primary"
                onClick={() => onChoose('approve', request.version)}
              >
                同意
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </section>
  )
}
