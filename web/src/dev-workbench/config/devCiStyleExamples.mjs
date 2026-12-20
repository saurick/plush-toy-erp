import { horizontalTolerance, withinViewport } from '../../../scripts/style-l1/viewportWidth.mjs'

// 每个选项也是 Stylelint 合同用例。第一项是对照组，最后一项是默认展示的受阻样例。
const input = '.erp-page .ant-input'
const inherited = 'width: 100%;'
function sample(label, declaration, accepted = false) {
  return { label, declaration, accepted }
}

export const styleExamples = [
  {
    title: '选中项左侧色条',
    selector: '.erp-menu button[aria-pressed="true"]',
    help: '选中行用浅底色和文字标识。左边框最多 1 px，内阴影形成的粗色条也会被拦截。',
    samples: [
      sample('仅浅底', 'background: var(--erp-primary-soft); color: var(--erp-primary);', true),
      sample('1 px 边框', 'border-inline-start: 1px solid var(--erp-primary);', true),
      sample('2 px 边框', 'border-inline-start: 2px solid var(--erp-primary);'),
      sample('3 px 内阴影', 'box-shadow: inset 3px 0 var(--blue);'),
    ],
  },
  {
    title: '输入框圆角',
    selector: input,
    help: '圆角由共享控件统一设置。即使外观一样，页面也不能重复声明。',
    samples: [sample('共享圆角', inherited, true), sample('页面指定 6 px', 'border-radius: 6px;'), sample('页面指定 18 px', 'border-radius: 18px;')],
  },
  {
    title: '输入框高度',
    selector: input,
    help: '页面分配可用空间，输入框高度由共享控件维护。',
    samples: [sample('共享高度', inherited, true), sample('页面指定 34 px', 'height: 34px;'), sample('页面指定 48 px', 'height: 48px;')],
  },
  {
    title: '输入焦点',
    selector: `${input}:focus`,
    help: '焦点边框和阴影由共享控件维护，页面不能单独移除或覆盖。',
    samples: [sample('共享焦点', inherited, true), sample('移除阴影', 'box-shadow: none;'), sample('改为绿色', 'border-color: green;')],
  },
  {
    title: '强制样式优先级',
    selector: '.erp-page',
    rule: 'declaration-no-important',
    help: '两边内边距都是 12 px，使用 !important 强制覆盖仍会被拦截。',
    samples: [sample('正常声明', 'padding: 12px;', true), sample('强制优先', 'padding: 12px !important;')],
  },
]

export const viewportExample = {
  title: '页面横向溢出',
  rule: '浏览器布局断言',
  help: `视口宽度为 1024 px 时，页面和正文宽度都不能超过 ${1024 + horizontalTolerance} px。`,
  samples: [0, horizontalTolerance, 44].map((extra) => ({
    label: `超出 ${extra} px`, extra, accepted: withinViewport(1024 + extra, 1024),
  })),
}
