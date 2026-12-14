# 当前进度与交接 / Active Handoff

本页保留需要继续的事项和证据缺口。按[当前真源](docs/当前真源与交接顺序.md)核对实现和目标环境。

<!-- dev-docs:overview -->

| 活跃事项或风险 | 接手时先查什么 |
| --- | --- |
| 销售订单余量改期的客户岗位权限 | 客户环境启用时，核对生效配置的确认权限，并分别用业务和确认岗位账号验收申请与确认。[交付接口合同](server/docs/api.md#销售订单-sales_order) |
| 双端任务、工作台流程与返工复检 | 2026-12-02 有双端与链路定向回执，全交易事务复验、目标发布和客户验收须分别核对。原执行端线索见 `output/qa/erp-dual-task-handling.6ub0nsis/` 与 `output/qa/erp-backend-chain-contracts.aq6m815h/`。 |
| 实施工作台与客户流程候选 | 2026-12-01 的交接已完成本地候选与发布计划。真实客户启用前核对固定版本、目标实际配置、发布与验收条件。查[客户实施流程](docs/engineering/新增甲方客户实施流程.md)。 |
| 演示、客户测试与独立工作台交付 | 最近发布准备分别核对真实目标和固定制品。开发验证涉及模拟及本地制品，客户 UAT 和签收仍待对应客户交付矩阵和受控记录。查[发布门禁](docs/engineering/发布门禁.md)和[操作回执](scripts/deploy/README.md#operation-真源)。 |
| 部分后续优化暂缓 | 合同候选、统一校验和财务候选全量查询的容量优化保留原暂缓状态。再次纳入实施时读原决策与当前消费者，并重验可见行为和权限。 |
| 历史运行交接需重新核实 | 岗位进度看板曾待共享后端切换，存量待检任务回补在原记录时未执行。继续该任务时先查实时后端与回补结果，确认范围后走受控操作。 |

## 查已有回执

2026-12-13，共享开发库完成两条迁移和本机后端切换，`15200` 用两张模拟工单通过「月度成本」与「月末检查」实测。[迁移执行与实页验收回执](deployments/yoyoosun/evidence/migrations/2026-12-13-月度成本与月末检查开发验收.md)

发布及恢复看[部署证据](deployments/yoyoosun/evidence/README.md#legacy-target-records)和[GitLab 维护回执](server/deploy/gitlab/README.md#gitlab-maintenance-receipts)。逐次开发记录可用 `git log -- progress.md` 查询。整理前的完整交接用 `git show ceda561cc4349208665c8fd07f646e7045bb1e64:progress.md` 读取，其中原执行端的日志路径须从该端单独核验。
