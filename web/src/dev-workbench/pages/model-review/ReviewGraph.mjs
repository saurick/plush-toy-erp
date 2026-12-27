import { sequenceGraph } from '../modeling/ModelChart.jsx'

// 每一行只连接同一条规则、节点和场景，不以阅读顺序暗示跨行依赖。
export function ruleGraph(items) {
  const nodes = items.flatMap(({ key, node, label, basis, status }) => [
    { key: `${key}-source`, label: node, sub: '标准节点', tone: 'blue', item: key },
    { key: `${key}-rule`, label, sub: '适用规则', tone: 'purple', item: key },
    { key: `${key}-case`, label: basis, sub: status, tone: 'green', item: key },
  ])
  const edges = items.flatMap(({ key }, i) =>
    [0, 1].map((j) => {
      const from = nodes[i * 3 + j]
      const to = nodes[i * 3 + j + 1]
      return {
        key: key + j,
        from: from.key,
        to: to.key,
        kind: 'main',
        label: `${from.label} → ${to.label}`,
        item: to.key,
      }
    })
  )
  const LR = {
    width: 1050,
    height: items.length * 80 + 4,
    boxes: nodes.map((_, i) => [12 + (i % 3) * 363, 10 + Math.floor(i / 3) * 80, 300, 64]),
    paths: edges.map((_, i) => `M${312 + (i % 2) * 363} ${42 + Math.floor(i / 2) * 80}h63`),
  }
  const TB = {
    width: 386,
    height: nodes.length * 90,
    boxes: nodes.map((_, i) => [12, 10 + i * 90, 362, 64]),
    paths: edges.map((_, i) => `M193 ${74 + (Math.floor(i / 2) * 3 + (i % 2)) * 90}v26`),
  }
  return {
    id: 'rule-coverage',
    title: '标准节点 → 领域规则 → 具名用例',
    notation: 'lineage',
    labels: { main: '规则与用例映射' },
    nodes,
    edges,
    layouts: { LR, TB },
  }
}

export function impactGraph(item, count) {
  const nodes = [
    { key: 'config', label: item.label, sub: item.source, tone: item.category === 'fixed' ? 'red' : 'blue' },
    { key: 'nodes', label: `${item.nodes.length} 个关联节点`, sub: '按登记编号定位', tone: 'purple' },
    { key: 'tests', label: `${count} 个联动检查`, sub: '查看验证依据', tone: 'orange' },
    { key: 'guard', label: '领域约束', sub: '受控入口与正式回执', tone: 'green' },
  ]
  const edges = [
    ['config', 'nodes'],
    ['config', 'tests'],
    ['nodes', 'guard'],
    ['tests', 'guard'],
  ].map(([from, to], i) => ({
    from,
    to,
    key: `${from}-${to}`,
    kind: 'main',
    label: ['影响动作', '验证范围', '办理条件', '依据核对'][i],
  }))
  const LR = {
    width: 734,
    height: 222,
    boxes: [
      [8, 75, 214, 70],
      [266, 10, 202, 70],
      [266, 142, 202, 70],
      [512, 75, 214, 70],
    ],
    paths: ['M222 96H244V45H266', 'M222 124H244V177H266', 'M468 45H490V96H512', 'M468 177H490V124H512'],
  }
  const TB = {
    width: 448,
    height: 318,
    boxes: [
      [117, 6, 214, 70],
      [8, 124, 202, 70],
      [238, 124, 202, 70],
      [117, 242, 214, 70],
    ],
    paths: ['M176 76V100H109V124', 'M272 76V100H339V124', 'M109 194V218H176V242', 'M339 194V218H272V242'],
  }
  return { id: item.key, title: '边界与影响范围', notation: 'dependency', labels: { main: '影响与约束' }, nodes, edges, layouts: { LR, TB } }
}

export function sourceGraph(inventory) {
  const graph = sequenceGraph('model-sources', '领域规则、标准节点与验证依据', [
    { key: 'go', label: '领域实现', sub: 'Go · 用例与数据层', tone: 'blue' },
    { key: 'catalog', label: '业务链目录', sub: `${inventory.chains} 条业务链`, tone: 'purple' },
    { key: 'library', label: '建模目录', sub: `${inventory.total} 个登记项`, tone: 'green' },
    { key: 'config', label: '建模与客户配置', sub: '按节点编号关联', tone: 'orange' },
    { key: 'coverage', label: '用例与门禁', sub: '声明与实测分开', tone: 'blue' },
  ])
  return { ...graph, notation: 'lineage', labels: { main: '登记引用' } }
}
