import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const search = readFileSync(new URL('../../common/components/SearchInput.jsx', import.meta.url), 'utf8')
const controls = readFileSync(new URL('../styles/app/control-affordance.css', import.meta.url), 'utf8')

test('shared search keeps the submit action inside the input outline', () => {
  assert.match(search, /<Input\b[\s\S]*?suffix=\{[\s\S]*?\{onFilter \? null : \(\s*<Button\s+icon=\{SEARCH_ICON\}\s+className="erp-icon-action erp-search-submit"[\s\S]*?onClick=\{submit\}/u)
  assert.match(search, /onFilter \? 'erp-search-input--filter' : 'erp-search-input--submitted'/u)
  assert.match(controls, /\.erp-search-input--submitted\.ant-input-affix-wrapper\s*\{[^}]*padding-inline-end:\s*1px;/u)
  assert.match(controls, /\.erp-search-input--submitted \.erp-search-submit\s*\{[^}]*height:\s*calc\(var\(--erp-form-control-height\) - 4px\);[^}]*border-radius:\s*calc\(var\(--erp-control-radius, 8px\) - 2px\);/u)
})
