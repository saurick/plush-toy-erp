import assert from 'node:assert/strict'
import test from 'node:test'
import { goTestNames, webTestNames, verifyBusinessTests } from './business-test-symbols.mjs'
import { isSceneMappingInput } from './scene-mapping-gate.mjs'

test('Go AST 仅采信顶层合法 Test 和 Fuzz', async () => {
  const files = await goTestNames({ 'sample_test.go': `package sample
import "testing"
// func TestComment(t *testing.T) {}
var fake = "func TestQuoted(t *testing.T) {}"
func (r Receiver) TestMethod(t *testing.T) {}
func TestWrong(t *testing.F) {}
func TestTwo(a,b *testing.T) {}
func TestGood(t *testing.T) {}
func FuzzGood(*testing.F) {}
` })
  assert.deepEqual(files['sample_test.go'], ['TestGood', 'FuzzGood'])
})

test('具名标题保留冒号，注释、跳过、待办和动态名称不能顶替真实执行入口', () => {
  const names = webTestNames(`import test, { it } from 'node:test'
    // test('注释', fn)
    test("来料: 合格", fn)
    it('到货', fn)
    test.skip('跳过', fn)
    it.todo('待办')
    test('禁用', {skip:true}, fn)
    test('空用例', {})
    test('选项未知', opts, fn)
    test(dynamic, fn)`)
  assert.deepEqual(names, ['来料: 合格', '到货'])
  const file = 'web/a.test.js'
  const ref = { file, package: file, name: names[0], gate: 'web' }
  const index = new Map([[file, { names }]])
  assert.deepEqual(verifyBusinessTests(index, [ref]).problems, [])
  for (const patch of [{ name: '跳过' }, { name: '缺失' }, { package: 'other' }, { file: 'web/b.test.js' }]) {
    assert.equal(verifyBusinessTests(index, [{ ...ref, ...patch }]).problems.length, 1)
  }
  for (const input of ['business-test-symbols.go', 'business-test-symbols.mjs', 'model-erp-parity.mjs', 'model-go-sources.mjs']) {
    assert.ok(isSceneMappingInput('scripts/qa/lib/' + input))
  }
})
