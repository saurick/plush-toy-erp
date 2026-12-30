import React from 'react'
import {
  ArrowRightOutlined,
  CodeOutlined,
  CompassOutlined,
  ExclamationCircleOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons'
import { Link } from 'react-router-dom'

const ROLE_DESCRIPTIONS = Object.freeze({
  'boundary-contract': '架构与边界契约',
  'host-supplement': '控制台专题补充',
  'generated-reference': '代码同源参考',
  'customer-record': '客户与交付档案',
})

export default function DevDocsContractBanner({ doc }) {
  if (!doc) return null
  const { contractRole, roleLabel, ssotHost, probeCount = 0, probeGroup = [], sync } = doc
  if (!contractRole && !ssotHost && !sync) return null

  const resolvedRoleLabel = roleLabel || ROLE_DESCRIPTIONS[contractRole] || '项目文档'
  const isUnbound = probeCount === 0 && sync?.state === 'unbound'

  return (
    <section
      className="erp-dev-docs-contract"
      aria-label="文档真源归属与契约边界"
      data-contract-role={contractRole || undefined}
    >
      <div className="erp-dev-docs-contract__head">
        <div className="erp-dev-docs-contract__identity">
          <span
            className="erp-dev-docs-contract__role"
            data-contract-role={contractRole || undefined}
          >
            <SafetyCertificateOutlined aria-hidden="true" />
            <span>{resolvedRoleLabel}</span>
          </span>

          {ssotHost ? (
            <span className="erp-dev-docs-contract__host">
              <span className="erp-dev-docs-contract__host-prefix">实时真源宿主</span>
              <Link className="erp-dev-docs-contract__host-link" to={ssotHost.to}>
                <CompassOutlined aria-hidden="true" />
                <span>{ssotHost.label}</span>
                <ArrowRightOutlined aria-hidden="true" />
              </Link>
            </span>
          ) : null}
        </div>

        <div className="erp-dev-docs-contract__probes">
          {probeCount > 0 ? (
            <>
              <span
                className="erp-dev-docs-contract__probe-badge"
                data-probe-state="registered"
              >
                <CodeOutlined aria-hidden="true" />
                <span>已登记 {probeCount} 项源码探针</span>
              </span>
              {probeGroup.length > 0 ? (
                <span className="erp-dev-docs-contract__probe-groups" aria-label="源码探针覆盖维度">
                  {probeGroup.map((group) => (
                    <span key={group} className="erp-dev-docs-contract__probe-chip">
                      {group}
                    </span>
                  ))}
                </span>
              ) : null}
            </>
          ) : isUnbound ? (
            <span
              className="erp-dev-docs-contract__probe-badge"
              data-probe-state="unregistered"
              data-probe-gap="unbound"
            >
              <ExclamationCircleOutlined aria-hidden="true" />
              <span>未绑源码探针</span>
            </span>
          ) : (
            <span
              className="erp-dev-docs-contract__probe-badge"
              data-probe-state="unregistered"
            >
              <CodeOutlined aria-hidden="true" />
              <span>未登记 L1 探针</span>
            </span>
          )}
        </div>
      </div>

      {ssotHost && (ssotHost.truthSummary || ssotHost.docBoundary) ? (
        <dl className="erp-dev-docs-contract__boundaries">
          {ssotHost.truthSummary ? (
            <div className="erp-dev-docs-contract__boundary">
              <dt>实时真源（宿主查看）</dt>
              <dd>{ssotHost.truthSummary}</dd>
            </div>
          ) : null}
          {ssotHost.docBoundary ? (
            <div className="erp-dev-docs-contract__boundary">
              <dt>本页边界（文档职责）</dt>
              <dd>{ssotHost.docBoundary}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}
    </section>
  )
}
