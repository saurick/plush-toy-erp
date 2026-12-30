import { measureWorkbenchAreas, workbenchAreas } from './pageLayoutAreas.mjs'
import { inspectViewport } from './pageLayoutViewport.mjs'

// 在真实盒模型上验证违规和合法状态，防止放宽判定后巡检依旧全绿。
export async function verifyAreaGuards(page, assert) {
  const fixture = await page.context().newPage()
  try {
    const target = '<button>验收证据</button>'
    const long = '<div style="height:150vh">长明细</div>'
    for (const [markup, reason] of [
      [long + target, '超出视口'],
      [`<div style="overflow:hidden;height:5px">${target}</div>`, '祖先裁剪'],
      [`${target}<aside style="position:fixed;inset:0;background:white"></aside>`, '被遮挡'],
      [`<div style="opacity:0">${target}</div>`, '不可见'],
      [`<div style="overflow:auto;height:100px">${long}</div>${target}`, null],
      [`${target}${long}<footer>分页</footer>`, null],
    ]) {
      await fixture.setContent(markup)
      assert.equal((await fixture.locator('button').evaluate(inspectViewport, true)).reason, reason)
    }
    await fixture.setContent(`<div style="overflow:auto;height:100px">${long}${target}</div>`)
    await fixture.locator('button').scrollIntoViewIfNeeded()
    assert.equal((await fixture.locator('button').evaluate(inspectViewport, true)).reason, '已经滚动')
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
    const chart = '<section><div class="erp-diagram-view-controls"><button>放大</button></div></section>'
    const cards = '<div><button aria-pressed="false">静态匹配<strong>5 项</strong></button><button aria-pressed="true">待核对<b>6</b></button></div>'
    const rows = '<table><tbody><tr><td>记录</td></tr></tbody></table>'
    const body = (html) => bar + content.replace('结果', html)
    const side = '<section class="app-split-layout" aria-label="当前环节"><div><button>步骤</button></div><article>结果</article></section>'
    const dialog = (contents) => `${bar}${content}<div role="dialog">${contents}</div>`
    const pane = (contents) => `<div role="tabpanel">${contents}</div>`
    const valid = [
      body(`<div role="document">${rows}${rows}</div>`),
      body(pane(`${chart}<div hidden>${rows}</div>`)),
      body(`<div class="app-split-layout" data-split-layout="right"><div>${rows}</div><section>${pane(chart)}</section></div>`),
      body(`<div class="ant-table-header">${rows}</div>${rows}`),
      body(`${rows}<div role="dialog">${rows}</div>`),
      dialog(pane(`${chart}<div hidden>${chart}</div>`)),
      body(`${chart}<div role="dialog">${chart}</div>`),
      body(`<article>${chart}${chart}</article>`),
      body(side),
      `${bar}${content}<div hidden>${side}</div>`,
      `${bar}${content}<div role="dialog">${side}</div>`,
      body(`${chart}<div hidden>${chart}</div>`),
      body(`<div class="app-split-layout" data-split-layout="left">${chart}${chart}</div>`),
      body(`<div role="figure">${cards}</div>${rows}`),
      body(`<div><span>静态匹配</span><strong>5 项</strong></div>${rows}`),
      bar + content,
      reading,
      empty,
      body('<table><tr><td><button>行操作</button></td></tr></table>'),
    ]
    for (const markup of valid) assert.deepEqual((await measure(markup)).errors, [])
    const invalid = [
      [body('<header><div class="ant-segmented"></div></header>'), '标题区嵌入视图切换'],
      [body('<header><div role="tablist"></div></header>'), '标题区嵌入视图切换'],
      [body('<div data-workbench-heading><div class="ant-segmented"></div></div>'), '标题区嵌入视图切换'],
      [body('<div data-workbench-heading><div role="tablist"></div></div>'), '标题区嵌入视图切换'],
      [bar.replace('更新', '<span role="tablist"></span><span role="tablist"></span>') + content, '同一操作区存在多套页签'],
      [body(`<div role="document">${pane(rows + rows)}</div>`), '同一阅读区堆叠独立数据表'],
      [body(pane(`${chart}<div>${rows}</div>`)), '同一阅读区堆叠画布与数据表'],
      [dialog(pane(`${rows}<article>${rows}</article>`)), '同一阅读区堆叠独立数据表'],
      [body(`<div class="app-split-layout" data-split-layout="left"><div>目录</div><section>${rows}${chart}</section></div>`), '同一阅读区堆叠画布与数据表'],
      [body(`${rows}${rows}`), '同一阅读区堆叠独立数据表'],
      [dialog(pane(`${chart}${chart}`)), '同一阅读区堆叠独立画布'],
      [body(`<div class="app-split-layout" data-split-layout="left"><div>目录</div><section>${pane(`<article>${chart}${chart}</article>`)}</section></div>`), '同一阅读区堆叠独立画布'],
      [dialog(`<div>${chart}</div><section>${chart}</section>`), '同一阅读区堆叠独立画布'],
      [bar + content + side, '内容区外另有未声明的工作区'],
      [`${bar}<div>${content}</div><div>${side}</div>`, '内容区外另有未声明的工作区'],
      [bar + rows + content, '内容区外另有未声明的工作区'],
      [`${bar}${content}<div><div role="group"><button aria-pressed="true">第一步</button></div><article>步骤详情</article></div>`, '内容区外另有未声明的工作区'],
      [bar + content + chart, '内容区外另有未声明的工作区'],
      [bar + content + content, '分区数量或顺序'],
      [body(`<div>${chart}</div><aside>${chart}</aside>`), '同一阅读区堆叠独立画布'],
      [body(`<section>${cards}</section><div>${rows}</div>`), '正文筛选卡片'],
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
