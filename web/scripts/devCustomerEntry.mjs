import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { CUSTOMER_DRAFT_JSON_FILE, customerDraftWebScript } from '../../config/customers/customerDraftConfig.mjs'
import { normalizeDevCustomerKey } from '../dev-server/devCustomerConfigPlugin.mjs'

const repoRoot = path.resolve(import.meta.dirname, '..', '..')

export function checkDevCustomerPackage(customer, projectRoot = repoRoot, packageSourcePath = '') {
  const customerKey = normalizeDevCustomerKey(customer)
  const customerDir = path.join(projectRoot, 'config', 'customers', customerKey)
  if (packageSourcePath?.endsWith(`/${CUSTOMER_DRAFT_JSON_FILE}`)) {
    const configPath = path.join(customerDir, CUSTOMER_DRAFT_JSON_FILE)
    customerDraftWebScript(JSON.parse(readFileSync(configPath, 'utf8')), customerKey)
    return { customerKey, configPath, faviconPath: null }
  }
  const configPath = path.join(customerDir, 'customer-config.example.js')
  const faviconPath = path.join(
    customerDir,
    'public-assets',
    `favicon-${customerKey}.svg`
  )

  if (!existsSync(configPath)) {
    throw new Error(
      `客户配置源不存在：config/customers/${customerKey}/customer-config.example.js`
    )
  }
  const configSource = readFileSync(configPath, 'utf8')
  if (!configSource.includes(`customerKey: "${customerKey}"`)) {
    throw new Error(`客户配置源未声明 customerKey=${customerKey}`)
  }
  if (!existsSync(faviconPath) || statSync(faviconPath).size <= 0) {
    throw new Error(
      `客户公开资源不存在：public-assets/favicon-${customerKey}.svg`
    )
  }

  return { customerKey, configPath, faviconPath }
}

export function printCustomerDevPlan(options) {
  const label = 'start-yoyoosun'
  const verificationLines = [
    `[${label}] verify customer config: curl -fsS http://localhost:${options.port}/customer-config.js | grep -E '"?customerKey"?: "${options.customer}"'`,
  ]

  if (options.customer === 'yoyoosun') {
    verificationLines.push(
      `[${label}] verify customer asset: curl -fsSI http://localhost:${options.port}/customer-assets/yoyoosun/favicon-yoyoosun.svg | grep -i 'content-type: image/svg+xml'`
    )
  }

  process.stdout.write(
    [
      `[${label}] customer=${options.customer}`,
      `[${label}] port=${options.port}`,
      `[${label}] port policy=fixed; reuse a matching instance or automatically replace an outdated Vite from this workspace`,
      `[${label}] url=http://localhost:${options.port}/erp`,
      `[${label}] backend=${options.apiOrigin}`,
      `[${label}] preflight=${
        options.frontendOnly
          ? 'frontend-only (database/backend explicitly skipped; non-green)'
          : 'database migration + backend health/ready; recoverable local blockers open the restricted migration page'
      }`,
      `[${label}] mode=vite dev server with HMR`,
      `[${label}] customer_config publish/activate is not executed`,
      `[${label}] backend customer context=restart with "cd ../server && make dev_restart" when 8300 was not started for yoyoosun (local default=yoyoosun; local-test gate enabled; explicit demo override remains available)`,
      `[${label}] desktop fallback=same-key builtin RBAC is local preview only; customer business pages still require an active revision`,
      `[${label}] local config review=http://127.0.0.1:${options.port}/__dev/customer-config?customer=${options.customer}&view=import`,
      ...verificationLines,
      [
        `ERP_DEV_CUSTOMER_KEY=${options.customer}`,
        `ERP_VITE_PORT=${options.port}`,
        `API_ORIGIN=${options.apiOrigin}`,
        'pnpm start --local',
      ].join(' '),
      '',
    ].join('\n')
  )
}
