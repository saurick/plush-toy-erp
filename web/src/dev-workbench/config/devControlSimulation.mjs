// 仅用于控制台内存演示。状态名称表示可观察的画面，不作为单据或审批状态码。
export const simulationTopics = {
  'business-form': {
    title: '业务表单',
    states: ['编辑中', '校验错误', '保存中', '保存失败', '待确认', '已保存', '只读'],
    flow: ['编辑中', '校验错误', '编辑中', '保存中', '保存失败', '保存中', '已保存'],
    checks: ['清空数量再保存，补齐后重试。', '保存失败时核对输入是否保留，待确认时先查询结果。'],
  },
  'source-picker': {
    title: '来源选择',
    states: ['正常', '加载中', '无匹配', '读取失败', '已停用', '已选中'],
    flow: ['加载中', '读取失败', '加载中', '正常', '已选中'],
    checks: ['选择不同页的材料，确认后查看草稿明细。', '核对停用项、重复项和只读草稿不能带入。'],
  },
  table: {
    title: '数据表格',
    states: ['正常', '加载中', '暂无数据', '无匹配', '刷新失败', '无权限'],
    flow: ['加载中', '正常', '刷新失败', '正常'],
    checks: ['勾选记录，按编码排序，再模拟刷新失败并重试。', '对比暂无数据、无匹配和无权限。'],
  },
  'task-steps': {
    title: '审批任务',
    states: ['待审批', '提交中', '提交失败', '待确认', '已通过', '已退回', '只读'],
    flow: ['待审批', '提交中', '待确认', '已通过'],
    checks: ['退回时先留空原因，再填写并确认。', '提交失败可以重试，结果待确认时只查询回执。'],
  },
}

export const materials = [
  {
    code: 'DEMO-003',
    name: '浅灰短毛绒',
    spec: '8 mm · 浅灰',
    unit: '米',
    qty: 120,
    color: '#a0a9b0',
  },
  {
    code: 'DEMO-001',
    name: '白色填充棉',
    spec: '7D · 纯白',
    unit: '千克',
    qty: 36,
    color: '#e7e5df',
  },
  {
    code: 'DEMO-002',
    name: '深蓝织带',
    spec: '15 mm · 藏青',
    unit: '米',
    qty: 50,
    color: '#435c82',
  },
  {
    code: 'DEMO-004',
    name: '米白绒布',
    spec: '3 mm · 米白',
    unit: '米',
    qty: 60,
    color: '#e2c9a7',
  },
  {
    code: 'DEMO-005',
    name: '浅粉缎带',
    spec: '12 mm · 浅粉',
    unit: '米',
    qty: 35,
    color: '#df9cab',
  },
  {
    code: 'DEMO-006',
    name: '深蓝织带',
    spec: '10 mm · 藏青',
    unit: '米',
    qty: 20,
    color: '#364a6a',
    inactive: true,
  },
]
export const requestItems = materials.slice(0, 2)
export const pickerSize = 3
const draftName = '坐姿小熊 · 首批用料'
const orderDate = '2026-12-24'
const missingQuery = '黑色灯芯绒'

export function filterMaterials(query) {
  const word = query.trim().toLowerCase()
  return materials.filter(({ name, spec, code }) => [name, spec, code].some((v) => v.toLowerCase().includes(word)))
}

function pickerFor(items) {
  const index = materials.findIndex((row) => !row.inactive && !items.includes(row.code))
  return index < 0
    ? { state: '正常', chosen: [], query: '', page: 1, exhausted: true }
    : {
        state: '已选中',
        chosen: [materials[index].code],
        query: '',
        page: Math.floor(index / pickerSize) + 1,
      }
}

export function initialSamples() {
  const items = requestItems.map((row) => row.code)
  return {
    'business-form': {
      state: '保存失败',
      name: draftName,
      date: orderDate,
      items,
      qty: Object.fromEntries(materials.map((row) => [row.code, row.qty])),
      note: '面料颜色按确认色卡核对。',
    },
    'source-picker': pickerFor(items),
    table: { state: '正常', query: '', selected: [items[0]], sort: null },
    'task-steps': {
      state: '待审批',
      step: 'context',
      note: '',
      decision: '通过',
    },
  }
}

export const invalidQuantity = (value) => !Number.isFinite(value) || value <= 0
export const cannotEdit = (draft) => ['保存中', '待确认', '只读'].includes(draft.state)

export function validDraft(draft) {
  return Boolean(
    draft.name.trim() &&
    draft.date &&
    draft.items.length &&
    draft.items.every((code) => !invalidQuantity(draft.qty[code]))
  )
}

export function addSelection(samples) {
  const draft = samples['business-form']
  const picker = samples['source-picker']
  if (cannotEdit(draft) || ['加载中', '读取失败'].includes(picker.state)) {
    return samples
  }
  const added = materials.filter(
    (row) => !row.inactive && picker.chosen.includes(row.code) && !draft.items.includes(row.code)
  )
  if (!added.length) return samples
  return {
    ...samples,
    'business-form': {
      ...draft,
      state: '编辑中',
      added: added.length,
      items: [...draft.items, ...added.map((row) => row.code)],
      qty: {
        ...draft.qty,
        ...Object.fromEntries(added.map((row) => [row.code, row.qty])),
      },
    },
    'source-picker': { state: '正常', query: '', page: 1, chosen: [] },
  }
}

// 手动点选瞬时状态时保持该画面。只有实际操作和播放才调度后续步骤。
function preset(samples, key, state) {
  const current = samples[key]
  const next = { ...current, state, pending: null }
  switch (key) {
    case 'business-form': {
      next.added = 0
      next.items = current.items.length ? current.items : initialSamples()[key].items
      next.qty = { ...current.qty }
      const first = next.items[0]
      if (state === '校验错误') {
        if (!invalidQuantity(current.qty[first])) {
          next.savedQuantity = { code: first, value: current.qty[first] }
        } else if (current.savedQuantity?.code !== first) next.savedQuantity = null
        next.qty[first] = null
      } else {
        if (!next.name.trim()) next.name = draftName
        if (!next.date) next.date = orderDate
        for (const item of materials) {
          if (invalidQuantity(next.qty[item.code])) {
            const saved = current.savedQuantity
            next.qty[item.code] = saved?.code === item.code && !invalidQuantity(saved.value) ? saved.value : item.qty
          }
        }
        next.savedQuantity = null
      }
      return next
    }
    case 'source-picker':
      next.exhausted = false
      if (state === '读取失败' || state === '加载中') return next
      if (state === '已选中') return pickerFor(samples['business-form'].items)
      return {
        ...next,
        page: 1,
        chosen: [],
        query: state === '无匹配' ? missingQuery : state === '已停用' ? materials.find((row) => row.inactive).code : '',
      }
    case 'table':
      if (state === '刷新失败') return next
      return {
        ...next,
        query: state === '无匹配' ? missingQuery : '',
        selected: state === '无权限' ? [] : current.selected,
      }
    case 'task-steps':
      return {
        ...next,
        review: false,
        warn: false,
        step: 'context',
        decision: state === '已退回' ? '退回' : '通过',
        note:
          state === '已退回'
            ? current.note.trim() || '请补充面料色卡。'
            : current.state === '已退回'
              ? ''
              : current.note,
      }
    default:
      throw new Error('Unknown sample')
  }
}

export function reduceSamples(samples, { key, type, state, changes, request }) {
  const current = samples[key]
  switch (type) {
    case 'add':
      return addSelection(samples)
    case 'open':
      return {
        ...samples,
        'source-picker': pickerFor(samples['business-form'].items),
      }
    case 'scene':
      return { ...samples, [key]: preset(samples, key, state) }
    case 'complete':
    case 'change': {
      if (type === 'complete' && (!request || current.pending !== request)) return samples
      const update = type === 'complete' ? request : changes
      const next = { ...current, pending: null, ...update }
      if (key === 'business-form' && next.state === '已保存' && !validDraft(next)) next.state = '校验错误'
      if (key === 'source-picker') next.exhausted = false
      const updated = { ...samples, [key]: next }
      if (key === 'business-form' && update.items && samples['source-picker'].exhausted) {
        updated['source-picker'] = pickerFor(update.items)
      }
      return updated
    }
    default:
      throw new Error('Unknown simulation action')
  }
}

// 单组件直接复用各自样例的状态和动作。跨组件共享草稿的四项仍由 simulationTopics 管理。
const inputCheck = '输入内容后切到禁用和错误，恢复正常时核对原值。'
const dialogCheck = '切换打开和关闭，核对关闭后焦点回到触发位置。'
const navigationCheck = '切换可用和受限状态，核对不可用入口与当前选择。'
export const businessCardStates = {
  普通卡片: '上下 8px，左右 10px。点订单行展开核对。',
  紧凑卡片: '上下收紧到 6px，左右仍为 10px。',
  展开有附件: '字段与按钮之间留 8px，按钮距底边 8px。可点开示例附件。',
  展开无操作: '隐藏末尾操作后，最后一组字段与底边之间仍只留一份内边距。',
  图片铺满: '图片延伸到左右边框，标题和图注仍与正文对齐。',
  分隔线铺满: '横线连接两侧边框，上下两组文字保持相同的左边距。',
  表格铺满: '表格占满卡片内宽，左右滑动只移动表格。',
}
export const localSimulationChecks = {
  'split-divider': '切换可拖动和固定分栏，检查分隔条是否可用，核对正在阅读的文档。',
  'workbench-layout': '切换生产步骤，核对操作区和正文中的输入、结果是否跟随当前步骤。',
  help: '比较暂无记录和筛选无结果时的说明，清空筛选后核对来源提示。',
  'chain-view-picker': '切换全流程与单条链路，再从范围面板改选，核对两处显示一致。',
  directory: '切换阅读章节，核对目录高亮与正文位置。收起分组后再定位其中的章节。',
  'diagram-viewer': '切换选中节点，观察图上高亮。再次点选同一节点取消选择，核对取景不变。',
  'business-card': '对比同一订单的普通与紧凑布局，再切换有无附件操作。核对图片、分隔线和表格铺满时，文字仍与标题对齐。',
  'business-toolbar': '切换分类和数据选项增多的场景，核对工具栏换行与操作位置。',
  'product-attachment-thumbnail': '对比正常、没有图片、正在读取和无权限时的预览入口。',
  tabs: navigationCheck,
  'tab-list': navigationCheck,
  segmented: navigationCheck,
  'filter-chip-group': navigationCheck,
  navigation: navigationCheck,
  'inherited-date': '比较整单日期、单行改期和清空整单日期后的行值。',
  'filter-popover': '切换筛选条件，展开浮层后清空，再核对已选数量。',
  filters: '比较默认范围、已筛选和无结果，清除条件后核对原清单。',
  'mobile-picker': '打开岗位选择，切换岗位后核对菜单摘要。',
  'mobile-menu-item': '切换正常和保存失败，核对显示设置右侧的摘要与重试提醒。点按各行，核对菜单名称。',
  'mobile-subpage': '从菜单进入二级页面，返回后核对焦点。',
  'product-image-preview': '打开预览，切换产品图片后关闭，核对焦点。',
  'attachment-upload': '选择示例文件，播放上传过程，核对失败重试和待确认。',
  actions: '对比正常、禁用和保存中，核对不可重复操作。',
  input: inputCheck,
  'text-area': inputCheck,
  select: inputCheck,
  date: inputCheck,
  'date-time': inputCheck,
  'date-range': '切换未设置、单日和跨日范围，核对查询日期。',
  'search-input': '切换有结果和无匹配，清空后查看全部材料。',
  'filter-select': '切换不限和已选，核对实际筛选条数。',
  'filter-chip': '比较未选、已选和禁用时的点击结果。',
  'business-image-placeholder': '核对无图、读取中、失败和无权限时的提示。',
  pagination: '翻页后切到加载失败，重试后核对页码。',
  counts: '对比零项、读取中和读取失败，重试后核对提醒数量。',
  'app-empty': '核对不同位置的空提示和可用恢复操作。',
  empty: '切换设备，比较首次加载和刷新失败后保留的内容。',
  'mobile-list-continuation': '核对读取下一批时保留的记录，失败后重试。',
  'business-form-modal': '选择保存结果，打开弹窗并保存，核对重试和回执查询。',
  'app-modal': dialogCheck,
  'business-modal': dialogCheck,
  drawer: '打开详情，核对附件预览和收起后的焦点。',
  'alert-dialog': '分别确认正常提示和首次失败的提示，失败后重试。',
  'danger-confirm': '打开确认框，分别保留和作废样例草稿。',
  feedback: '比较成功结果和操作处的错误提示，失败后重新生成。',
}

export const hasSimulation = (key) => Object.hasOwn(simulationTopics, key) || Object.hasOwn(localSimulationChecks, key)
export const canPlaySimulation = (key) => Object.hasOwn(simulationTopics, key) || key === 'attachment-upload'
