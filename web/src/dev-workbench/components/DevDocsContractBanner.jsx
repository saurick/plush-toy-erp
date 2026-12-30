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

// 总纲文档在首屏契约条直连对应的控制台交互视图，减少跨菜单查找路径。
const OVERVIEW_DEEP_LINKS = Object.freeze({
  'docs/architecture/业务节点驱动规范.md': [
    { label: '节点五元组与 ERP 映射', to: '/__dev/flow-explorer?library=all' },
    { label: '五问切分判定器', to: '/__dev/business-rules?view=formulas' },
  ],
  'docs/architecture/README.md': [
    { label: '六层扩展全景图', to: '/__dev/integration?view=architecture&architectureTab=system&systemView=extensions' },
    { label: '节点五元组与 ERP 映射', to: '/__dev/flow-explorer?library=all' },
  ],
})

export default function DevDocsContractBanner({ doc }) {
  if (!doc) return null
  const { path, contractRole, roleLabel, ssotHost, probeCount = 0, probeGroup = [], sync } = doc
  if (!contractRole && !ssotHost && !sync) return null

  const resolvedRoleLabel = roleLabel || ROLE_DESCRIPTIONS[contractRole] || '项目文档'
  const isUnbound = probeCount === 0 && sync?.state === 'unbound'
  const deepLinks = OVERVIEW_DEEP_LINKS[path] || []
  const boundaryParts = [
    ssotHost?.truthSummary ? `实时真源：${ssotHost.truthSummary}` : '',
    ssotHost?.docBoundary ? `本页边界：${ssotHost.docBoundary}` : '',
  ].filter(Boolean)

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
              <span className="erp-dev-docs-contract__host-prefix">实时真源</span>
              <Link className="erp-dev-docs-contract__host-link" to={ssotHost.to}>
                <CompassOutlined aria-hidden="true" />
                <span>{ssotHost.label}</span>
                <ArrowRightOutlined aria-hidden="true" />
              </Link>
            </span>
          ) : null}

          {deepLinks.length > 0 ? (
            <span className="erp-dev-docs-contract__deep-links" aria-label="控制台交互视图直达">
              {deepLinks.map((item) => (
                <Link key={item.to} className="erp-dev-docs-contract__deep-link" to={item.to}>
                  <span>{item.label}</span>
                  <ArrowRightOutlined aria-hidden="true" />
                </Link>
              ))}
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
                  {probeGroup.join(' · ')}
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

      {boundaryParts.length > 0 ? (
        <p className="erp-dev-docs-contract__summary">
          {boundaryParts.join(' ｜ ')}
        </p>
      ) : null}
    </section>
  )
}
