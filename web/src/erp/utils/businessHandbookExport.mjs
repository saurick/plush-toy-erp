import { Remarkable } from 'remarkable'
import { extractMarkdownHeadings, MARKDOWN_OVERVIEW_MARKER } from '../../common/components/markdown/anchors.mjs'
import {
  BUSINESS_HANDBOOK_FULFILLMENT_ANCHOR,
  BUSINESS_HANDBOOK_FULFILLMENT_TITLE,
  BUSINESS_HANDBOOK_TITLE,
  getBusinessHandbookIntroductions,
  getBusinessPageHandbookSections,
  renderBusinessHandbookFulfillmentMarkdown,
} from '../config/businessHandbook.mjs'

const escapeHtml = (value) =>
  String(value ?? '').replace(
    /[&<>"']/gu,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        char
      ]
  )

export function wrapHandbookHtml(title, content, directoryStyles) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><style>
body{font:15px/1.8 system-ui,"Noto Sans SC","PingFang SC",sans-serif;color:#222;background:#fff;max-width:900px;margin:auto;padding:32px 24px;overflow-wrap:anywhere}h1,h2,h3{line-height:1.5}h1{font-size:28px}h2{font-size:22px;margin-top:36px;padding-bottom:8px;border-bottom:1px solid #ddd}h3{font-size:17px;margin-top:24px}a{color:#943363}p,li,dd{orphans:3;widows:3}dt{font-weight:600}dd{margin:4px 0 14px}.handbook-detail{display:grid;grid-template-columns:128px minmax(0,1fr);gap:14px;margin-bottom:12px;break-inside:avoid}.handbook-detail dd{margin:0}table{width:100%;border-collapse:collapse;font-size:14px}td,th{border:1px solid #ddd;padding:8px;text-align:left;vertical-align:top}pre{white-space:pre-wrap;background:#f5f5f5;padding:12px}code{font-size:13px}img{max-width:100%}@media(max-width:600px){body{padding:20px 16px}table{table-layout:fixed}td,th{padding:8px 6px}td:first-child,th:first-child{width:28%}.handbook-detail{grid-template-columns:minmax(0,1fr);gap:4px}}@page{size:A4;margin:18mm 16mm}@media print{body{font-size:14px;padding:0;max-width:none}h1{font-size:26px}h2{font-size:20px;break-before:auto;break-after:avoid}h3{font-size:16px;break-after:avoid}nav.erp-directory+article{break-before:page}table{font-size:12px}tr{break-inside:avoid}a{color:inherit;text-decoration:none}pre{font-size:12px}header p{font-size:12px}}
.erp-directory{--erp-text:#222;--erp-primary:#943363;--erp-primary-strong:#943363;--erp-interactive-bg-hover:#faf2f6;--erp-font-small:14px;columns:2;column-gap:24px}.erp-directory-item{break-inside:avoid}@media screen and (max-width:600px){.erp-directory{columns:1}}
${directoryStyles}
</style></head><body>${content}</body></html>`
}

const renderContents = (items) => `<nav class="erp-directory" aria-label="目录">${items.map(({ id, title }) => `<a class="erp-directory-item" href="#${escapeHtml(id)}">${escapeHtml(title)}</a>`).join('')}</nav>`

export const PROJECT_MANUAL_TITLES = Object.freeze([
  BUSINESS_HANDBOOK_TITLE,
  '管理员与实施手册',
  '技术维护与运维手册',
])

export function renderBusinessHandbookHtml({ guides, pages }, directoryStyles) {
  const chapters = [
    ...getBusinessHandbookIntroductions(guides, pages),
    ...pages.map((page) => ({
      id: page.key,
      title: page.title,
      sections: getBusinessPageHandbookSections(page),
    })),
  ]
  const anchor = (id) => id.replaceAll(':', '-')
  const fulfillment = renderBusinessHandbookFulfillmentMarkdown(pages)
  const fulfillmentSection = fulfillment
    ? `<section aria-labelledby="${BUSINESS_HANDBOOK_FULFILLMENT_ANCHOR}"><h2 id="${BUSINESS_HANDBOOK_FULFILLMENT_ANCHOR}">${BUSINESS_HANDBOOK_FULFILLMENT_TITLE}</h2>${new Remarkable({ html: false }).render(fulfillment)}</section>`
    : ''
  return wrapHandbookHtml(
    BUSINESS_HANDBOOK_TITLE,
    `<header><h1>${BUSINESS_HANDBOOK_TITLE}</h1><p>离线业务使用手册。页面说明、字段词条和本册使用同一份办理规则，实际办理以当前发布版本、账号权限及业务状态为准。可使用浏览器查找、打印或保存为 PDF。</p></header>${fulfillmentSection}${renderContents(chapters.map(({ id, title }) => ({ id: anchor(id), title })))}${chapters
      .map(
        (c) =>
          `<article id="${escapeHtml(anchor(c.id))}"><h2>${escapeHtml(c.title)}</h2>${c.sections.map((s) => `<section><h3>${escapeHtml(s.title)}</h3>${(s.paragraphs || []).map((p) => `<p>${escapeHtml(p)}</p>`).join('')}${s.steps?.length ? `<ol>${s.steps.map((text) => `<li>${escapeHtml(text)}</li>`).join('')}</ol>` : ''}${s.rows?.length ? `<dl>${s.rows.map(([label, text]) => `<div class="handbook-detail"><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(text)}</dd></div>`).join('')}</dl>` : ''}</section>`).join('')}</article>`
      )
      .join('')}`,
    directoryStyles,
  )
}

export function renderProjectManualHtml(manual, directoryStyles) {
  const headings = extractMarkdownHeadings(manual.markdown, [1, 2, 3, 4, 5, 6])
  const markdown = new Remarkable({ html: false })
  markdown.renderer.rules.image = () => '[图片]'
  let ordinal = 0
  markdown.renderer.rules.heading_open = (tokens, index) =>
    `<h${tokens[index].hLevel} id="${escapeHtml(headings[ordinal++].id)}">`
  const contents = renderContents(headings.filter((heading) => heading.level === 2))
  const source = manual.markdown.replace(
    /(!?)\[([^\]]+)\]\(([^)]+)\)/gu,
    (original, image, label, href) => {
      if (image || /^(?:https?:|mailto:|#)/u.test(href)) return original
      const file = href.split('#')[0]
      if (PROJECT_MANUAL_TITLES.some((title) => file === `${title}.md`)) {
        return `[${label}](${href.replace(/\.md(?=#|$)/u, '.html')})`
      }
      return `${label}（源码专题：\`${href}\`）`
    }
  )
  const body = markdown.render(source.replace(`${MARKDOWN_OVERVIEW_MARKER}\n\n`, ''))
  return wrapHandbookHtml(manual.title, body.replace(/<h2\b/u, `${contents}<h2`), directoryStyles)
}
