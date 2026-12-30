import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import stylelint from 'stylelint'
import postcss from 'postcss'
import tailwindcss from 'tailwindcss'
import tailwindConfig from '../../tailwind.config.js'
import boundaries, { collectControlLayout, readControlLayout } from './styleBoundaries.mjs'

async function warnings(code, file = 'src/erp/styles/app/example.css') {
  const result = await stylelint.lint({
    code,
    codeFilename: path.resolve(
      fileURLToPath(new URL('../../', import.meta.url)),
      file
    ),
    config: { plugins: [boundaries], rules: { 'erp/style-boundaries': true } },
  })
  return result.results.flatMap((item) =>
    item.warnings.map((warning) => warning.text)
  )
}

test('工具组按内容占宽，组件本身和业务页都不能固定预留或强制换行', async () => {
  for (const code of [
    '.erp-business-operation-panel__toolbar--shared { width: 460px }',
    '.erp-business-operation-panel__view-controls { flex: 1 0 100% }',
    '.erp-business-operation-panel__tools { min-inline-size: 23rem }',
    '.page .erp-workbench-toolbar__tools { flex: 1 1 32rem }',
    '.page :is(.erp-workbench-toolbar__actions, .other) { width: 460px }',
    '.page :is(.erp-business-operation-panel__quick, .other) { flex-basis: 100% }',
    '[data-toolbar-group="quick"] { order: 1 }',
    '@container (width > 800px) { .page [data-toolbar-group="tools"] { inline-size: var(--reserve) } }',
  ]) {
    for (const file of ['src/erp/styles/app/business-tables.css', 'src/erp/styles/app/example.css']) {
      assert.match((await warnings(code, file))[0], /按内容占宽/u, code)
    }
  }
  assert.deepEqual(await warnings('.erp-business-operation-panel__toolbar { min-width: 0; flex: 0 1 auto }'), [])
  assert.deepEqual(await warnings('[data-toolbar-group="tools"] > button { width: 36px }'), [])
  assert.deepEqual(await warnings('.erp-summary .erp-workbench-section__actions { flex: 1 1 28em }'), [])
  assert.deepEqual(await warnings('[data-wrap-quick] > [data-toolbar-group="quick"] { order: 1 }', 'src/common/components/layout/toolbarGroups.css'), [])
})

test('任务表单的外框裁切与圆角归共享表单，正文可跟随任务滚动', async () => {
  const task = '.workflow-task-business-workspace .erp-business-form-page:not([hidden]), .workflow-task-business-workspace .erp-business-form-page__body { overflow: visible; }'
  for (const css of [
    task,
    '.mobile-task-business :is([data-business-form-page], .other) { overflow-y: auto; }',
    '.erp-task :where(.erp-business-form-page) { border-start-end-radius: 0; }',
    '.erp-business-form-page { border-radius: 0; overflow-clip-margin: 6px; }',
  ]) {
    assert.match((await warnings(css))[0], /表单外框/u)
  }
  assert.deepEqual(await warnings('.erp-business-form-page { overflow: clip; border-radius: 10px; }', 'src/erp/styles/app/business-form-page.css'), [])
  assert.deepEqual(await warnings('.erp-business-form-page .erp-business-form-page__body { overflow: visible; }'), [])
  assert.deepEqual(await warnings('.erp-task > :not(.erp-business-form-page) { overflow: auto; }'), [])
})

test('搜索宽度检查区分独占外层、相邻操作和即时过滤，覆盖行内固定宽度', () => {
  const layout = { classes: new Set(), inline: [], tabLists: new Set(), tabItems: new Set() }
  collectControlLayout(`import Lookup from '@/common/components/SearchInput'
    const a = <div className="slot" style={{ flex: '0 1 156px' }}>{/* 查询 */}<Lookup onSearch={go} /></div>
    const b = <div className="toolbar"><Lookup className="query" style={{ maxWidth: 152 }} /><button /></div>
    const c = <Lookup className="local" style={{ width: 150 }} onFilter={filter} />`, 'example.jsx', layout)
  assert.deepEqual([...layout.classes], ['slot', 'query'])
  assert.deepEqual(layout.inline, ['example.jsx:2 flex', 'example.jsx:3 maxWidth'])
  assert.deepEqual(readControlLayout().inline, [])
})

test('搜索宽度沿块内常量、条件类和展开属性检查，动态即时过滤不误伤相邻控件', () => {
  const layout = { classes: new Set(), inline: [], tabLists: new Set(), tabItems: new Set() }
  collectControlLayout(`import Lookup from '@/common/components/SearchInput'
    const small = { maxWidth: 120 }
    const props = { style: { ...small }, onFilter: undefined }
    const slot = short ? 'small-slot' : 'wide-slot'
    const a = <div className={slot}><Lookup {...props} className={active ? 'query' : 'alternate'} /></div>
    const b = <Lookup style={{ width: narrow ? 120 : 320 }} onFilter={filtering ? filter : null} />
    const c = <Lookup {...{ style: small, onFilter: filter }} />
    function Other() { const small = { width: 300 }; return <Lookup style={small} /> }
  `, 'example.jsx', layout)
  assert.deepEqual([...layout.classes].sort(), ['alternate', 'query', 'small-slot', 'wide-slot'])
  assert.deepEqual(layout.inline, ['example.jsx:2 maxWidth', 'example.jsx:6 width'])
})

test('搜索样式对象中的宽度按声明处取值，嵌套引用和展开不受调用处遮蔽', () => {
  for (const [width, local] of [[120], [120, 300], [300, 120], [300]]) {
    for (const props of ['style={style}', '{...props}']) {
      const layout = { classes: new Set(), inline: [], tabLists: new Set(), tabItems: new Set() }
      collectControlLayout(`const width = ${width}
        const style = { width }
        const props = { style: { ...style } }
        function Demo() {
          ${local ? `const width = ${local}` : ''}
          return <SearchInput onSearch={go} data-x={width} ${props} />
        }`, 'example.jsx', layout)
      assert.deepEqual(layout.inline, width === 120 ? ['example.jsx:1 width'] : [], `${width}/${local} ${props}`)
    }
  }
})

test('提交式搜索及其独占容器不能把输入区挤到可用下限以下', async () => {
  for (const code of [
    '.erp-dev-quality-view-search { flex: 0 1 156px; }',
    '.erp-dev-operation-history-filter-field--keyword { width: min(100%, 124px); }',
    '.erp-dev-docs-search { min-inline-size: 144px; }',
    '.panel :is(.erp-search-input, .other) { max-inline-size: 12rem; }',
    '.erp-search-input--submitted { flex-basis: clamp(140px, 50%, 280px); }',
    '.page [class~="erp-search-input--submitted"] { width: 120px }',
    '.erp-search-input { min-width: 0; }',
    '.panel { --erp-search-min-width: 144px; }',
    '.panel { --erp-business-search-min-width: 180px; }',
    '.page .erp-business-operation-panel__search { max-width: 120px }',
    '.page :where([data-toolbar-group="search"], .other) { flex: 0 1 176px }',
  ]) {
    assert.ok((await warnings(code)).some((text) => text.includes('248px')), code)
  }
  for (const code of [
    '.erp-search-input--filter { width: 156px; }',
    '.erp-search-input .erp-search-submit { width: 72px; }',
    '.panel:not(.erp-search-input) { width: 156px; }',
    '.erp-search-input { flex: 1; width: min(100%, 248px); }',
    '.erp-dev-quality-view-search { flex: 1 1 var(--erp-search-min-width); max-width: 100%; }',
  ]) assert.deepEqual(await warnings(code), [], code)
})

test('page emphasis uses subtle surfaces instead of thick side accents', async () => {
  for (const declaration of [
    'border-left: 3px solid var(--erp-primary)',
    'border-inline-start-width: 4px',
    'border-right: .25rem solid blue',
    'border-left: 3pt solid blue',
    'box-shadow: inset 3px 0 var(--erp-primary)',
    'box-shadow: 0 3px 8px #0002, inset 4px 0 0 blue',
    '--erp-slider-shadow: inset 3px 0 0 blue, inset 0 0 0 1px blue',
  ]) {
    assert.match((await warnings(`.erp-page { ${declaration}; }`))[0], /粗单侧色条/u)
  }
  for (const declaration of [
    'border: 1px solid var(--erp-primary)',
    'border-left: 1px solid var(--erp-border)',
    'outline: 3px solid blue',
    'box-shadow: inset 0 0 0 1px blue',
    'box-shadow: inset 0 -2px 0 blue',
    'box-shadow: 3px 0 8px #0002',
    'box-shadow: inset 3px 0 12px #0002',
  ]) {
    assert.deepEqual(await warnings(`.erp-page { ${declaration}; }`), [])
  }
})

test('button selection cannot paint a thick left edge in business or workbench styles', async () => {
  for (const css of [
    '.erp-node-row.active { box-shadow: inset 3px 0 var(--blue); }',
    '.erp-node-row[aria-pressed="true"] { border-inline-start: 2px solid blue; }',
    '.erp-menu button:hover { border-left-width: 2px; }',
    '.erp-menu :is(.ant-btn, [role="button"]) { border-width: 1px 1px 1px 2px; }',
    '.erp-menu [role="button"] { border-inline-width: 2px 1px; }',
    '.erp-menu__button { border-left: solid medium blue; }',
    '.erp-item.is-selected { box-shadow: inset 2px 0 0 blue; }',
    '.erp-menu button::before { position: absolute; left: 0; width: 3px; height: 100%; background: blue; }',
    '.erp-node-row:active::before { inset: 0 auto 0 0; width: 3px; background: blue; }',
    '.erp-item[aria-current="page"]::after { inset-inline-start: 0; inline-size: 2px; inset-block: 0; background-color: blue; }',
  ]) {
    assert.ok((await warnings(css, 'src/dev-workbench/example.css')).some((text) => /粗单侧色条/u.test(text)), css)
  }
  for (const css of [
    '.erp-menu button { border-left: 1px solid blue; outline: 2px solid blue; }',
    '.erp-menu button { border-width: 2px; border-inline-width: 2px 2px; }',
    '.erp-menu button { box-shadow: inset 0 -2px blue, inset 0 0 0 2px blue; }',
    '.erp-menu button::before { left: 0; height: 3px; width: 3px; background: blue; }',
    '.erp-menu button::after { inset: 0 0 0 auto; width: 2px; background: blue; }',
    '.erp-menu button .erp-connector, .erp-flow::before { border-inline-start: 2px dashed blue; }',
  ]) {
    assert.deepEqual(await warnings(css), [], css)
  }
})

test('diagram toolbars allow layout in callers but protect button appearance', async () => {
  const css = '.erp-workspace :is(.erp-diagram-view-controls__button, .erp-other) { color: red; }'
  assert.match((await warnings(css))[0], /图形工具栏/u)
  for (const target of ['.erp-diagram-view-controls button', '[data-diagram-zoom-action="fit-all"]']) {
    assert.match((await warnings(`.erp-workspace ${target}:hover { background: red; }`))[0], /图形工具栏/u)
  }
  assert.deepEqual(await warnings(css, 'src/common/components/diagram/diagramViewControls.css'), [])
  assert.deepEqual(await warnings('.erp-workspace .erp-diagram-view-controls { flex-wrap: wrap; }'), [])
})

test('module scope must cover every selector and positive alternative', async () => {
  for (const selector of [
    '.ant-input',
    '.anticon',
    '.is-active input',
    '#root input',
    '.erp-page, input',
    ':not(.erp-page) input',
    ':is(.erp-page, body) input',
  ]) {
    assert.equal(
      (await warnings(`${selector} { color: red; }`)).length,
      1,
      selector
    )
  }
  for (const selector of [
    '.erp-page .ant-input',
    ':is(.erp-page, .erp-other) input',
    '.app-table th',
    'body:has(> .erp-print-root) > *',
  ]) {
    assert.deepEqual(
      await warnings(`${selector} { color: red; }`),
      [],
      selector
    )
  }
})

test('别名页签区分局部类、按钮和外层容器', () => {
  const layout = { classes: new Set(), inline: [], tabLists: new Set(), tabItems: new Set() }
  collectControlLayout(`import Strip from '@/common/components/navigation/SlidingTabList'
    const views = <div className="toolbar"><Strip className={mobile ? 'narrow' : 'wide'}>
      <button role="tab" className="entry" />
    </Strip></div>`, 'example.jsx', layout)
  assert.deepEqual([...layout.tabLists], ['narrow', 'wide'])
  assert.deepEqual([...layout.tabItems], ['entry'])
})

test('页签条控制相邻按钮间距，页面只决定布局和按钮内部图文间距', async () => {
  for (const css of [
    '.page .erp-sliding-tab-list { gap: 4px }',
    '.page :is(.erp-navigation-tabs--fit, .other) { column-gap: 0 }',
    '.page .ant-tabs-nav-list { grid-column-gap: 4px }',
    '.page [role="tablist"] { justify-content: space-between }',
    '@media (max-width: 350px) { .mobile-task-flow-steps { gap: 2px } }',
    '.erp-task-board-scope-filter { gap: 0 }',
    '.erp-dev-task-nav--compact { gap: 0 }',
    '.workflow-task-document-filter__modules { gap: 2px 6px }',
    '.page .ant-tabs-tab + .ant-tabs-tab { margin-left: 2px }',
    '.page :where([role="tab"]) { margin-inline: 4px }',
    '.mobile-task-flow-step { margin: 2px }',
  ]) assert.match((await warnings(css))[0], /页签按钮间距/u, css)
  const owner = 'src/erp/styles/app/control-affordance.css'
  assert.match((await warnings('.erp-navigation-tabs--boxed { gap: 0 }', owner))[0], /页签按钮间距/u)
  assert.deepEqual(await warnings('.erp-sliding-tab-list, .erp-sliding-tabs.ant-tabs > .ant-tabs-nav .ant-tabs-nav-list { gap: 8px }', owner), [])
  assert.deepEqual(await warnings('.page { gap: 6px } .page .erp-sliding-tab-list { margin: 8px; flex-wrap: wrap } .page [role="tab"] { gap: 4px }'), [])
})

test('shared tabs and filter chips keep one appearance owner while allowing page geometry', async () => {
  assert.deepEqual(await warnings('.mobile-role-tasks-page--tabs { background: white; } .detail-tabs .body { color: red; }'), [])
  for (const css of [
    '.erp-page .erp-sliding-segmented { background: white; }',
    '.erp-progress-detail-tabs { border-bottom: 1px solid gray; }',
    '.detail [role="tablist"] { box-shadow: 0 1px red; }',
    '.detail .erp-navigation-tabs--boxed { border-block-end: solid; }',
    '.erp-page .erp-filter-chip[aria-pressed="true"] { border: 0; }',
    '.erp-page .ant-tabs-tab-active { color: #ddd; }',
    '.erp-page .ant-segmented-item-selected { background: white; }',
    '.erp-page { --erp-segmented-bg: white; }',
    '.erp-page { --erp-control-accent: #eee; }',
    '.erp-page { --erp-control-tab-border: #eee; }',
    '.erp-page .erp-mobile-search .ant-input { background: white; }',
    '.erp-page .erp-control-field { border-color: #eee; }',
    '.erp-page { --erp-control-muted: #eee; }',
  ]) {
    assert.match((await warnings(css))[0], /control-affordance/u)
    assert.deepEqual(
      await warnings(css, 'src/erp/styles/app/control-affordance.css'),
      []
    )
  }
  assert.deepEqual(
    await warnings(
      '.erp-page .erp-filter-chip { min-height: 44px; padding: 8px; }'
    ),
    []
  )
  assert.match(
    (
      await warnings('.erp-page { --erp-slider-shadow: inset 0 -3px 0 green; }')
    )[0],
    /内容页签统一使用共享的 2px 指示线/u
  )
  assert.deepEqual(
    await warnings('.erp-page { --erp-slider-shadow: inset 0 0 0 1px green; }'),
    []
  )
})

test('only shared content tab owners define the 2px underline', async () => {
  const selector = [
    '.erp-sliding-tabs.ant-tabs > .ant-tabs-nav .ant-tabs-nav-list',
    '.erp-sliding-tab-list.erp-navigation-tabs',
  ].join(', ')
  const file = 'src/erp/styles/app/control-affordance.css'
  const declaration = '--erp-slider-shadow: inset 0 -2px 0 var(--erp-control-accent);'
  assert.deepEqual(await warnings(`${selector} { ${declaration} }`, file), [])
  for (const [css, source] of [
    [`${selector} { ${declaration} }`, 'src/erp/styles/app/example.css'],
    [`.erp-page { ${declaration} }`, file],
    [`.erp-sliding-segmented.ant-segmented { ${declaration} }`, file],
    [`.erp-sliding-segmented.ant-segmented:not(.ant-segmented-vertical), ${selector} { ${declaration} }`, file],
    [`${selector} { ${declaration.replace('-2px', '-3px')} }`, file],
  ]) {
    assert.match((await warnings(css, source))[0], /内容页签统一/u)
  }
})

test('motion files and custom tab strips cannot define shared control appearance', async () => {
  for (const selector of [
    '.erp-sliding-segmented.ant-segmented .ant-segmented-item',
    '.erp-sliding-tab-list > [role="tab"]',
  ]) {
    for (const file of ['src/erp/styles/app/tabs-motion.css', 'src/erp/styles/app/example.css']) {
      assert.match((await warnings(`${selector} { color: red; }`, file))[0], /control-affordance/u)
      assert.deepEqual(await warnings(`${selector} { transform: translateX(4px); transition: color 200ms; }`, file), [])
    }
  }
})

test('mobile search layout and excluded fields do not claim shared appearance', async () => {
  assert.deepEqual(
    await warnings('.erp-page .erp-mobile-search { max-width: 440px; }'),
    []
  )
  assert.deepEqual(
    await warnings(
      '.erp-page input:not(.erp-control-field) { color: inherit; }'
    ),
    []
  )
  assert.deepEqual(
    await warnings(
      '.erp-mobile-controls .erp-control-field:focus { outline: 0; }',
      'src/erp/styles/app/control-focus.css'
    ),
    []
  )
})

test('duplicate classes are rejected only within the same compound selector', async () => {
  assert.match(
    (await warnings('.erp-page.erp-page input { color: red; }'))[0],
    /重复/u
  )
  assert.match(
    (await warnings('.erp-page :is(.ant-input.ant-input) { color: red; }'))[0],
    /重复/u
  )
  assert.deepEqual(await warnings('.erp-page .erp-page { color: red; }'), [])
})

test('focus painting belongs to the shared control owner, layout and custom controls remain local', async () => {
  const code =
    '.erp-page .ant-input:focus { border-color: green; box-shadow: none; }'
  assert.equal((await warnings(code)).length, 2)
  assert.deepEqual(
    await warnings(code, 'src/erp/styles/app/control-focus.css'),
    []
  )
  assert.deepEqual(
    await warnings(
      '.erp-page .ant-input { width: 100%; } .erp-link:focus-visible { outline: 2px solid green; }'
    ),
    []
  )
})

test('module print rules use a named page and keyframes do not require a scope', async () => {
  assert.match((await warnings('@page { margin: 0; }'))[0], /命名/u)
  assert.deepEqual(
    await warnings(
      '@page erp-report { margin: 0; } @keyframes fade { from { opacity: 0; } to { opacity: 1; } }'
    ),
    []
  )
})

test('control radius has one owner and compound controls may opt into square seams', async () => {
  assert.match(
    (
      await warnings(
        '.erp-page :where(.ant-input, .ant-picker) { border-radius: 12px; }'
      )
    )[0],
    /圆角/u
  )
  assert.deepEqual(
    await warnings(
      '.ant-input { border-radius: 12px; }',
      'src/erp/styles/app/control-foundation.css'
    ),
    []
  )
  assert.deepEqual(
    await warnings(
      '.erp-range .ant-picker { --erp-control-radius: 0; } .erp-card { border-radius: 12px; }'
    ),
    []
  )
})

test('Tailwind form styles require opt-in classes and cannot reset AntD native inputs', async () => {
  const { css } = await postcss([
    tailwindcss({
      ...tailwindConfig,
      content: [
        {
          raw: '<input class="form-input form-radio block"><select class="form-select"></select><textarea class="form-textarea"></textarea>',
        },
      ],
      corePlugins: { preflight: false },
    }),
  ]).process('@tailwind base; @tailwind components; @tailwind utilities;', {
    from: undefined,
  })
  for (const name of ['input', 'radio', 'select', 'textarea']) {
    assert.match(css, new RegExp(`\\.form-${name}`))
  }
  assert.doesNotMatch(css, /\[type=['"](?:text|password|email|radio)['"]\]/u)
})

test('control geometry belongs to one owner even in shared theme and modal files', async () => {
  for (const file of [
    'src/erp/styles/app/example.css',
    'src/erp/styles/app/business-modals.css',
    'src/erp/styles/app/theme-overrides.css',
    'src/erp/styles/app/control-foundation.css',
  ]) {
    for (const declaration of ['height: 44px', 'min-block-size: 40px', 'line-height: 1.45', 'padding: 6px 10px']) {
      assert.match((await warnings(`.erp-page .ant-select-selector { ${declaration}; }`, file))[0], /business-control-rhythm/u)
    }
  }
  assert.deepEqual(await warnings(
    '.erp-page .ant-select-selector { height: var(--erp-control-height); }',
    'src/erp/styles/app/business-control-rhythm.css'
  ), [])
})

test('geometry checks inspect the target compound without confusing parents or exclusions', async () => {
  for (const selector of [
    '.erp-page :where(.ant-input, .ant-picker)',
    '.erp-page :is(.ant-select, .erp-summary)',
    '.erp-page .ant-input-textarea-affix-wrapper',
    '.erp-page .ant-input-number-input-wrap',
    '.erp-page .ant-select-selection-wrap',
    '.erp-page .ant-select-selection-overflow',
    '.erp-page .ant-picker-input',
    '.erp-page .ant-select-single .ant-select-selection-item',
    '.erp-page .ant-picker-input > input',
    '.erp-page .ant-picker input',
    '.erp-page .ant-input-textarea-affix-wrapper > textarea',
    '.erp-page :where(.ant-input-affix-wrapper > input)',
    '.erp-page .ant-picker-input :is(input, textarea)',
  ]) {
    assert.match((await warnings(`${selector} { height: auto; }`))[0], /business-control-rhythm/u)
  }
  for (const css of [
    '.erp-page .ant-select-selector { width: 100%; min-width: 0; padding-inline: 12px; }',
    '.erp-page { --erp-control-height: 44px; display: grid; gap: 8px; }',
    '.erp-page:has(.ant-select) { height: 100%; }',
    '.erp-page:not(.ant-input) { min-height: 100px; }',
    '.erp-page .ant-select .erp-help { line-height: 1.5; }',
    '.erp-page textarea { min-height: 120px; }',
  ]) {
    assert.deepEqual(await warnings(css), [], css)
  }
})

test('textarea wrappers keep radius ownership without claiming counter or popup layout', async () => {
  const css = '.erp-page .ant-input-textarea-affix-wrapper { border-radius: 12px; }'
  assert.match((await warnings(css))[0], /圆角/u)
  assert.deepEqual(await warnings(css, 'src/erp/styles/app/control-foundation.css'), [])
  for (const selector of [
    '.erp-page .ant-input-data-count',
    '.erp-page .ant-input-clear-icon',
    '.erp-picker-popup .ant-select-item-option',
  ]) {
    assert.deepEqual(await warnings(`${selector} { height: 24px; padding: 4px; }`), [], selector)
  }
})

test('selected value text has one owner while dropdown options remain independent', async () => {
  const file = 'src/erp/styles/app/control-foundation.css'
  assert.match((await warnings('.erp-page .ant-select-selection-item { overflow: hidden; }'))[0], /control-foundation/u)
  assert.deepEqual(await warnings('.ant-select-single .ant-select-selection-item { white-space: nowrap; text-overflow: ellipsis; }', file), [])
  for (const selector of [
    '.ant-select-single .ant-select-selection-item',
    'td .ant-select-selection-item',
    '.ant-select:not(.ant-select-multiple) .ant-select-selection-item',
    ':is(.ant-select-single, .ant-select-multiple) .ant-select-selection-item',
    '.ant-select-multiple .ant-select-selection-item, .ant-select-single .ant-select-selection-item',
  ]) {
    assert.match((await warnings(`${selector} { white-space: normal; }`, file))[0], /单行省略/u)
  }
  assert.deepEqual(await warnings('.ant-select-multiple .ant-select-selection-item { white-space: normal; }', file), [])
  assert.deepEqual(await warnings('.erp-picker-popup .ant-select-item-option-content { white-space: normal; line-height: 1.5; }'), [])
})

test('ERP and workbench modules share the date trigger and floating calendar style owners', async () => {
  const rangeOwner = 'src/erp/components/business-list/filterDateRangePicker.css'
  const calendarOwner = 'src/erp/styles/app/business-tables.css'
  for (const file of ['src/erp/components/sample.css', 'src/dev-workbench/styles/sample.css']) {
    for (const css of [
      '.erp-page .erp-filter-date-trigger { inline-size: 180px; }',
      '.erp-page > .erp-filter-date-control { --erp-date-trigger-padding: 0; }',
      ':is(.erp-filter-date-control, .erp-filter-date-panel) { inline-size: 300px; }',
      '.erp-filter-date-popover .ant-popover-inner { padding: 2px; }',
      '.erp-page .erp-filter-date-calendar button { background: white; }',
    ]) {
      assert.match((await warnings(css, file))[0], /filterDateRangePicker\.css/u)
      assert.deepEqual(await warnings(css, rangeOwner), [])
    }
    for (const css of [
      '.erp-page .ant-picker-dropdown { z-index: 10000; }',
      '.erp-page .ant-picker-panel-container { padding: 4px; }',
      '.erp-business-date-time-picker-dropdown .ant-picker-time-panel { width: 120px; }',
    ]) {
      assert.match((await warnings(css, file))[0], /business-tables\.css/u)
      assert.deepEqual(await warnings(css, calendarOwner), [])
    }
    assert.deepEqual(await warnings(`
      .erp-page .erp-filter-date-control { flex: 0 1 240px; max-inline-size: 100%; }
      .erp-page:has(.erp-filter-date-trigger) { grid-template-columns: 1fr 1fr; }
      .erp-filter-date-control + .erp-page-action { margin: auto; }
      [data-sample-usage-highlight]:where(.erp-filter-date-trigger, .erp-filter-date-actions > button) { --erp-control-usage-offset: -3px; }
      .erp-page-modal .ant-modal-body { overflow-y: auto; }
    `, file), [])
    assert.match((await warnings('.erp-page .ant-input-search { flex: 1; }', file))[0], /SearchInput/u)
  }

  const theme = 'src/erp/styles/app/theme-overrides.css'
  const scope = 'src/common/components/overlay/overlay-scope.css'
  assert.deepEqual(await warnings('[data-erp-theme="dark"] .ant-picker-panel-container { background: black; }', theme), [])
  assert.match((await warnings('[data-erp-theme="dark"] .ant-picker-panel-container { padding: 8px; }', theme))[0], /business-tables\.css/u)
  assert.deepEqual(await warnings('.app-overlay-scope .ant-picker-dropdown { max-width: 100%; }', scope), [])
  assert.match((await warnings('.app-overlay-scope .ant-picker-dropdown { color: red; }', scope))[0], /business-tables\.css/u)
})
