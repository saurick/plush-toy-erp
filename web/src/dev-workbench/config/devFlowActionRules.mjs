import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import { WORKFLOW_TASK_COLLABORATION_ACTIONS } from '../../erp/utils/workflowTaskActionFlow.mjs'

// Read-only explanations of domain actions. These rows never decide whether a live action is allowed.
const DATA = 'server/internal/data/'
const BIZ = 'server/internal/biz/'
const SERVICE = 'server/internal/service/'
const assignmentSources = [
  `${BIZ}workflow_assignment.go`,
  `${DATA}workflow_repo.go`,
  `${SERVICE}jsonrpc_workflow_assignment.go`,
]
const sourceActionAuthority =
  '由具有对应单据动作权限的人员办理；后端复核当前版本、原因、幂等回执和关联对象。'

// 短标签只供读图，完整条件、受阻、结果和恢复仍由同条规则提供。
const pathLabels = (condition, effect, blocked, recovery) => Object.freeze({ condition, effect, blocked, recovery })

export const DEV_FLOW_ACTION_RULES = {
  'fact.quality_inspection': [
    {
      key: 'correct',
      pathLabels: pathLabels('原判定有效，后续依赖已解除', '保留原判定，另开待检单', '在制检验、已入库或已出货等', '解除依赖，从原检验发起纠正'),
      label: '纠正原判定并重新检验',
      states: ['PASSED', 'REJECTED'],
      permission: [PermissionCode.QUALITY_EXCEPTION_HANDLE],
      authority: '办理人须有质检异常处置及来源读取权限；生产在制批次检验不适用此入口。',
      condition: '原检验已有正式判定且未被替代，填写原因和新检验单号；采购行尚未实际入库，相关拒收处置和委外应付已解除，关联出货仍为草稿。',
      blocked: '原检验待检、已被替代或属于在制批次；采购行已入库，存在有效拒收处置、委外应付，或关联出货已发生。',
      effect: '原判定继续保留并记录被替代；另建引用原检验的待检记录，关联库存批次冻结。新记录重新检查并判定，不把原记录改回待检，也不自动入库。',
      recovery: '先按来源处理依赖，再从原检验发起纠正；相同纠正意图重试读回同一新记录。通过关联查看中的“纠正后新待检记录”核对新旧检验关系。',
      sourceRefs: [
        `${BIZ}quality_inspection_correction.go`,
        `${DATA}quality_inspection_correction_repo.go`,
        `${SERVICE}jsonrpc_quality.go`,
      ],
    },
  ],
  'workflow.task': [
    {
      key: 'complete',
      pathLabels: pathLabels('按任务补齐结果或审批意见', '记录办理人，推进流程', '任务受阻、缺意见或版本过期', '保留输入，核对回执后重试'),
      label: '完成任务或审批通过',
      states: ['ready'],
      permission: [PermissionCode.WORKFLOW_TASK_COMPLETE, PermissionCode.WORKFLOW_TASK_APPROVE],
      authority: '按本次任务的办理能力、责任岗位和指定办理人校验；来源业务任务使用所属业务动作。',
      condition: '普通完成和普通审批通过的说明选填；协调跟进的处理结果、收付款／库存调整／生产异常的审批意见必填。',
      blocked: '无本次办理权限、任务已结束或受阻、版本过期、缺少必要处理结果或审批意见。',
      effect: '记录真实处理结果及操作者，按既有流程推进；任务完成本身不等于库存、出货或财务事实生效。',
      recovery: '失败保留本次输入；结果未确认时按同一操作重试，刷新后核对真实回执。选填说明留空时不生成替代原因。',
      sourceRefs: [`${BIZ}workflow.go`, `${BIZ}process_runtime_workflow.go`, `${SERVICE}jsonrpc_workflow_task_action.go`],
    },
    {
      key: 'block',
      pathLabels: pathLabels('待办未结束，已选原因', '暂停办理，保留原因', '缺原因、无权限或任务已结束', '获准后解除阻塞'),
      label: WORKFLOW_TASK_COLLABORATION_ACTIONS.block.label,
      states: ['ready'],
      permission: [PermissionCode.WORKFLOW_TASK_UPDATE],
      authority: '当前任务责任人须有受阻操作权限。',
      condition: WORKFLOW_TASK_COLLABORATION_ACTIONS.block.condition,
      blocked: '尚未选择受阻原因、任务已受阻或结束、无权限或版本过期。',
      effect: '任务转为已阻塞，保留受阻原因及操作者；不替代业务退回。',
      recovery: '具备恢复权限后正式解除任务阻塞；原受阻记录继续保留。',
      sourceRefs: [`${BIZ}workflow.go`, `${DATA}workflow_repo.go`, `${SERVICE}jsonrpc_workflow_task.go`],
    },
    {
      key: 'resume',
      pathLabels: pathLabels('任务受阻且允许恢复', '回到待处理，保留历史', '已结束、未阻塞或版本冲突', '核对原回执与本次说明'),
      label: WORKFLOW_TASK_COLLABORATION_ACTIONS.resume.label,
      states: ['blocked'],
      permission: [PermissionCode.WORKFLOW_TASK_UPDATE],
      authority: '须有当前任务的恢复权限，校验责任范围、版本和幂等回执。',
      condition: WORKFLOW_TASK_COLLABORATION_ACTIONS.resume.condition,
      blocked: '任务并非已阻塞、任务已结束、无恢复权限或版本过期。',
      effect: '任务恢复待处理并清除当前阻塞原因，历史记录保留；不自动完成来源业务或确认问题已解决。',
      recovery: '同一次操作重试读取原回执；说明留空时只显示实际恢复动作，不沿用原阻塞原因。',
      sourceRefs: [`${BIZ}workflow_idempotency.go`, `${DATA}workflow_repo.go`, `${SERVICE}jsonrpc_workflow_task.go`],
    },
    {
      key: 'reject',
      pathLabels: pathLabels('填明退回原因和补充要求', '转入退回分支，保留业务记录', '原因为空或任务不可办', '接手岗位按原因补充'),
      label: '退回／驳回任务',
      states: ['ready'],
      permission: [PermissionCode.WORKFLOW_TASK_REJECT],
      authority: '须有当前任务退回权限；来源业务的审批退回由所属业务动作办理。',
      condition: '退回原因必填，说明退回依据和需要补充的内容。',
      blocked: '未填写原因、无权限、任务已受阻或结束、版本过期。',
      effect: '记录退回结果和原因，按既有退回分支流转；不撤销已发生的业务事实。',
      recovery: '接手岗位按退回原因补充；已结束任务不通过解除阻塞重开。',
      sourceRefs: [`${BIZ}workflow.go`, `${DATA}workflow_repo.go`, `${SERVICE}jsonrpc_workflow_task.go`],
    },
    {
      key: 'urge',
      pathLabels: pathLabels('有跟进权，提醒责任人', '记录催办，状态不变', '岗位不符或任务已结束', '重试时核对原回执'),
      label: WORKFLOW_TASK_COLLABORATION_ACTIONS.urge.label,
      states: ['ready', 'blocked'],
      permission: [PermissionCode.WORKFLOW_TASK_UPDATE],
      authority: '须有当前任务跟进权限；不能代替责任人办理。',
      condition: WORKFLOW_TASK_COLLABORATION_ACTIONS.urge.condition,
      blocked: '任务已结束、无跟进权限、目标岗位不匹配或版本过期。',
      effect: '记录催办事件、办理人和时间；任务主状态不变，不产生业务事实。',
      recovery: '同一次催办重试读取原回执；本次未补充说明时不沿用上次催办说明。',
      sourceRefs: [`${BIZ}workflow_idempotency.go`, `${DATA}workflow_repo.go`, `${SERVICE}jsonrpc_workflow_task.go`],
    },
    {
      key: 'reassign',
      pathLabels: pathLabels('选接收人，填改派原因', '仅换办理人，保留责任岗位', '重复指定、人员不符或版本冲突', '刷新核对，必要时再次改派'),
      label: '指定或改派办理人',
      states: ['ready', 'blocked'],
      authority:
        '操作人须在职、可见该任务并有任务转交权限；接收人须在职、属于当前责任岗位，并具备该任务的读取、更新、办理及来源访问资格。',
      permission: [PermissionCode.WORKFLOW_TASK_ASSIGN],
      condition:
        '任务尚未结束，明确选择接收人，填写 1–255 字原因；携带当前任务版本和幂等键。',
      blocked:
        '任务已完成、退回或撤回；接收人不合格；重复指定原办理人；版本过期或同一幂等键的意图不同。',
      effect:
        '只修改办理人并递增版本，保留任务主状态和责任岗位；产生转交事件及审计记录，不产生库存或财务事实。',
      recovery:
        '版本冲突后刷新再判断；同一次请求重试沿用原幂等键。需要纠正时再次正式改派，保留前后责任记录。',
      sourceRefs: assignmentSources,
    },
    {
      key: 'return_to_pool',
      pathLabels: pathLabels('清空办理人并填写原因', '回到原责任池，状态不变', '未指定办理人或任务已结束', '由合资格人员办理或重新改派'),
      label: '退回责任池',
      states: ['ready', 'blocked'],
      authority:
        '操作人资格与改派相同；退回的是原责任岗位，不支持借此更换责任岗位。',
      permission: [PermissionCode.WORKFLOW_TASK_ASSIGN],
      condition:
        '任务尚未结束且已有办理人；明确清空办理人，填写原因并校验版本和幂等键。',
      blocked:
        '任务已结束、原本没有办理人、无转交权限或版本冲突；省略办理人参数不等于主动清空。',
      effect:
        '清空个人办理人，原责任池继续负责；主状态不变，产生退回责任池事件和审计记录。',
      recovery:
        '之后由符合资格的人员办理，或通过正式改派指定办理人；不能以清空办理人解除业务阻塞。',
      sourceRefs: assignmentSources,
    },
  ],
  'fact.shipment': [
    {
      key: 'ship',
      pathLabels: pathLabels('核对放行、质检、数量与库存', '出库扣减，消耗匹配预留', '未放行、质检未通过或超量等', '补齐条件，已出货错误走冲正'),
      label: '确认实际出货',
      states: ['DRAFT'],
      authority: '按出货流程的正式领域命令执行；财务放行与实际出货分别留证。',
      condition:
        '财务已放行；来源、累计数量、价格及净重快照有效；可用库存和本订单预留满足要求。没有有效成品质检时可继续；已有有效质检须全部合格或让步接收。',
      blocked:
        '财务未放行；有效质检待处理或拒绝；超出来源剩余量；库存不足、占用其他订单预留或快照不完整。',
      effect:
        '同一事务写入出库流水、扣减库存、消耗匹配预留并记录出货；任务完成或财务放行本身不会产生这些事实。',
      recovery:
        '先补齐对应条件，再从原办理入口继续；重复执行核对已有出库证据，不重复扣库。已出货错误走取消与库存冲正。',
      sourceRefs: [
        `${DATA}operational_fact_shipment_repo.go`,
        `${BIZ}operational_fact_shipment.go`,
      ],
    },
    {
      key: 'cancel',
      pathLabels: pathLabels('交付、质检和财务依赖已解除', '草稿取消，已出货冲回库存', '仍有待检、应收或发票等', '先处理依赖，再取消出货'),
      label: '取消草稿或冲正已出货',
      states: ['DRAFT', 'SHIPPED'],
      authority: '由出货取消入口校验权限和相关流程；不直接修改状态字段。',
      condition:
        '没有仍在运行的成品交付流程、待处理的成品质检，以及未取消的应收或发票事实。',
      blocked:
        '交付流程仍 active；存在草稿／已提交质检；存在未取消的应收或发票。',
      effect:
        '草稿只取消；已出货追加反向库存流水并标记原领域影响已补偿，保留原出货及审计记录。',
      recovery:
        '先通过正式入口处理关联流程、质检和财务依赖，再重试取消；取消后没有通用恢复到草稿动作。',
      sourceRefs: [`${DATA}operational_fact_shipment_repo.go`],
    },
  ],
  'source.sales_order': [
    {
      key: 'close',
      pathLabels: pathLabels('足量出货或短结有原因', '关闭订单与开放行', '出货、预留或生产尚未处理', '先解依赖，欠交结束走短结'),
      label: '正常关单或短结',
      states: ['active'],
      authority: sourceActionAuthority,
      condition:
        '没有出货草稿、有效库存预留和未结束生产单；正常关单要求开放订单行已足量出货，短结必须填写原因。',
      blocked: '存在未处理出货、预留或生产依赖；正常关单仍欠交；短结缺少原因。',
      effect:
        '关闭单据及开放行，记录履约数量和结清方式；不补造出货、收款或发票。',
      recovery:
        '先处理依赖；确需少交结束时按短结办理。已经关闭没有通用重开动作。',
      sourceRefs: [
        `${DATA}sales_order_repo.go`,
        `${BIZ}source_order_lifecycle.go`,
      ],
    },
    {
      key: 'cancel',
      pathLabels: pathLabels('填写原因，解除出货与生产依赖', '取消订单，撤回关联待办', '仍有出货、生产或预留', '先处理关联单据与业务记录'),
      label: '取消销售订单',
      states: ['draft', 'submitted', 'active'],
      authority: sourceActionAuthority,
      condition:
        '填写原因；关联出货和生产单均已取消，没有有效预留；正式取消入口同时协调订单接单流程。',
      blocked:
        '任何未取消的出货、生产单或有效预留；不能把已出货的订单直接改成取消。',
      effect:
        '取消源单及开放行，按正式流程撤回相关待办；不自动撤销其他领域事实。',
      recovery:
        '先处理关联单据和事实，再取消来源；需要后续业务时另走正式建单路径。',
      sourceRefs: [
        `${DATA}sales_order_repo.go`,
        `${BIZ}source_order_lifecycle.go`,
      ],
    },
  ],
  'source.purchase_order': [
    {
      key: 'close',
      pathLabels: pathLabels('足量收货或短结有原因', '关闭采购，保留收货与应付', '仍待入库或供应流程运行中', '先结待办，欠收结束走短结'),
      label: '正常关单或短结',
      states: ['approved'],
      authority: sourceActionAuthority,
      condition:
        '不存在仍待入库的有效采购收货行，物料供应流程不在运行；正常关单按有效收货量核对开放行，短结必须填写原因。',
      blocked: '收货仍待办理、供应流程未结束、正常关单未足量收货或短结缺原因。',
      effect: '关闭采购订单和开放行，保留已发生的收货、退货、调整与应付事实。',
      recovery:
        '先完成或取消待办；数量不足且确定不再收货时办理短结，不补造入库数量。',
      sourceRefs: [
        `${DATA}purchase_order_repo.go`,
        `${DATA}purchase_order_receipt_progress_repo.go`,
        `${BIZ}source_order_lifecycle.go`,
      ],
    },
    {
      key: 'cancel',
      pathLabels: pathLabels('填写原因，收货单均已取消', '取消采购订单及开放行', '仍有收货草稿或已入库记录', '先处理应付、退货、调整与收货'),
      label: '取消采购订单',
      states: ['draft', 'submitted', 'approved'],
      authority: sourceActionAuthority,
      condition:
        '填写原因，所有关联采购收货单已取消；由正式取消入口协调供应流程。',
      blocked: '存在任何未取消收货单，包括草稿与已入库记录。',
      effect: '取消源单和开放行，不绕过收货、库存及应付事实的纠正规则。',
      recovery: '按事实依赖顺序处理应付、退货／调整、收货，再取消来源。',
      sourceRefs: [
        `${DATA}purchase_order_repo.go`,
        `${BIZ}source_order_lifecycle.go`,
      ],
    },
  ],
  'source.outsourcing_order': [
    {
      key: 'close',
      pathLabels: pathLabels('逐行结清或短结有原因', '关闭委外，保留已发生业务', '批次、事实草稿或数量未结清', '先结批次与单据，欠量走短结'),
      label: '正常关单或短结',
      states: ['confirmed'],
      authority: sourceActionAuthority,
      condition:
        '关联在制批次已结束，委外事实均已过账或取消；普通回货已发起的检验和拒收处置须完成，正常关单按产品净回货和混合合同材料实发量逐行结清。工序按验收分配核对，材料工序还须足量发料。短结须填写原因。',
      blocked: '在制批次或事实草稿未结，或正常关单时检验处置未完、履约数量不足。',
      effect: '关闭委外订单与开放行，已发生发料、回货、质检及应付继续留存。',
      recovery:
        '先处理批次和事实；确定不再继续的欠量按短结办理，不伪造回货或结算。',
      sourceRefs: [
        `${DATA}outsourcing_order_repo.go`,
        `${DATA}outsourcing_order_settlement.go`,
        `${BIZ}source_order_lifecycle.go`,
      ],
    },
    {
      key: 'cancel',
      pathLabels: pathLabels('填写原因，委外依赖已解除', '取消委外订单及开放行', '发料、回货或批次仍关联', '先纠正业务记录与批次'),
      label: '取消委外订单',
      states: ['draft', 'submitted', 'confirmed'],
      authority: sourceActionAuthority,
      condition:
        '填写原因，全部关联委外事实已取消，并满足在制批次的来源依赖限制。',
      blocked: '仍有有效发料、回货或其他委外事实，以及不能解除的在制批次关联。',
      effect: '取消源单及开放行，不能代替发料／回货冲正。',
      recovery: '先纠正依赖事实与批次，再取消源单；保留原委外和供应商历史。',
      sourceRefs: [
        `${DATA}outsourcing_order_repo.go`,
        `${BIZ}source_order_lifecycle.go`,
      ],
    },
  ],
  'source.production_order': [
    {
      key: 'check-material-preparation',
      pathLabels: pathLabels('按计划汇总领料和发料', '按材料与单位显示可领量和缺口', '来源待核或仓库不可见', '核对来源、补料或调整计划'),
      label: '物料齐套',
      states: ['RELEASED'],
      authority: '有订单读取权限可看当前需求；可领库存和缺量受库存读取权限与仓库范围约束。',
      condition: '读取有效物料计划、已过账普通领料和正常委外发料。',
      blocked: '材料来源待核或没有可查看仓库时，显示对应未知原因。',
      effect: '按材料和单位汇总剩余、可领和缺口；领料仍按所选批次核对。',
      recovery: '核对来源、补充来料或调整允许变更的计划后重查。',
      sourceRefs: [`${DATA}production_order_preparation.go`],
    },
    {
      key: 'adjust-plan',
      pathLabels: pathLabels('未分派开工，计划覆盖领用量', '更新计划，保留原发布快照', '已开工或存在换料依赖', '处理依赖，保存后重查齐套'),
      label: '调整计划数量或换料',
      states: ['RELEASED'],
      authority: '按生产计划修改权限提交当前版本；换料另核对物料读取权限。',
      condition: '所选生产行尚未分派、开工或承诺委外；新计划覆盖已经领用和待过账领料。',
      blocked: '已分派或已开工的行不能调整。已有领料、委外或异常依赖的需求不能换料。',
      effect: '更新当前计划，保留原发布快照、关联采购、历史领料与调整回执。',
      recovery: '根据提示选择允许调整的明细或处理现有依赖。保存后按新计划重新检查物料是否齐套。',
      sourceRefs: [`${DATA}production_order_adjust.go`],
    },
    {
      key: 'close',
      pathLabels: pathLabels('批次已结，欠量关闭有原因', '保留已完工占量，释放余量', '异常、批次或事实草稿未结', '逐项处理后关闭'),
      label: '关闭生产单',
      states: ['RELEASED'],
      authority: sourceActionAuthority,
      condition:
        '排产已确认，无未解决异常和活动在制批次，生产事实均已过账或取消；成品未足量入库时必须填写关闭原因。',
      blocked: '异常处置、在制批次或事实草稿尚未结束；欠量关闭未说明原因。',
      effect:
        '关闭生产承诺并按有效原始完工量保留销售占量，释放未完成部分供补排；成品返工保留原占量，补完工不重复占量。',
      recovery:
        '按实际阻断处理异常、批次和事实，再关闭；不通过修改汇总数量绕过检查。',
      sourceRefs: [
        `${DATA}production_order_repo.go`,
        `${DATA}production_order_sales_planning.go`,
        `${BIZ}production_order.go`,
      ],
    },
    {
      key: 'cancel',
      pathLabels: pathLabels('生产事实均已取消', '取消生产单，保留历史', '仍有有效草稿或过账记录', '先取消草稿或冲正过账'),
      label: '取消生产单',
      states: ['DRAFT', 'RELEASED'],
      authority: sourceActionAuthority,
      condition:
        '关联生产事实均已取消。已发布生产单还要求排产已确认或退回，且没有活动在制批次和未结异常。',
      blocked: '排产未结束、在制或异常未处理，或仍有未取消的生产事实。',
      effect: '取消生产单，保留来源和历史；不直接冲正领料或成品入库。',
      recovery: '先按各事实的依赖规则取消或冲正，再取消生产单。',
      sourceRefs: [
        `${DATA}production_order_repo.go`,
        `${DATA}production_order_sales_planning.go`,
        `${BIZ}production_order.go`,
      ],
    },
  ],
  'fact.purchase_receipt': [
    {
      key: 'post',
      pathLabels: pathLabels('逐行核对质检、仓库和采购余量', '仅就绪行入库，已入库行不重复', '质检待定、超量或已有应付等', '先处理质检、拒收或后续依赖'),
      label: '办理采购入库',
      states: ['DRAFT', 'POSTED'],
      authority:
        '按仓库数据范围和入库动作权限办理；流程完成回执还要满足全部交接条件。',
      condition:
        '按行核对质检放行、仓库范围及采购剩余量；可先入库已就绪行。已有入库行不能重复入库。',
      blocked:
        '无可入库行且没有已入库行；质检待定或拒收；新增入库时已有有效应付；超采购可收数量。',
      effect:
        '仅对本次就绪行写库存流水；单头状态不能单独证明所有行已完成交接，全部完成后才确认流程结果。',
      recovery:
        '继续处理未就绪行的质检或拒收处置；纠错走收货取消、退货或调整，不能抹除已入库行。',
      sourceRefs: [
        `${DATA}purchase_receipt_repo.go`,
        `${DATA}purchase_receipt_inbound.go`,
      ],
    },
    {
      key: 'cancel',
      pathLabels: pathLabels('按行核对后续依赖与可冲回量', '仅已入库行追加反向流水', '应付未解除或库存不足等', '先处理后续事实再重试'),
      label: '取消收货与冲正入库',
      states: ['DRAFT', 'POSTED'],
      authority: '按收货取消权限、仓库范围和正式流程交接规则办理。',
      condition:
        '分别核对未入库行和已入库行；处理有效应付、退货、调整及质检／交接依赖，库存须允许反向扣回。',
      blocked:
        '存在有效应付、退货或调整；质检／交接状态不允许取消，或入库库存已被后续业务消耗而不足冲回。',
      effect:
        '已入库行追加反向库存流水；未入库行只结算取消与交接，不生成不存在的反向库存。',
      recovery:
        '先处理后续事实再重试；主数据停用不应被解释为删除原事实或自动禁止合法历史纠正。',
      sourceRefs: [
        `${DATA}purchase_receipt_repo.go`,
        `${DATA}purchase_receipt_inbound.go`,
      ],
    },
  ],
  'fact.production': [
    {
      key: 'post-material-return',
      pathLabels: pathLabels('生产行完工，核对原出库凭证', '退回原仓、原批次', '来源缺失、仍在用料或超退', '作废草稿或按原批次冲正'),
      label: '确认余料入库',
      states: ['DRAFT'],
      authority: '仓库按入库确认权限和原仓的访问范围核对实收。',
      condition: '该行手工全量完成且无继续用料的在制批次。退仓关联真实原出库凭证，累计不超过原领量。',
      blocked: '仓库或来源无权读取、原出库凭证缺失、生产行未完成或累计超退。',
      effect: '过账后在原仓库、原批次增加库存，并保留余料退仓及原领料关联。',
      recovery: '作废错误的退仓草稿；已过账则按原批次库存可冲回量办理冲正。',
      sourceRefs: [`${DATA}production_material_return.go`],
    },
    {
      key: 'post',
      pathLabels: pathLabels('核对来源、批次、用量和库存', '按类型记录库存与批次影响', '来源不符、超量或库存不足', '修正后办理，已过账走冲正'),
      label: '生产事实过账',
      states: ['DRAFT'],
      authority:
        '从正式领料、成品入库或返工入口办理，复核权限、版本与重复执行回执。',
      condition:
        '来源生产单、明细、冻结材料或在制批次匹配；普通领料与正常委外发料合并核对冻结需求及有效超领额度，再检查可用库存；完工与返工按确切批次办理。',
      blocked:
        '来源或批次不匹配、超可办理量、库存不足、重复请求意图不一致；不能仅凭任务完成过账。',
      effect:
        '在事务内写本类生产事实及对应库存／批次影响，不把返工一律当作普通成品入库。',
      recovery: '修正来源、数量和库存条件后再办理；已生效错误走正式冲正。',
      sourceRefs: [
        `${DATA}operational_fact_production_repo.go`,
        `${DATA}production_material_usage.go`,
        `${BIZ}operational_fact_production.go`,
      ],
    },
    {
      key: 'cancel',
      pathLabels: pathLabels('核对领退料、批次与后续影响', '草稿取消，已过账追加反向影响', '后续已推进或库存不足', '先解除后续依赖'),
      label: '取消生产草稿或冲正',
      states: ['DRAFT', 'POSTED'],
      authority: '通过事实取消入口校验版本、操作者、原因和同意图回执。',
      condition:
        '逐类型核对来源和后续影响。领料先处理有效余料退仓，成品入库检查包装与返工，返工检查关联批次，冲正还须满足库存约束。',
      blocked: '后续批次或返工已推进、相关事实未解除，或反向库存不足。',
      effect:
        '草稿取消不写反向库存；已过账追加反向影响，原事实和关联事件继续保留。',
      recovery: '先处理实际后续依赖；不能把已投入生产的返工批次强改为未开始。',
      sourceRefs: [`${DATA}operational_fact_production_repo.go`],
    },
  ],
  'fact.outsourcing': [
    {
      key: 'post',
      pathLabels: pathLabels('核对合同、批次、额度和库存', '登记发料或回货及相应影响', '超量、分配不符或库存不足', '修正后办理，已生效走冲正'),
      label: '委外发料或回货过账',
      states: ['DRAFT'],
      authority: '按委外事实入口校验权限、版本、来源和幂等回执。',
      condition:
        '来源委外订单、明细、工序、数量及在制分配一致；正常材料发料与普通生产领料共用冻结额度，批准的补料重做独立计算；普通回货按合同量扣除净回货计算可补回量，只有已过账返厂释放额度；工序明细只能在工序批次办理回货。',
      blocked: '来源不允许继续、数量越界、在制分配不匹配或可用库存不足。',
      effect:
        '只产生本次发料／回货事实及对应库存、批次影响；回货不自动等于质检通过或应付已生成。',
      recovery: '修正源单、批次和数量条件再办理；已生效错误按取消与冲正处理。',
      sourceRefs: [`${DATA}operational_fact_outsourcing_repo.go`],
    },
    {
      key: 'cancel',
      pathLabels: pathLabels('核对在制、质检、应付与库存', '仅冲回已过账部分', '影响批次用料或仍有引用', '先解除质检、财务与在制依赖'),
      label: '取消委外草稿或冲正',
      states: ['DRAFT', 'POSTED'],
      authority: '正式取消动作校验版本、原因及事实依赖。',
      condition:
        '发料冲回后仍满足已开始在制批次的分配；回货没有有效质检和应付；库存允许反向处理。',
      blocked:
        '取消发料会破坏已开始批次的用料，或回货仍被有效质检／应付引用，或库存不足冲回。',
      effect: '只对已过账部分追加反向库存，保留原发料／回货与供应商历史。',
      recovery:
        '先处理质检、财务和在制依赖，再按原事实冲正；不通过取消委外源单代替。',
      sourceRefs: [`${DATA}operational_fact_outsourcing_repo.go`],
    },
  ],
  'fact.finance': [
    {
      key: 'cancel',
      pathLabels: pathLabels('核对结清状态与对账、核销依赖', '保留原记录与取消依据', '仍有依赖或账款已结清', '先冲正或反向红冲，重算余额'),
      label: '取消财务记录',
      states: ['DRAFT', 'POSTED', 'SETTLED'],
      authority: '财务取消动作校验权限、版本、原因和重复请求意图。',
      condition:
        '没有有效对账、核销和账款调整依赖；已完成单笔核对可以取消，其余已结清事实须先由正式反向记录恢复余额。',
      blocked: '仍有有效对账、核销或账款调整；已结清且不是单笔核对；版本或取消意图不一致。',
      effect: '保留原记录与取消依据；取消已完成单笔核对时保留原完成审计，不删除核销流水。',
      recovery:
        '按实际依赖先做冲正或反向红冲；余额恢复时由后端重新计算结清状态，再判断能否取消。',
      sourceRefs: [
        `${DATA}operational_fact_finance_repo.go`,
        `${DATA}operational_fact_finance_payment_repo.go`,
      ],
    },
  ],
  'fact.finance_payment': [
    {
      key: 'post',
      pathLabels: pathLabels('已批准，核对金额、余额和来源', '按收付类型登记核销与余额', '金额不符、超余额或来源不符', '修正核销或来源，已过账走冲正'),
      label: '收付款过账与核销',
      states: ['APPROVED'],
      authority: '通过收付款流程的领域命令过账；审批与实际记账分别留证。',
      condition:
        '已审批；普通收付款的核销合计等于金额，目标方向、往来单位、币种匹配且不超过未结余额；预收付／退款不带普通核销明细，另查现金来源。',
      blocked: '未审批、核销合计不符、超余额、目标不匹配或退款来源不满足条件。',
      effect: '追加不可变核销记录并更新余额；余额归零才结清相应财务事实。',
      recovery: '先修正核销或来源；已过账错误走冲正，不改写原核销记录。',
      sourceRefs: [
        `${DATA}operational_fact_finance_payment_repo.go`,
        `${BIZ}finance_payment.go`,
      ],
    },
    {
      key: 'reverse',
      pathLabels: pathLabels('原单已过账，无有效关联退款', '追加反向核销，恢复未结余额', '退款仍有效或回执不符', '先处理退款，再冲正原单'),
      label: '冲正收付款',
      states: ['POSTED'],
      authority: '通过冲正权限办理，提交当前版本和非空原因。',
      condition: '原收付款已过账，且没有草稿、已批准或已过账的关联退款。',
      blocked:
        '原单未过账、关联退款仍有效、版本过期或重试原因／操作者与原回执不符。',
      effect:
        '新增反向核销记录，原记录不变；恢复未结余额，必要时使已结清财务事实回到已过账，并记录领域影响已补偿。',
      recovery:
        '先处理关联退款，再冲正原收付款；正确业务重新按正式收付款流程办理。',
      sourceRefs: [
        `${DATA}operational_fact_finance_payment_repo.go`,
        `${BIZ}finance_payment.go`,
      ],
    },
  ],
  'source.production_exception_execution': [
    {
      key: 'execute',
      pathLabels: pathLabels('已批准且待执行，核对批次与数量', '按方案记录批次、库存和回执', '数量不符、已执行或仅授予超领额度', '补齐条件，已执行错误走撤销'),
      label: '执行已批准异常方案',
      states: ['PENDING'],
      authority: '通过异常处置流程的领域命令执行，复核仓库范围和当前版本。',
      condition:
        '生产单仍已发布，异常审批已通过且批准数量有效，执行状态待执行；报废、返工、重做、让步接收各自检查原批次与目标。超领批准只授予额度，不走此执行动作。',
      blocked:
        '生产单已结束、未批准、已执行、数量／版本不符、批次或目标不合格，或把超领当成普通执行。',
      effect:
        '按方案写批次、库存和执行回执；让步仅放行关联的不合格检验，保留原结果并继续后续必检关口，最后一关才放行批次。审批通过本身不能证明处置已经发生。',
      recovery:
        '先补齐具体条件再继续；需要纠正已执行结果时走异常撤销，保留原方案与批次关联。',
      sourceRefs: [
        `${DATA}production_exception_decision_repo.go`,
        `${DATA}production_exception_execution.go`,
      ],
    },
    {
      key: 'reverse',
      pathLabels: pathLabels('已执行或超领额度尚未使用', '撤销处置或收回额度，保留依据', '额度已用、后续已推进或数量不足', '先处理后续依赖，按需重新决策'),
      label: '撤销执行或收回未用超领额度',
      states: ['PENDING', 'APPLIED'],
      authority: '通过异常撤销权限办理，校验仓库范围、版本和原因。',
      condition:
        '生产单仍已发布且方案已批准；普通方案须已执行，超领须仍待执行且额度未使用；返工／重做新批次、让步接收及库存须满足对应反向条件。',
      blocked:
        '额度已使用、后续批次已推进、让步后的下一关已提交或判定、已有依赖事实、可冲回数量不足或生产单已结束。',
      effect:
        '记录已撤销及补偿证据；让步只可取消尚未提交的下一关草稿并恢复不合格批次，其余按类型恢复状态或追加反向库存，保留原审批和执行历史。',
      recovery:
        '先处理可合法解除的后续依赖；不提供任意回退状态。需要新方案时按重新决策规则办理。',
      sourceRefs: [
        `${DATA}production_exception_decision_repo.go`,
        `${DATA}production_exception_execution.go`,
      ],
    },
  ],
}

const masterObjects = [
  [
    'material',
    '材料',
    PermissionCode.MATERIAL_DISABLE,
    '采购、BOM 和手工事实的新引用检查材料启用状态；原有单据引用与冻结快照保留。',
    [`${BIZ}purchase_order.go`, `${BIZ}inventory.go`],
    {
      documents: [{
        label: 'BOM 物料选择与关联',
        path: 'docs/design/ui-design/交互设计说明.md',
        headingId: 'bom-material-selection',
      }],
      verificationRuleIds: ['bom-material-selection'],
    },
  ],
  [
    'product',
    '产品',
    PermissionCode.PRODUCT_DISABLE,
    '销售、BOM、规格和手工事实的新引用检查产品启用状态；不级联停用已有规格或改写订单快照。',
    [`${BIZ}sales_order.go`, `${BIZ}inventory.go`],
  ],
  [
    'customer',
    '客户',
    PermissionCode.CUSTOMER_DISABLE,
    '销售订单和新建收款来源检查客户启用状态；历史销售、应收和联系人记录保留。',
    [`${BIZ}sales_order.go`, `${DATA}operational_fact_finance_payment_repo.go`],
  ],
  [
    'supplier',
    '供应商',
    PermissionCode.SUPPLIER_DISABLE,
    '采购、委外和新建付款来源检查供应商启用状态；历史采购、委外、应付和联系人记录保留。',
    [
      `${BIZ}purchase_order.go`,
      `${BIZ}outsourcing_order.go`,
      `${DATA}operational_fact_finance_payment_repo.go`,
    ],
  ],
]

export const DEV_FLOW_MASTER_LIFECYCLE_RULES = Object.freeze(
  [
    ...masterObjects.map(([key, label, permission, effect, refs, references = {}]) => ({
      key,
      label,
      pathLabels: pathLabels('有启停权限，模块可写', '新引用检查启用状态，历史保留', '无权限、只读或对象不存在', '核对权限和资料后重新办理'),
      field: 'is_active',
      states: [true, false],
      action: `set_${key}_active`,
      permission: [permission],
      condition:
        '对象存在，具备该对象启停权限且对应模块允许写入；启用与停用使用同一专属动作。',
      blocked:
        '无权限、模块不可写或对象不存在。启停动作本身不以“已有历史引用”作为统一禁止条件。',
      effect,
      relatedDocuments: references.documents || [],
      verificationRuleIds: references.verificationRuleIds || [],
      recovery:
        '通过同一动作重新启用。历史纠正按所属单据／事实规则办理，不自动作废旧单、不删除引用。',
      sourceRefs: [
        `server/internal/data/model/schema/${key}.go`,
        `${SERVICE}jsonrpc_masterdata_${key}.go`,
        `${BIZ}masterdata.go`,
        `${DATA}masterdata_repo.go`,
        ...refs,
      ],
    })),
    {
      key: 'warehouse',
      pathLabels: pathLabels('仓库在权限范围内，资料有效', '停用后保留流水与历史凭证', '仍有库存、默认仓引用或编号冲突', '处理库存和默认仓后再保存'),
      label: '仓库',
      field: 'is_active',
      states: [true, false],
      action: 'update_warehouse',
      permission: [PermissionCode.WAREHOUSE_MANAGE],
      condition:
        '通过仓库编辑保存启停值；具备仓库管理权限且仓库在可管理数据范围内，编号、名称、类型有效。',
      blocked:
        '停用时仍有正数库存或材料默认仓引用；同时修改类型还须兼容已有库存类别。越权或编号冲突也会阻断保存。',
      effect:
        '停用后不再作为新的可用仓库引用；已有库存流水、历史凭证和仓库身份保留。',
      recovery:
        '先通过正式业务动作处理库存并调整材料默认仓，再停用；重新启用仍由仓库编辑保存，保留原身份。',
      sourceRefs: [
        'server/internal/data/model/schema/warehouse.go',
        `${SERVICE}jsonrpc_warehouse_masterdata.go`,
        `${BIZ}warehouse_classification.go`,
        `${DATA}warehouse_classification_repo.go`,
      ],
    },
  ].map((rule) =>
    Object.freeze({
      ...rule,
      states: Object.freeze(rule.states),
      permission: Object.freeze(rule.permission),
      sourceRefs: Object.freeze(rule.sourceRefs),
      relatedDocuments: Object.freeze((rule.relatedDocuments || []).map((document) => Object.freeze(document))),
      verificationRuleIds: Object.freeze(rule.verificationRuleIds || []),
    })
  )
)

export function getDevFlowActionRules(flow) {
  const keys = new Set()
  return Object.freeze(
    (DEV_FLOW_ACTION_RULES[flow.key] || []).map((rule) => {
      for (const key of [
        'key',
        'label',
        'authority',
        'condition',
        'blocked',
        'effect',
        'recovery',
      ]) {
        if (!rule[key]?.trim()) {
          throw new Error(`${flow.key} action rule missing ${key}`)
        }
      }
      if (
        !rule.states.length ||
        rule.states.some(
          (key) => !flow.states.some((state) => state.key === key)
        )
      ) {
        throw new Error(
          `${flow.key}.${rule.key} action rule references unknown states`
        )
      }
      if (keys.has(rule.key) || !rule.sourceRefs?.length) {
        throw new Error(
          `${flow.key}.${rule.key} has duplicate or untraceable action rules`
        )
      }
      keys.add(rule.key)
      return Object.freeze({
        ...rule,
        states: Object.freeze([...rule.states]),
        permission: Object.freeze([...(rule.permission || [])]),
        sourceRefs: Object.freeze([...rule.sourceRefs]),
      })
    })
  )
}
