# 客户配置页面模块

[客户配置入口](../DevCustomerConfigPage.jsx)管理客户范围和三个一级页签「配置与差异」「校验与影响」「发布交接」。默认打开配置与差异。

<!-- dev-docs:overview -->

| 模块 | 责任 |
| --- | --- |
| `navigation.mjs`、`useCustomerConfigRoute.mjs` | 任务、核对页签、只读资料、旧深链和浏览历史恢复 |
| `CustomerConfigReview.jsx`、`DiffPanel.jsx` | 核对页签、直接可见的配置字段取值、记录条件、用途和阻断 |
| `CustomerConfigRecord.jsx` | 配置字段、流程与策略、扩展登记的整行操作、共享右栏和窄屏详情 |
| `CustomerConfigDeclarationPanel.jsx`、`CustomerConfigDeclarationTable.jsx` | 按类别、记录条件和取值查配置声明 |
| `customerConfigDeclarations.mjs` | 从登记配置生成声明值、字段说明和记录条件 |
| `AssetsPanel.jsx`、`ReviewEvidence.jsx` | 界面预览、包内来源、校验、评审和字段指南 |
| `CustomerStrategyReview.jsx`、`CustomerExtensionRegistry.jsx` | 已选流程、策略草案、扩展登记和各自的只读依据 |
| `ValidationPanel.jsx`、`CustomerConfigImpact.jsx` | 工作区预检、本地验证及三段影响图 |
| `ReleasePanel.jsx`、`CustomerConfigPath.jsx` | 证据批次、目标、检查结果及交接清单 |
| `useCustomerConfigOperations.mjs` | 按客户和批次读取试跑及发布历史 |
| `customer-config-workflow.css` | 客户配置区内的布局、对比表及响应式展示 |

## 核对流程与预览界面

选择已登记的客户包后，在「配置字段」「配置声明」「流程与策略」「扩展登记」之间切换。默认打开「配置字段」，搜索、比较基线、范围筛选和计数紧邻字段表。点击字段行即可对照基线、客户包预览值、设置原因和配置关系图。「配置字段键」在字段名称右侧单独成列，记录条件跟在对应路径下。列表头的 ⓘ 用生产订单说明如何定位配置。默认只看客户单独设置，复选框旁的 ⓘ 解释筛选规则。客户没有单独设置时直接显示可用默认项。「客户包预览值」右侧的 ⓘ 解释取值。窄屏时，配置字段键在字段名称下占一整行，两处表头说明入口位于表格上方。配置包问题在四个核对页签的正文顶部可见。

四个核对页签默认全宽。在「配置字段」「流程与策略」「扩展登记」中，单击数据行，或聚焦行后按 Enter、空格打开详情。拖选文字可复制。宽屏复用右栏，可直接换行查看、拖动调宽，双击分隔条复位。窄屏改用弹窗。按 Esc 或点击关闭按钮回到原行。换页签、切换客户包或改变对应筛选时关闭旧详情。

品牌、完整菜单、字段和编号候选、打印模板的详细效果从「界面预览」查看。勾选「显示菜单代码」可查配置文件中使用的代码，旁边的 ⓘ 提供例子。校验命令、保护规则、字段用途及编译去向由「校验与来源」提供。

在[流程与策略](/__dev/customer-config?view=preflight&section=flow)选业务链路与分支，按输入、条件、岗位、预期结果和后续路径预演。当前环境读回单独展示。候选流程和仅评审的策略分表列出，选行核对候选身份、版本、策略图和来源。匹配登记定义后，从「查看审批流程」直达相应变体，浏览器返回后继续查阅原候选。登记定义不能证明目标环境已启用。[配置关系图](/__dev/customer-config?view=preflight&section=flow&detail=relations)中可切换基线与字段，查岗位矩阵或定位到「配置字段」的对应行。扩展页显示候选和使用边界，空目录显示「暂无扩展登记」。目标生效以目标环境读回为准。

## 查看配置声明

切到「配置声明」，在操作区搜索或选择配置来源。表格按配置类别列出实际声明的字段、记录条件、声明值和已有说明，沿用控制台完整列表分页，默认每页 50 项。用搜索按钮或回车提交关键词，搜索覆盖当前选择的配置类别。声明行直接展示完整值，可拖选复制。已登记的编译去向和读取方显示在「字段含义」列，点击行不打开详情。字段筛选不改变声明范围。切回「配置字段」可继续核对原先选中的字段。

系统默认值和客户包预览值在「配置字段」查看。

## 试跑、发布与历史证据

配置对照不请求操作历史和发布批次。链路核对有 ERP 会话时自动只读核对目标。进入「校验与影响」查工作区结构、上次样本报告和影响图。报告直接列出来源与标准化行数、阻塞项、禁止自动导入项和未决队列，未记录的数量显示为未证明。在「流程与策略」核对当前登录环境的配置版本。「发布交接」只查所选客户、批次和目标的历史记录。草稿、候选、试跑、发布检查由会话按[开发服务合同](../../../../dev-server/README.md#本地访问与身份校验)办理。

`view=preflight&section=declarations|flow|extensions` 恢复核对页签，`detail=preview|evidence|strategy` 恢复预览、校验与来源或策略依据。旧链接 `detail=export` 定位到「配置声明」。`view=import` 打开本地验证。`view=import&action=release` 打开发布交接，可带 `release` 批次。切回同一客户包的配置核对时保留核对页签与字段筛选。

## 验证入口

1. 页面和配置行为通过 [Web 定向测试入口](../../../../scripts/README.md#源码测试--unit-tests)执行 `DevCustomerConfigPage.test.mjs`、`customer-config/CustomerPreview.test.mjs`、`customer-config/customerConfigDeclarations.test.mjs`、`config/devCustomerConfig.test.mjs`。
2. 浏览器回归使用 `STYLE_L1_SCENARIOS=dev-customer-chain-review,dev-customer-config-declarations,dev-customer-config-workspace-desktop pnpm style:l1`，点验整行查阅、右栏调宽与复位、流程与策略图、永绅和工程参考包的声明表、查询、窄窗与返回，以及读取失败重试、旧链接清理和批次失效。验证和发布操作使用浏览器夹具。
3. 对本页和相关目录执行 ESLint 与 CSS 检查。运行合同见[客户配置包预检与发布](../../../../../docs/engineering/研发效能工作台设计.md#客户配置包预检与发布-__devcustomer-config)。
