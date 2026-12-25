import { ArrowRightOutlined, FileOutlined, LockOutlined, WifiOutlined } from '@ant-design/icons'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import Directory, { DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import { DEV_TESTING_ROUTE } from '../config/devRoutes.mjs'
import { WorkbenchSection, WorkbenchToolbar } from './WorkbenchPattern.jsx'

// 演示只改变读到哪一步。场景范围、判定与证据要求仍取正式策略。
const deviceScenes = {
  登录与会话恢复: [
    ['进入任务入口', '记录当前账号和岗位范围', '登录'],
    ['会话失效', '确认过期会话无法继续办理', '重新登录'],
    ['恢复会话', '重新进入原岗位的任务列表', '核对授权'],
    ['核对权限', '对照登录前后的账号、岗位和可见任务'],
  ],
  查找与办理: [
    ['筛选岗位', '选定一条待办并记住筛选条件', '查看任务'],
    ['核对任务', '确认对象和当前岗位允许的动作', '模拟办理'],
    ['返回列表', '检查选中项、筛选和办理状态', '查看结果'],
    ['核对结果', '涉及业务事实时，从正式接口独立读回'],
  ],
  系统输入与布局: [
    ['进入表单', '选中备注，准备粘贴中文长文本', '输入中文'],
    ['展开键盘', '检查光标、输入内容与主要操作是否可达', '收起键盘'],
    ['收起键盘', '核对输入值、焦点和页面位置', '核对布局'],
    ['核对布局', '检查输入保留且页面没有横向溢出'],
  ],
  相机与文件选择: [
    ['检查入口', '只选已有的附件操作', '取消选择'],
    ['取消选择', '取消后不应残留文件或待上传记录', '演示上传失败'],
    ['上传失败', '检查错误提示及重新选择入口', '重新选择'],
    ['核对附件', '成功后按对象读回附件，拍照支持需另验'],
  ],
  中断与显式重试: [
    ['提交前', '记录原任务、业务事实和审计基线', '模拟提交'],
    ['响应中断', '结果未知，保留首次请求信息', '恢复会话'],
    ['恢复与重试', '先查首次结果。仍需重试时沿用原意图', '模拟显式重试'],
    ['核对最终结果', '逐项核对任务、业务事实与审计，排除重复写入'],
  ],
}

const sequences = {
  并发竞争: {
    headers: ['请求 A', '隔离 PostgreSQL', '请求 B'],
    steps: [
      ['读取基线', '受控同步点', '读取同一基线', '用两个独立连接，在同一数量上限下发起请求。'],
      ['尝试写入', '锁与约束裁决', '尝试写入', '核对冲突处理，不预设哪个请求成功。'],
      ['核对返回值', '独立读取余额', '核对返回值', '汇总成功数量并与库存和流水对账，不能只看响应码。'],
      ['重放原意图', '核对写入次数', '核对冲突结果', '核对同一意图不会再次扣减，冲突一方没有产生额外事实。'],
    ],
  },
  失败回滚: {
    headers: ['业务请求', '隔离 PostgreSQL', '业务事实与审计'],
    steps: [
      ['准备写入', '开启事务', '记录原值', '先记录来源、版本与原账面数量。'],
      ['提交关联明细', '注入受控失败', '等待事务结束', '在隔离环境模拟明细写入失败，观察整体结果。'],
      ['返回失败', '回滚事务', '独立核对原值', '核对单据、余额与流水，确认没有部分提交。'],
      ['按原路径恢复', '重试并核对提交', '读回最终事实', '检查完整提交和审计结果。任务完成不能代替事实过账。'],
    ],
  },
}

function Picker({ table, row, onSelect }) {
  const label = table.headers[0]
  return (
    <Directory aria-label={label} title={<strong>{label} · {table.rows.length}</strong>}>
      <div className="erp-directory-list">
        {table.rows.map(([name]) => (
          <DirectoryItem key={name} aria-pressed={name === row[0]} onClick={() => onSelect(name)}>{name}</DirectoryItem>
        ))}
      </div>
    </Directory>
  )
}

function StepControls({ index, steps, onSelect }) {
  const last = index === steps.length - 1
  return (
    <div className="erp-dev-test-step-controls">
      <ToolbarButton disabled={!index} onClick={() => onSelect(index - 1)}>上一步</ToolbarButton>
      <span aria-live="polite">{index + 1} / {steps.length}</span>
      <ToolbarButton onClick={() => onSelect(last ? 0 : index + 1)}>{last ? '重新演示' : '下一步'}</ToolbarButton>
    </div>
  )
}

function PhoneContent({ scenario, index }) {
  switch (scenario) {
    case '系统输入与布局':
      return <><span>备注</span><div className="erp-dev-test-input">{index ? '采购入库，核对数量与附件' : '请输入备注'}</div><span>数量 · 10 件（示例）</span></>
    case '登录与会话恢复':
      return <><LockOutlined /><strong>示例账号 · 仓库员</strong><span>{['待登录', '登录已失效', '请核对岗位', '检查任务列表'][index]}</span></>
    case '相机与文件选择':
      return <><FileOutlined /><span>{['选择文件', '未选择文件', '上传失败，请重新选择', '核对收货单附件'][index]}</span></>
    case '查找与办理':
      return <><span>仓库员 · 待办筛选</span><strong>到货清点</strong><span>{['待办理', '核对数量和关联单据', '已返回任务列表', '核对办理记录'][index]}</span></>
    default:
      return <><WifiOutlined /><strong>采购到货 · 模拟任务</strong><span>{['待提交', '提交结果未知', '查询首次提交结果', '核对是否重复'][index]}</span></>
  }
}

function InputKeyboard() {
  return (
    <div className="erp-dev-test-keyboard" aria-label="中文键盘示意">
      <span>采购 入库 采购入库</span>
      {['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'].map((line) => (
        <div key={line} aria-hidden="true">{[...line].map((letter) => <span key={letter}>{letter}</span>)}</div>
      ))}
      <div aria-hidden="true"><span>中/英</span><span>空格</span><span>完成</span></div>
    </div>
  )
}

export function DeviceWalkthrough({ table, guide: { choice, update } }) {
  const row = table.rows.find(([name]) => name === (choice.device || '中断与显式重试')) || table.rows[0]
  const [name, scope, expected] = row
  const steps = deviceScenes[name]
  const index = choice.deviceStep || 0
  const select = (deviceStep) => update({ deviceStep })
  return (
    <div className="erp-dev-test-device">
      <Picker table={table} row={row} onSelect={(device) => update({ device, deviceStep: 0 })} />
      {steps ? (
        <div className="erp-dev-test-mobile">
          <div className="erp-dev-test-phone" role="group" aria-label="手机操作示意">
            <small>模拟设备 · 未执行</small>
            <strong>{steps[index][0]}</strong>
            <div className="erp-dev-test-screen" aria-live="polite"><PhoneContent scenario={name} index={index} /></div>
            <ToolbarButton type="primary" onClick={() => select((index + 1) % steps.length)}>{steps[index][2] || '从头演示'}</ToolbarButton>
            {name === '系统输入与布局' && index === 1 ? <InputKeyboard /> : null}
          </div>
          <StepControls index={index} steps={steps} onSelect={select} />
        </div>
      ) : null}
      <WorkbenchSection headingLevel={3} title={name} description={scope}>
        {steps?.map(([title, detail], i) => (
          <button className="erp-dev-test-scene" type="button" key={title} onClick={() => select(i)} aria-pressed={i === index}>
            <span>{i + 1}</span><strong>{title}</strong><span>{detail}</span>
          </button>
        ))}
        <strong>判定与读回</strong>
        <span>{expected}</span>
        <span>记录机型、系统、操作、断言和现场结果后再判断。</span>
        <WorkbenchToolbar>
          <ToolbarButton onClick={() => update({ tool: '真机操作' }, 'tools')}>查看真机工具与证据</ToolbarButton>
        </WorkbenchToolbar>
      </WorkbenchSection>
    </div>
  )
}

export function GrowthWalkthrough({ table, guide: { choice, update }, onRead }) {
  const row = table.rows.find(([name]) => name === (choice.growth || '并发正确性')) || table.rows[0]
  const sequence = choice.sequence || '并发竞争'
  const { headers, steps } = sequences[sequence]
  const index = choice.growthStep || 0
  const select = (growthStep) => update({ growthStep })
  const choose = (growth) => update({ growth, sequence: growth === '事务一致性' ? '失败回滚' : '并发竞争', growthStep: 0 })
  return (
    <div className="erp-dev-test-growth">
      <Picker table={table} row={row} onSelect={choose} />
      <div className="erp-dev-test-growth__body">
        <div className="erp-dev-test-relation">
          <div><strong>何时检查</strong>{row[1]}</div>
          <ArrowRightOutlined aria-hidden="true" />
          <div><strong>验证入口</strong>{row[2]}</div>
          <ArrowRightOutlined aria-hidden="true" />
          <div><strong>结论边界</strong>{row[3]}</div>
        </div>
        <WorkbenchSection
          title="验证时序示意"
          headingLevel={3}
          description="仅演示核对顺序，未执行"
          tools={<Segmented aria-label="时序示例" value={sequence} options={Object.keys(sequences)} onChange={(value) => update({ sequence: value, growthStep: 0 })} />}
        >
          <div className="erp-dev-test-sequence">
            <div>{headers.map((header) => <strong key={header}>{header}</strong>)}</div>
            {steps.map(([left, middle, right], i) => (
              <button type="button" key={middle} aria-pressed={index === i} onClick={() => select(i)}>
                <span>{left}</span><strong>{middle}</strong><span>{right}</span>
              </button>
            ))}
          </div>
          <div className="erp-dev-test-hint" aria-live="polite">{steps[index][3]}</div>
          <StepControls index={index} steps={steps} onSelect={select} />
        </WorkbenchSection>
        <WorkbenchToolbar>
          <span>容量需结合实际负载、吞吐、时延、资源采样与清理记录判断。</span>
          {onRead ? (
            <ToolbarButton aria-haspopup="dialog" onClick={(event) => onRead(`${DEV_TESTING_ROUTE}?view=pressure`, '压力测试报告', event.currentTarget)}>查看压力测试报告</ToolbarButton>
          ) : null}
          <ToolbarButton onClick={() => update({ tool: '压力与恢复' }, 'tools')}>查看压力与恢复证据</ToolbarButton>
        </WorkbenchToolbar>
      </div>
    </div>
  )
}
