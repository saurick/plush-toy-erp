import { BUSINESS_USABILITY_CATALOG } from './businessUsabilityCatalog.mjs'
import { ENGINEERING_MATERIAL_HELP } from './engineeringMaterialHelp.mjs'
import { ROLE_HELP_GUIDES } from './roleHelpContent.mjs'
import { getBusinessHandbookOperations } from './businessHandbookOperations.mjs'
import { MARKDOWN_OVERVIEW_MARKER } from '../../common/components/markdown/anchors.mjs'

export const BUSINESS_HANDBOOK_TITLE = '业务使用手册'
export const BUSINESS_HANDBOOK_FULFILLMENT_TITLE = '从接单到交付结算'
export const BUSINESS_HANDBOOK_FULFILLMENT_ANCHOR = 'handbook-fulfillment-overview'
const GENERAL_CHAPTERS_TITLE = '通用操作与岗位交接'
const DEFAULT_HANDBOOK_PAGES = [...BUSINESS_USABILITY_CATALOG, ENGINEERING_MATERIAL_HELP]
const FULFILLMENT_HANDOFFS = [
  ['sales-orders', '销售接单', '记录客户需求和交期，按条件提交订单。销售查订单是否生效，工程可先准备已有资料。'],
  ['engineering-material-request', '工程资料和用料', '准备样品、产品和物料清单（BOM）。订单生效且资料齐备后核对用料汇总与审批，通过后按条件交采购和生产准备。'],
  ['accessories-purchase', '采购与备料', '采购跟进到货，仓库实点，品质逐行检验。仓库确认可办行后，按收货单和明细查实际入库流水。'],
  ['production-orders', '生产排程与工序', '生产订单发布后由 PMC 跟进排程。开工前核对所需材料，按工序和批次查完工、检验和交接。'],
  ['processing-contracts', '按需委外', '工序需要外发时核对合同、发料、回货与检验。按实际来源查后续工序、库存或加工应付条件。'],
  ['inbound', '成品入库与包装', '手工完成后，仓库确认成品入库，接着核对成品质检、包材和查货包装是否办妥。'],
  ['shipments', '出货与放行', '财务放行后，由业务确认实际出货。办理后核对出货状态及库存出库流水。'],
  ['receivables', '财务结算', '按实际出货核对应收来源。应付按办结且有入库的采购收货或符合条件的委外来源办理，实际收付款及核销到财务单据查。'],
]
const PURCHASE_RECEIPT_STEPS = [
  {
    pageKey: 'accessories-purchase',
    title: '登记到货',
    detail: '从已批准的采购订单登记实点数量，读回采购收货单、收货明细和待检记录。',
  },
  {
    pageKey: 'quality-inspections',
    title: '质量检验',
    detail: '按同一收货单和来源行查有效检验。待检行继续检验，拒收未处置行按原行跟进退厂或补换。',
  },
  {
    pageKey: 'inbound',
    title: '确认入库',
    detail: '仓库确认收货单，系统过账合格或获让步接收且尚未入库的可办行。异常按受影响的收货行处理。',
  },
  {
    pageKey: 'inventory',
    title: '核对库存',
    detail: '按收货单和行号查入库流水。核对当前结存时，按仓库、物料、单位和批次查库存余额。',
  },
  {
    pageKey: 'payables',
    title: '财务应付',
    detail: '每行已入库或完成拒收处置且整单有实际入库后，由财务按正式来源建立应付草稿。缺价先由采购补齐。',
  },
]

const getPurchaseReceiptSteps = (pages) =>
  PURCHASE_RECEIPT_STEPS.filter(({ pageKey }) => pages.some(({ key }) => key === pageKey))

export function renderBusinessHandbookFulfillmentMarkdown(pages = DEFAULT_HANDBOOK_PAGES) {
  const pageKeys = new Set(pages.map(({ key }) => key))
  const handoffs = FULFILLMENT_HANDOFFS.filter(([key]) => pageKeys.has(key))
  if (!handoffs.length) return ''
  return [
    '| 环节与办理入口 | 交接时核对什么 |',
    '| --- | --- |',
    ...handoffs.map(([key, title, detail]) => `| [${title}](#${key}) | ${detail} |`),
    '',
    '排程和备料按各自条件推进。有效订单或合同有首款约定时，可以在形成应收应付前登记并走实际收付款确认。各环节按当前权限和单据条件办理。',
  ].join('\n')
}

const section = (key, title, paragraphs, extra = {}) => ({
  key,
  title,
  paragraphs,
  ...extra,
})
const chapter = (key, title, summary, sections) => ({
  id: `handbook:${key}`,
  kind: 'chapter',
  title,
  summary,
  sectionTitle: GENERAL_CHAPTERS_TITLE,
  sections,
})

const generalChapters = [
  chapter(
    'start',
    '开始使用',
    '从登录、工作台到第一次办理，先认识资料、单据和业务结果。',
    [
      section('scope', '这本手册怎样用', [
        '本手册说明当前产品已经提供的操作。公司启用范围、账号岗位、数据范围和当前业务状态共同决定实际可见内容与可用动作。',
        '办理时，在当前业务页查看“这页怎么用”和字段旁的说明。系统学习或培训时，按本手册目录查找任务、填写规则和交接方式。',
        '实施人员和项目维护人员可以阅读同版本的管理实施册与技术运维册。离线交付包提供 HTML、Markdown 和 PDF。',
      ]),
      section('login', '登录与找到入口', [], {
        steps: [
          '使用管理员已开通的账号登录；遇到账号停用、密码或验证码提示时，按页面提示处理。',
          '从任务管理的“待我处理”打开本人要办的事项。',
          '按业务模块打开资料或单据；菜单中没有入口时，联系管理员核对公司启用范围和账号权限。',
          '办理后回到原记录重新查看状态与结果。退出账号后，不把其他账号的数据当作当前账号的工作内容。',
        ],
      }),
      section('objects', '先分清资料、单据和事实', [], {
        rows: [
          [
            '基础资料',
            '客户、供应商、产品、材料和加工环节等资料提供业务引用；先搜索已有资料，确认后再新建。',
          ],
          [
            '来源单据',
            '销售、采购、委外和生产订单表达本次业务需求或承诺。草稿、提交、批准和生效含义分别核对。',
          ],
          [
            '业务结果',
            '入库、库存、检验、实际出货、应收应付和实际收付款，须在对应正式业务记录中核对。',
          ],
          [
            '协同任务',
            '记录谁办理、何时交接和处理结论；任务完成不能替代对应业务结果。',
          ],
          [
            '章节中的关联资料',
            '说明可衔接的业务范围；办理时仍须核对本次对象的真实关联和允许动作。',
          ],
        ],
      }),
    ]
  ),
  chapter(
    'work',
    '工作台、任务与进度',
    '找到当前工作，判断轮到谁，办理后回来源核对结果。',
    [
      section('workbench', '工作台与任务管理', [
        '工作台按权限展示业务汇总。任务管理按岗位权限展示待处理、审批、风险及历史事项。先核对单据、环节、办理人、时间和受阻原因，再进入实际办理页面。',
        '审批前核对来源、数量或金额、交期和必要附件。资料不完整时写清退回原因与补充要求，不替来源岗位补造资料。',
        '完成任务后检查处理记录和交接结果，再回来源单据核对状态；任务显示完成不表示订单已生效或库存、出货、财务已经完成。',
      ]),
      section('summaries', '工作台中的业务汇总', [
        '工作台按权限展示优先任务。电脑可切换待处理、待审批和需关注，再从任务管理查看完整队列。手机工作台可点「风险」或「跨岗风险」查看完整清单，点「含超时」只看其中已超时的任务。有相应权限时，还可以查销售订单与材料汇总，按币种和收付方向查看本月已入账合计。',
        '手机工作台默认打开「待办」。点标题下方的「业务汇总」，在顶部切换获准的销售订单、材料或收付款汇总。只有一种汇总可查时直接显示该汇总，仅有任务权限时直接显示待办。销售订单和材料汇总点列表末尾的「再显示」追加下一批，失败可在原位重试。切回页签后继续原来的搜索和阅读位置。',
        '电脑版在工作台的「汇总类型」选择获准的汇总。没有汇总权限且可进入任务管理的岗位，登录后直接进入「待我处理」。',
        '销售订单汇总按每张订单的产品明细展示，可在主搜索查单号、产品或款号，在筛选中选择客户、跟单业务人员、订单状态和日期。点日期摘要，在同一气泡切换下单日期或计划交付日期。快捷项直接更新结果，自选范围点「应用日期」。选择“导出当前筛选”下载 CSV，或打开原销售订单核对。生产数量包含订单数量与船头版数量，未出货数根据实际出货记录计算，计划交付日期优先采用明细交期。单价等商业资料仍按账号权限显示。',
        '收付款汇总默认查看本月 1 日至今天（中国业务日期）。点开「统计期间」，选本月、今天、上月或全部历史会立即更新。也可在同一浮层的日历上选起止日，再点「应用日期」。窄屏一次显示一个月，可用左右箭头翻月。按实际收付日期只统计已入账单据，各币种分开显示。点金额分页查看对应收付日期、单号、账户摘要、凭据和金额，关闭后继续查看原期间。收付款列表的“表格工具 → 查看金额汇总”仍可核对任意筛选范围。',
        '材料汇总按已提交的用料审批记录查找，筛选订单或审批状态后打开本次提交详情，核对冻结材料、数量和审批进度；未提交的编制草稿不会出现在该清单。汇总查询不生成采购、库存或财务记录。',
      ]),
      section('tracking', '跟踪进度与异常', [
        '需要按单据找人协调时，在电脑「任务管理 → 任务查询」选择「全部可见」「进行中」或「已结束」，再点「按单据汇总」。当前搜索和筛选会保留。点单号可查有权限的关联事项、责任人和处理记录，点事项进入任务详情。手机版任务管理和进度看板的长列表在末尾点「再显示」追加下一批，返回后从原位置接着查看。核对实际交付和生产数量时打开「进度看板」。',
        '查看流程时，可在任务信息点「本次流程」，或从来源单据的相关任务、提交回执打开对应流程。电脑在流程查询中可点「返回任务查询」。手机的待办和已办按任务查找。',
        '在进度看板切换到「订单交付」，查看权限内产品行的交期、实际出货和待交数量。电脑端单击该行普通区域或最右侧的「查看进度」，手机端点进度卡，可核对当前卡点和处理结果。也可以从销售订单选中一单并点「查看交付进度」。管理层按授权切换全局整单、生产和经营统计。',
        '电脑端在「当前关注 / 处理人」点单项待办的任务名可打开任务详情，点多项待办的数量可查看本单待处理任务。',
        '进度看板的「订单交付」可在「整单」和「产品明细」间切换。整单看交期、阻塞和处理人，明细按产品核对已出货与剩余待交。电脑端在「订单交付」和「生产执行」的筛选中都可按姓名查找处理人或业务负责人。选中后立即更新，点「收起」返回看板。',
        '在「委外管理」选中加工合同并点「查看详情」，从「回货进度」核对预计回货日期、已回和待回数量。点批次号可在当行下查看回货记录和有权读取的质检结果。已回货扣除已入账的退回数量，仓库范围受限时只显示可查看的回货批次。工序委外从生产执行核对。',
        '进度看板的「经营统计」按权限提供「交付汇总」和「应收账龄」。手机先看卡片，点「筛选」调整条件，展开「其余统计项」或「筛选结果合计」核对更多数值。电脑在报表上方查询，默认看表格和表尾合计。点「订单交期」可选快捷期间，或在日历中选择并应用起止日期。切换「图表」可比较电脑当前页或手机已加载的分组。点名称、状态数字或图表色块核对来源，返回后继续查看原结果。',
        '查看任务或业务记录中的流程、异常与历史记录，核对同一来源和本次对象。有差异时保留来源单号，交对应责任岗位处理。',
      ], {
        rows: [
          ['查看订单阶段', '在订单进度的「总览」里直接查看各环节。'],
          ['查看关联待办', '切到「任务」，在对应待办上点「打开任务详情」。点「返回关联任务」回到原筛选和任务位置。'],
          ['查看关联生产单', '在生产单列表点「查看生产单进度」，核对生产单与来源订单。点「返回订单进度」回到原来的生产单位置。'],
        ],
      }),
      section('mobile', '手机办理', [
        '公司和账号已开放手机岗位入口时，可进入对应岗位的手机待办。是否允许办理仍取决于同一套账号权限、业务状态和服务端校验。',
        '无入口、加载失败或无权限时按页面提示处理。手机从任务信息、办理和结果三个步骤与当前任务核对，具体字段可在办理页就地查看说明。',
      ], {
        steps: [
          '从「待办」或「已办」打开对应任务，先在「任务信息」核对来源、责任、办理期限和所需资料。',
          '在「任务办理」核对可用动作并按当前权限办理。已经处理的任务可直接从页头进入「结果回执」，核对办理人、意见和实际结果。',
          '返回原列表继续查本岗位任务。需要确认出货、库存或财务是否已经生效时，按权限查对应的正式业务记录。',
        ],
      }),
    ]
  ),
  chapter(
    'entry',
    '填写、保存与状态',
    '理解自动带值、金额数量、草稿、提交和受控更正。',
    [
      section('fields', '自动带入的资料仍需核对', [
        '选择客户、供应商、产品、规格、材料或来源单据后，核对本单带出的联系人、地址、单位、数量、价格和交易条件。切换或清空来源时，重新检查原值是否仍适用。',
        '已有订单和已冻结资料按该记录保存的内容办理；修改档案不表示旧单据已重新确认。来源缺失时先核实，不把空值当作零或默认事实。',
      ]),
      section('quantities', '数量、金额和日期', [
        '数量按对应单位允许的精度填写，金额按当前单据币种核对；不同币种不直接相加。页面展示的公式、来源和变更影响可从字段说明（ⓘ）查阅。',
        '销售订单每行金额由订购数量与单价计算；运费和计税条件另行核对。账期与到期日按来源单据冻结条件计算，缺失条件不能当作 0 天。具体计算见对应业务章节。',
      ]),
      section('save', '草稿、提交与生效', [], {
        steps: [
          '先核对必填项与来源，保存后重新查看当前记录。',
          '需要审批的单据按页面提交，检查提交状态和对应任务。',
          '被退回时先查看原因，再按当前允许动作修改或重建并重新提交。',
          '只有来源单据达到相应业务状态，才向下游交接；不能把保存成功、提交成功或任务完成当作全部业务已完成。',
        ],
      }),
      section('correction', '取消、停用与更正', [
        '主数据通常使用启用或停用；来源单据使用当前允许的取消、关闭或归档。已生效、已过账或被引用的记录不能按普通草稿随意删除。',
        '已过账业务使用对应页面提供的取消、冲正、调整或受控更正，保留原记录与追踪。不要重复建单或直接改余额来掩盖差异。',
      ]),
    ]
  ),
  chapter(
    'tools',
    '打印、附件与历史记录',
    '在业务办理之外核对输出、文件和可追踪记录。',
    [
      section('print', '模板与打印', [], {
        steps: [
          '从业务记录或模板打印中心进入对应打印工作区，核对当前单据、模板、内容及可用资料。',
          '在预览中核对明细、分页、签字区和必要图片；有缺值或输出提示时先回来源核实。',
          '按当前工作区提供的打印或 PDF 动作输出；多份、批量和模板编辑以该工作区实际提供的功能为准。',
          '打印后仍以正式业务记录判断是否已批准、出货或收付；打印和导出本身不改变业务状态。',
        ],
      }),
      section('print-center', '从模板中心与业务记录打开打印', [
        '模板打印中心提供采购合同、加工合同、物料分析明细表、色卡和作业指导书。选择左侧模板，阅读右侧填写说明，再点击“打开编辑与打印”；这里打开的是示例，真实单据须从相应采购、委外或 BOM 业务记录进入。',
        '进入真实打印工作区后先核对来源单号、模板及当前窗口中的草稿内容。打印草稿中的文字或图片调整不反向修改业务档案；要更正实际业务资料时，回来源记录按允许动作办理，再重新核对输出。',
      ]),
      section('attachments', '附件和图片', [
        '仅在对应页面提供附件入口时上传业务所需资料，遵守页面提示的类型、大小和数量限制。上传后确认列表或预览可重新打开。',
        '不要把暂时上传、预览缓存或本机文件当作业务已保存；保存后重新查看关联记录。上传失败时保留当前输入并按提示重试。',
      ]),
      section('history', '业务历史与系统操作记录', [
        '历史记录中心用于查看已提供的业务历史；任务事件、来源记录和业务审计应结合单号与对象核对。',
        '先选择当前账号可查的记录类型，再按历史状态及编号、名称或业务摘要搜索。选择一条记录后可“查看详情”或“前往所属模块”，也可导出当前筛选结果；没有可查类型、读取失败和筛选无匹配是不同情况，按页面提示处理。',
        '系统操作记录供获授权人员查询系统动作。操作日志帮助排查问题，不能代替入库、出货、财务等正式业务记录。',
      ]),
    ]
  ),
  chapter(
    'problems',
    '常见问题与恢复',
    '遇到看不到、不能操作、失败或结果不确定时，知道下一步找谁。',
    [
      section('access', '看不到菜单或按钮', [
        '先确认当前账号、公司启用范围和页面位置，再请管理员核对岗位、菜单、数据范围和敏感操作权限。能阅读帮助不表示有权办理对应业务。',
        '按钮不可用时查看当前状态、来源、余额或数量、审批、检验、包装等前置条件。切换设备和刷新页面不会绕过这些条件。',
      ]),
      section('uncertain', '点击后失败或没有明确结果', [], {
        steps: [
          '保留当前输入、来源单号与页面提示，不连续重复提交。',
          '重新查询同一记录，核对状态、明细和任务，确认操作是否已经成功。',
          '确认未成功且页面允许时再重试；仍无法确定时交管理员或对应责任岗位核对。',
          '恢复后回同一来源和本次对象继续，检查是否出现重复单据或重复办理。',
        ],
      }),
      section('report', '怎样提供有效的问题信息', [
        '说明当前页面、来源单号、本次对象、想做的动作、页面提示和已查询到的结果；截图只保留问题相关内容。',
        '不要提供密码、完整令牌或无关客户隐私。涉及业务差异先找来源责任岗位，涉及账号、运行或文件不可用再找管理员。',
      ]),
    ]
  ),
]

export function getBusinessHandbookIntroductions(guides = ROLE_HELP_GUIDES, pages = DEFAULT_HANDBOOK_PAGES) {
  const startChapter = generalChapters[0]
  const purchaseReceiptSteps = getPurchaseReceiptSteps(pages)
  const receiptSections = purchaseReceiptSteps.length
    ? [section('purchase-receipt', '采购收货连续办理', [], {
        rows: purchaseReceiptSteps.map(({ title, detail }) => [title, detail]),
      })]
    : []
  const roleChapter = chapter(
    'roles',
    '岗位责任与交接',
    '按当前帮助岗位核对工作顺序、完成标准、交接与异常责任。',
    guides.map((guide) =>
      section(
        guide.key,
        guide.label,
        [guide.headline, guide.completion, guide.handoff, guide.caution].filter(
          Boolean
        ),
        {
          steps: guide.workflow,
          rows: guide.exception
            ? [
                ['遇到异常', guide.exception.trigger],
                ['交给谁', guide.exception.returnTo],
                ['怎样恢复', guide.exception.doneWhen],
                ...guide.exception.steps.map((text, index) => [
                  `处理 ${index + 1}`,
                  text,
                ]),
              ].filter(([, value]) => value)
            : [],
        }
      )
    )
  )
  return [
    { ...startChapter, sections: [...receiptSections, ...startChapter.sections] },
    generalChapters[1],
    roleChapter,
    ...generalChapters.slice(2),
  ]
}

export function getBusinessPageHandbookSections(page) {
  const operations = getBusinessHandbookOperations(page.key)
  const sourceSections =
    page.key === 'sales-orders'
      ? [
          section('delivery-date-changes', '调整未交余量的交期', [], {
            steps: [
              '打开已生效的销售订单详情，点「申请改期」，选择需要改期的明细。核对当前承诺、已出货和剩余待交数量。',
              '填写新交期、改期原因和客户确认依据，提交后可直接查看待确认申请。返回详情时，明细页和滚动位置保留；未提交的填写内容保留到关闭详情。',
              '另一位有确认权限的经办人打开同一订单的「查看改期申请」，按当前待交量核对并点「确认生效」。若数量或申请状态已变，先刷新。若已交齐、关闭或因出货冲正扩大范围，按页面提示结束这次申请。',
              '在详情或交付进度核对待交的新日期。原计划仍可查，历次申请、数量、经办人与办理结果在「查看改期记录」中查阅。',
            ],
          }),
          section('excel-drafts', '从 Excel 辅助新建订单草稿', [
            '在销售订单页面选择支持的 .xlsx 汇总表，按订单编号分组，选择本次要处理的候选订单，核对客户、产品需求、数量、单位、币种及原表行证据和嵌入图片。',
            '确认后逐单保存为新草稿。出现部分成功时保留已保存结果，核对失败项后再继续，不重复建立已经保存的订单。',
            '辅助录入不覆盖已有订单，不自动新建产品或 SKU，不自动审批、工程分配或形成出货与财务事实。客户真实资料仍遵循授权和受控保存要求，不等于通用客户数据批量导入。',
          ]),
        ]
      : page.key === 'material-bom'
        ? [
            section('excel-drafts', '从 Excel 录入 BOM 草稿与明细', [
              '列表下拉可“从 Excel 新建”，新建和可编辑草稿的材料区可“从 Excel 导入”。沿用现有材料分析明细表，可保留汇总、色卡和作业指导等其他页；格式说明提供按原表结构制作的带图示例，图片需另行添加为附件。含公式的文件先在 Excel / WPS 中重算并保存。',
              '先预览，再核对产品、材料和单位的关联。明细导入选择追加或替换；订单数量为空时带入原表有效数量，已有数量则保留并提示差异，其他表头与附件保持当前内容。保存前可撤销本次明细及数量带入；继续修改明细或订单数量后不能再撤销。',
              '核对表沿用原表列名和数字显示格式，损耗注明来自原表列、表头或反算。单耗和损耗以完整精度计算、保存，显示位数不影响实际数值；完整原值和格式随草稿保留，明细旁可核对原值及计算总量。修改计算输入后原总量失效，来源原值仍可查。',
              '只有保存草稿才写入。导入不创建主数据或 SKU，不修改已启用版本，不自动启用或写采购、生产和库存事实。',
            ]),
          ]
        : []
  return [
    section('task', '用途与准备', [
      page.task,
      ...operations
        .filter((entry) => entry.key === 'preparation')
        .flatMap((entry) => entry.paragraphs),
    ]),
    section('steps', '办理顺序', [], { steps: page.flowSteps }),
    ...operations.filter((entry) => ['fields', 'actions'].includes(entry.key)),
    ...sourceSections,
    ...operations.filter((entry) => entry.key === 'problems'),
    section('completion', '完成标准与交接', [page.completion, page.handoff]),
    ...page.items.map((item) =>
      section(item.key, item.title, [item.explanation], {
        rows: [
          ['数据来源', item.source],
          ['变化时注意', item.updateRule],
          ['举个例子', item.example],
          ['会影响什么', item.effect],
        ].filter(([, value]) => value),
      })
    ),
    ...(page.upstreamLabels?.length || page.downstreamLabels?.length
      ? [
          section(
            'relations',
            '相关资料与后续业务',
            [],
            {
              rows: [
                ...(page.upstreamLabels?.length
                  ? [['相关来源', page.upstreamLabels.join('、')]]
                  : []),
                ...(page.downstreamLabels?.length
                  ? [['后续业务', page.downstreamLabels.join('、')]]
                  : []),
              ],
            }
          ),
        ]
      : []),
    section('boundary', '业务边界', [page.boundary]),
  ]
}

export function renderBusinessHandbookMarkdown({
  guides = ROLE_HELP_GUIDES,
  pages = DEFAULT_HANDBOOK_PAGES,
} = {}) {
  const introductions = getBusinessHandbookIntroductions(guides, pages)
  const fulfillment = renderBusinessHandbookFulfillmentMarkdown(pages)
  const pageChapters = pages.map((page) => ({
    id: page.key,
    title: page.title,
    sectionTitle: page.sectionTitle,
    sections: getBusinessPageHandbookSections(page),
  }))
  const chapters = [...introductions, ...pageChapters]
  const lines = [
    `# ${BUSINESS_HANDBOOK_TITLE} / Business Handbook`,
    '',
    '本手册由当前岗位说明和业务页的办理规则生成。页面说明和字段词条使用同一份内容，实际办理以当前页面、账号权限与发布版本为准。',
    '',
  ]
  if (fulfillment) { lines.push(
    `<a id="${BUSINESS_HANDBOOK_FULFILLMENT_ANCHOR}"></a>`,
    '',
    `## ${BUSINESS_HANDBOOK_FULFILLMENT_TITLE}`,
    '',
    MARKDOWN_OVERVIEW_MARKER,
    '',
    fulfillment,
    '',
  ) }
  lines.push(
    `## ${GENERAL_CHAPTERS_TITLE}`,
    '',
    ...(fulfillment ? [] : [MARKDOWN_OVERVIEW_MARKER, '']),
    '| 要办的事 | 读到什么 |',
    '| --- | --- |',
    ...introductions.map(({ id, title, summary }) => `| [${title}](#${id.replaceAll(':', '-')}) | ${summary} |`),
    '',
    '<!-- Generated by scripts/docs/project-manuals.mjs from the shared business help sources. -->',
    '',
  )
  const groups = new Map()
  for (const c of pageChapters) {
    if (!groups.has(c.sectionTitle)) groups.set(c.sectionTitle, [])
    groups.get(c.sectionTitle).push(c)
  }
  if (groups.size) lines.push('## 阅读目录 / Contents', '')
  for (const [title, entries] of groups) {
    lines.push(
      `### ${title}`,
      '',
      ...entries.map((c) => `- [${c.title}](#${c.id.replaceAll(':', '-')})`),
      ''
    )
  }
  for (const c of chapters) {
    lines.push(
      `<a id="${c.id.replaceAll(':', '-')}"></a>`,
      '',
      `## ${c.title}`,
      ''
    )
    for (const s of c.sections) {
      lines.push(
        `### ${s.title}`,
        '',
        ...(s.paragraphs || []).flatMap((p) => [p, ''])
      )
      if (s.steps?.length) {
        lines.push(...s.steps.map((text, index) => `${index + 1}. ${text}`), '')
      }
      if (s.rows?.length) {
        const cell = (value) =>
          String(value).replaceAll('|', '\\|').replaceAll('\n', ' ')
        lines.push(
          '| 事项 | 说明 |',
          '| --- | --- |',
          ...s.rows.map(
            ([label, value]) => `| ${cell(label)} | ${cell(value)} |`
          ),
          ''
        )
      }
    }
  }
  return `${lines.join('\n').trimEnd()}\n`
}
