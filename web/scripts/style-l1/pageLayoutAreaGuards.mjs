import { measureWorkbenchAreas, workbenchAreas } from './pageLayoutAreas.mjs'

// 在真实盒模型上验证违规和合法状态，防止放宽判定后巡检依旧全绿。
export async function verifyAreaGuards(page, assert) {
  const fixture = await page.context().newPage()
  try {
    const measure = async (markup) => {
      await fixture.setContent(`<style>
        main { display:grid; gap:6px; --erp-page-gap:6px; --erp-surface-bg:white; background:#eee }
        [data-workbench-area] { background:white; padding:6px }
      </style><main><header data-workbench-area="title">页签</header>${markup}</main>`)
      return fixture.locator('main').evaluate(measureWorkbenchAreas, { selectors: workbenchAreas })
    }
    const bar = '<section data-workbench-area="operations"><button>更新</button></section>'
    const content = '<section data-workbench-area="content">结果</section>'
    const query = '<div data-workbench-toolbar><input type="search"></div>'
    const mixed = content.replace('结果', `${query}结果`)
    const reading = '<article data-workbench-area="content" data-workbench-reading>规则正文</article>'
    const empty = '<section data-workbench-area="content" data-workbench-empty><p role="status">尚无记录</p></section>'
    const valid = [bar + content, reading, empty, bar + content.replace('结果', '<table><tr><td><button>行操作</button></td></tr></table>')]
    for (const markup of valid) assert.deepEqual((await measure(markup)).errors, [])
    const invalid = [
      [content, '分区数量或顺序'],
      [content + bar, '分区数量或顺序'],
      [bar + bar + content, '分区数量或顺序'],
      [bar + mixed, '整页操作混入正文'],
      [bar.replace('<button>更新</button>', '') + content, '空操作区'],
      [bar.replace('更新', content) + content, '正文嵌套'],
      [bar + content.replace('结果', '<section aria-label="查询"><div data-workbench-toolbar aria-controls="rows"><input></div><table id="rows"><tr><td>唯一结果</td></tr></table></section>'), '整页操作混入正文'],
      [content.replace('结果', bar), '操作区嵌套'],
      [reading.replace('规则正文', query), '分区数量或顺序'],
      [empty.replace('尚无记录', '<button>选择报告</button>'), '分区数量或顺序'],
      [bar + content.replace('结果', '<button data-workbench-command>选择批次</button>'), '整页操作混入正文'],
      [`<div style="display:grid;gap:6px;background:white">${bar}${content}</div>`, '操作和正文共用外框'],
      [bar + content.replace('<section', '<section style="margin-top:8px"'), '间距不一致'],
    ]
    for (const [markup, expected] of invalid) {
      const result = await measure(markup)
      assert(result.errors.includes(expected), `未拦截${expected} ${markup}`)
    }
    return { valid: valid.length, rejected: invalid.map(([, error]) => error) }
  } finally {
    await fixture.close()
  }
}
