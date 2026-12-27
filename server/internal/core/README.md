# 产品规则内核 / Product Core Rules

`server/internal/core` 只承载稳定、纯粹、可复用、无 IO 的产品领域规则。它不是第二套 `biz`，不是第二套 `data`，也不是 JSON-RPC、HTTP 或部署入口。

## 允许放入

适合进入 `core` 的代码必须能用纯输入输出测试，并且不需要数据库、网络、文件、配置读取或登录态。

<!-- dev-docs:overview -->

| 规则类型 | 现行实现 | 责任边界 |
| --- | --- | --- |
| 值对象与领域错误 | `Quantity`、`Money`、`IdempotencyKey` 及对应校验错误 | 校验和规范化输入，协议错误映射归服务层 |
| 来源单据 | [采购订单](status/purchase_order.go)、[销售订单](status/sales_order.go) | 限定状态和允许的迁移 |
| 过账与检验 | [过账单据](status/posting_document.go)、[质检](status/quality_inspection.go) | 识别合法转换与重复动作，不写业务记录 |
| 出货与库存 | [出货](status/shipment.go)、[库存批次](status/inventory_lot.go) | 判定状态转换。`ShipmentShipped` 是出货状态常量 |
| 库存计算 | [库存可用量](calc/inventory.go) | 可用量等于结存减有效预留，数据由调用方传入 |

`biz` 负责应用编排，`data` 负责数据访问和事务。纯规则不读取配置或登录态，不改变 schema / migration、JSON-RPC 或前端入口。

## 禁止放入

`core` 中禁止出现下列职责：

- JSON-RPC / HTTP handler、Kratos service、transport DTO。
- Ent query、SQL、repository 实现、数据库事务、行锁、advisory lock。
- 应用编排与事务控制，采购收货用例归 [biz](../biz/purchase_receipt.go)。
- 权限 session 解析、JWT / header 解析、管理员上下文读取。
- 配置文件读取、环境变量读取、客户配置 loader。
- 文件、网络、短信、邮件、webhook、部署、备份恢复、导入脚本。
- `yoyoosun` 或任一客户专属字段映射、菜单配置、打印样式或导入规则。
- 前端页面 DTO、Ant Design 表单结构、菜单渲染配置。

## 依赖方向

允许的主方向：

```text
service -> biz -> core
biz -> repository interface
data -> repository implementation
data -> ent / sql
```

禁止的反向依赖：

```text
core -> biz
core -> data
core -> service
core -> server
core -> ent / sql
core -> HTTP / JSON-RPC / Kratos transport
core -> config / env / filesystem
```

`service` 不应绕过 `biz` 直接调用 `core` 后再写 `data`。权限、事务、审计、幂等持久化和 repository 调用仍由 `biz/data` 主路径负责。

## 迁移顺序

后续如果确实要继续迁入规则，按低风险顺序推进：

1. 继续补充已被 `biz` 实际消费的值对象和领域错误。
2. 已稳定且多处复用的状态机。
3. 库存、BOM、收货、结算等纯计算器。
4. 由 `biz` 构造 policy 后传入的复杂策略。

每次迁移必须同时删除 `biz` 中已被替代的重复规则，避免形成双真源。没有被 `biz` 或多个入口实际消费的抽象，不应提前放进 `core`。

## 测试与守卫

涉及本目录的改动至少执行：

```bash
cd "$(git rev-parse --show-toplevel)"
node scripts/qa/run-test-gate.mjs --kind node --label core-boundary -- node --test scripts/qa/core-boundary.test.mjs

cd "$(git rev-parse --show-toplevel)/server"
go test ./internal/core/...
```

`scripts/qa/core-boundary.test.mjs` 会扫描 `server/internal/core`，阻止本目录 import `internal/biz`、`internal/data`、`internal/service`、Ent、SQL、HTTP、Kratos transport、配置或文件系统相关依赖。

如果新增状态机、规则或计算器，还必须补表驱动 Go 单测，覆盖正常路径、非法输入、边界值、禁止迁移、重复动作和 policy 分支。
