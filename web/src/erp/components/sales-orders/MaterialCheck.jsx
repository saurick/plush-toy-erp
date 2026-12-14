import React from 'react'
import { DownOutlined, ProfileOutlined } from '@ant-design/icons'
import { Button } from 'antd'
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
  onChoose,
  task,
  profile,
  tools,
}) {
  const [all, setAll] = React.useState(false)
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
      className="workflow-task-info-card workflow-material-check"
      aria-label="用料核对"
    >
      <div className="workflow-task-info-card__heading workflow-task-section-heading">
        <h3>
          <ProfileOutlined
            className="workflow-task-section-heading__icon"
            aria-hidden="true"
          />
          用料核对
        </h3>
        <span className="workflow-material-check__meta">
          {version}
          {changed.length > 0 && <strong>{changed.length} 项差异</strong>}
          {rows.length > 3 && (
            <Button
              type="link"
              size="small"
              aria-label={all ? '收起材料' : `全部 ${rows.length} 项`}
              aria-expanded={all}
              onClick={() => setAll(!all)}
            >
              {all ? (
                '收起'
              ) : (
                <>
                  {rows.length} 项<DownOutlined />
                </>
              )}
            </Button>
          )}
        </span>
      </div>
      {first && (
        <p className="workflow-material-check__note">
          {first.material_name || first.material_code} {first.difference.sign}
          {formatMaterialQuantity(first.difference.amount)} {first.unit_name}（
          {first.difference.percent}），差异含损耗和取整
        </p>
      )}
      {missing > 0 && <p>{missing} 项缺少完整用量，无法核对差异</p>}
      {rows.length ? (
        <HorizontalScroll
          className="workflow-material-check__scroll"
          tabIndex={0}
          role="region"
          aria-label="用量比较"
        >
          <table
            data-table-lines="appearance"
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
              {(all ? rows : rows.slice(0, 3)).map((item) => (
                <tr
                  key={materialRowKey(item)}
                  data-changed={item.difference?.sign ? 'true' : undefined}
                >
                  <td>
                    {item.material_name || item.material_code || '未记录名称'}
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
          </table>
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
                danger
                onClick={() => onChoose('reject', request.version)}
              >
                退回
              </Button>
              <Button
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
