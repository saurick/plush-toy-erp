# 研发效能工作台与 CI/CD 设计（旧书签） / Engineering Workbench And CI/CD Design

工作台任务与页面合同查研发效能工作台设计，CI 拓扑与制品查持续交付设计，证据效力查发布门禁。共享开发库升级从独立的迁移专题查办理条件与恢复。[Ent + Atlas 数据模型与迁移](../../server/docs/ent.md#shared-dev-upgrade)

<!-- dev-docs:overview -->

| 原章节 | 正式入口 |
| --- | --- |
| 默认入口 | [研发效能工作台设计](研发效能工作台设计.md#工作台信息架构) |
| <a id="研发效能工作台与-cicd-设计--engineering-workbench-and-cicd-design"></a>研发效能工作台与 CI/CD 设计 / Engineering Workbench And CI/CD Design | [研发效能工作台设计](研发效能工作台设计.md#工作台信息架构) |
| <a id="按任务阅读--reader-paths"></a>按任务阅读 / Reader Paths | [工程效能与交付自动化](README.md) |
| <a id="工作台章节入口"></a>工作台章节入口 | [研发效能工作台设计](研发效能工作台设计.md#工作台信息架构) |
| <a id="工作台信息架构"></a>工作台信息架构 | [研发效能工作台设计](研发效能工作台设计.md#工作台信息架构) |
| <a id="本地开发入口-dev-only-surfaces"></a>本地开发入口 Dev-only surfaces | [研发效能工作台设计](研发效能工作台设计.md#本地开发入口-dev-only-surfaces) |
| <a id="产品与业务"></a>产品与业务 | [研发效能工作台设计](研发效能工作台设计.md#产品与业务) |
| <a id="产品与设计"></a>产品与业务 | [研发效能工作台设计](研发效能工作台设计.md#产品与业务) |
| <a id="开发资源"></a>开发资源 | [研发效能工作台设计](研发效能工作台设计.md#开发资源) |
| <a id="开发与验证"></a>开发资源 | [研发效能工作台设计](研发效能工作台设计.md#开发资源) |
| <a id="交付运维"></a>交付运维 | [研发效能工作台设计](研发效能工作台设计.md#交付运维) |
| <a id="数据交付与运行"></a>交付运维 | [研发效能工作台设计](研发效能工作台设计.md#交付运维) |
| <a id="页面任务与内容归属"></a>页面任务与内容归属 | [研发效能工作台设计](研发效能工作台设计.md#页面任务与内容归属) |
| <a id="链路实测报告-__devbusiness-chain-audit"></a>链路实测报告 /__dev/business-chain-audit | [研发效能工作台设计](研发效能工作台设计.md#链路实测报告-__devbusiness-chain-audit) |
| <a id="链路实测-__devbusiness-chain-audit"></a>链路实测报告 /__dev/business-chain-audit | [研发效能工作台设计](研发效能工作台设计.md#链路实测报告-__devbusiness-chain-audit) |
| <a id="产品与业务入口-__devproduct-engineering"></a>产品与业务入口 /__dev/product-engineering | [研发效能工作台设计](研发效能工作台设计.md#产品与业务入口-__devproduct-engineering) |
| <a id="产品工程入口-__devproduct-engineering"></a>产品与业务入口 /__dev/product-engineering | [研发效能工作台设计](研发效能工作台设计.md#产品与业务入口-__devproduct-engineering) |
| <a id="开发资源入口-__devdevelopment-resources"></a>开发资源入口 /__dev/development-resources | [研发效能工作台设计](研发效能工作台设计.md#开发资源入口-__devdevelopment-resources) |
| <a id="development-resources"></a>开发资源入口 /__dev/development-resources | [研发效能工作台设计](研发效能工作台设计.md#开发资源入口-__devdevelopment-resources) |
| <a id="可视化规范-__devvisualization"></a>可视化规范 /__dev/visualization | [研发效能工作台设计](研发效能工作台设计.md#可视化规范-__devvisualization) |
| <a id="visualization-standards"></a>可视化规范 /__dev/visualization | [研发效能工作台设计](研发效能工作台设计.md#可视化规范-__devvisualization) |
| <a id="接口与数据-__devintegration"></a>接口与数据 /__dev/integration | [研发效能工作台设计](研发效能工作台设计.md#接口与集成-__devintegration) |
| <a id="接口与集成-__devintegration"></a>接口与数据 /__dev/integration | [研发效能工作台设计](研发效能工作台设计.md#接口与集成-__devintegration) |
| <a id="产品能力-__devproduct-core"></a>需求变更 /__dev/product-core | [研发效能工作台设计](研发效能工作台设计.md#产品能力-__devproduct-core) |
| <a id="产品内核-__devproduct-core"></a>需求变更 /__dev/product-core | [研发效能工作台设计](研发效能工作台设计.md#产品能力-__devproduct-core) |
| <a id="能力业务链与交付证据--capability-and-evidence-links"></a>能力、业务链与交付证据 / Capability and Evidence Links | [研发效能工作台设计](研发效能工作台设计.md#能力业务链与交付证据--capability-and-evidence-links) |
| <a id="capability-evidence-links"></a>能力、业务链与交付证据 / Capability and Evidence Links | [研发效能工作台设计](研发效能工作台设计.md#能力业务链与交付证据--capability-and-evidence-links) |
| <a id="权限关系-__devpermission-relationships"></a>权限关系 /__dev/permission-relationships | [研发效能工作台设计](研发效能工作台设计.md#权限关系-__devpermission-relationships) |
| <a id="任务办理-__devtask-handling"></a>任务办理 /__dev/task-handling | [研发效能工作台设计](研发效能工作台设计.md#任务办理-__devtask-handling) |
| <a id="task-handling"></a>任务办理 /__dev/task-handling | [研发效能工作台设计](研发效能工作台设计.md#任务办理-__devtask-handling) |
| <a id="定义目录与状态规则"></a>定义目录与状态规则 | [研发效能工作台设计](研发效能工作台设计.md#定义目录与状态规则) |
| <a id="项目-skill-__devproject-skills"></a>项目 Skill /__dev/project-skills | [研发效能工作台设计](研发效能工作台设计.md#项目-skill-__devproject-skills) |
| <a id="project-skills"></a>项目 Skill /__dev/project-skills | [研发效能工作台设计](研发效能工作台设计.md#项目-skill-__devproject-skills) |
| <a id="工程规范与-skill-__devproject-skills"></a>项目 Skill /__dev/project-skills | [研发效能工作台设计](研发效能工作台设计.md#项目-skill-__devproject-skills) |
| <a id="执行指引来源与维护--execution-guide-source"></a>执行指引来源与维护 / Execution Guide Source | [研发效能工作台设计](研发效能工作台设计.md#执行指引来源与维护--execution-guide-source) |
| <a id="skill-execution-guides"></a>执行指引来源与维护 / Execution Guide Source | [研发效能工作台设计](研发效能工作台设计.md#执行指引来源与维护--execution-guide-source) |
| <a id="增长评估与容量证据--growth-and-capacity"></a>增长评估与容量证据 / Growth and Capacity | [研发效能工作台设计](研发效能工作台设计.md#增长评估与容量证据--growth-and-capacity) |
| <a id="growth-and-capacity"></a>增长评估与容量证据 / Growth and Capacity | [研发效能工作台设计](研发效能工作台设计.md#增长评估与容量证据--growth-and-capacity) |
| <a id="项目文档-__devdocs"></a>项目文档 /__dev/docs | [研发效能工作台设计](研发效能工作台设计.md#项目文档-__devdocs) |
| <a id="开发文档-__devdocs"></a>项目文档 /__dev/docs | [研发效能工作台设计](研发效能工作台设计.md#项目文档-__devdocs) |
| <a id="交互设计-__devui-design"></a>交互设计 /__dev/ui-design | [研发效能工作台设计](研发效能工作台设计.md#交互设计-__devui-design) |
| <a id="ui-交互设计-__devui-design"></a>交互设计 /__dev/ui-design | [研发效能工作台设计](研发效能工作台设计.md#交互设计-__devui-design) |
| <a id="tab筛选与按钮--interaction-controls"></a>Tab、筛选与按钮 / Interaction Controls | [研发效能工作台设计](研发效能工作台设计.md#tab筛选与按钮--interaction-controls) |
| <a id="interaction-controls"></a>Tab、筛选与按钮 / Interaction Controls | [研发效能工作台设计](研发效能工作台设计.md#tab筛选与按钮--interaction-controls) |
| <a id="阅读尺寸与工作台密度"></a>阅读尺寸与工作台密度 | [研发效能工作台设计](研发效能工作台设计.md#阅读尺寸与工作台密度) |
| <a id="测试验证总览-__devtesting"></a>测试验证总览 /__dev/testing | [研发效能工作台设计](研发效能工作台设计.md#testing-workbench) |
| <a id="测试入口-__devtesting"></a>测试验证总览 /__dev/testing | [研发效能工作台设计](研发效能工作台设计.md#testing-workbench) |
| <a id="pressure-workbench"></a>测试验证总览 /__dev/testing | [研发效能工作台设计](研发效能工作台设计.md#testing-workbench) |
| <a id="门禁规则入口与关键流程"></a>门禁规则：入口与关键流程 | [研发效能工作台设计](研发效能工作台设计.md#quality-gate-rules) |
| <a id="门禁规则入口关键流程与测试结构"></a>门禁规则：入口与关键流程 | [研发效能工作台设计](研发效能工作台设计.md#quality-gate-rules) |
| <a id="quality-gate-rules"></a>门禁规则：入口与关键流程 | [研发效能工作台设计](研发效能工作台设计.md#quality-gate-rules) |
| <a id="ci-结果摘要与精准跳转"></a>CI 结果：摘要与精准跳转 | [研发效能工作台设计](研发效能工作台设计.md#ci-结果摘要与精准跳转) |
| <a id="服务器门禁先读证据再画轨道"></a>CI 结果：摘要与精准跳转 | [研发效能工作台设计](研发效能工作台设计.md#ci-结果摘要与精准跳转) |
| <a id="确认与恢复"></a>确认与恢复 | [研发效能工作台设计](研发效能工作台设计.md#确认与恢复) |
| <a id="data-preparation-recovery"></a>确认与恢复 | [研发效能工作台设计](研发效能工作台设计.md#确认与恢复) |
| <a id="数据库迁移-__devdatabase-migration"></a>数据库迁移 /__dev/database-migration | [Ent + Atlas 数据模型与迁移](../../server/docs/ent.md#shared-dev-upgrade) |
| <a id="客户配置包预检与发布-__devcustomer-config"></a>客户配置包预检与发布 /__dev/customer-config | [研发效能工作台设计](研发效能工作台设计.md#客户配置包预检与发布-__devcustomer-config) |
| <a id="交付运维总览-__devdelivery"></a>交付运维总览 /__dev/delivery | [研发效能工作台设计](研发效能工作台设计.md#交付运维总览-__devdelivery) |
| <a id="交付运行总览-__devdelivery"></a>交付运维总览 /__dev/delivery | [研发效能工作台设计](研发效能工作台设计.md#交付运维总览-__devdelivery) |
| <a id="版本发布与部署中心-__devversion-center"></a>版本发布与部署中心 /__dev/version-center | [研发效能工作台设计](研发效能工作台设计.md#版本发布与部署中心-__devversion-center) |
| <a id="操作指引与发布部署耗时"></a>操作指引与发布部署耗时 | [研发效能工作台设计](研发效能工作台设计.md#操作指引与发布部署耗时) |
| <a id="操作指引与流水线耗时"></a>操作指引与发布部署耗时 | [研发效能工作台设计](研发效能工作台设计.md#操作指引与发布部署耗时) |
| <a id="流程探索"></a>流程探索 | [研发效能工作台设计](研发效能工作台设计.md#流程探索) |
| <a id="business-chain-design-draft"></a>流程探索 | [研发效能工作台设计](研发效能工作台设计.md#流程探索) |
| <a id="持续交付章节入口"></a>持续交付章节入口 | [持续交付设计](持续交付设计.md#拓扑与职责) |
| <a id="结论"></a>结论 | [持续交付设计](持续交付设计.md#结论) |
| <a id="拓扑与职责"></a>拓扑与职责 | [持续交付设计](持续交付设计.md#拓扑与职责) |
| <a id="gitlab-宿主存储与进程隔离"></a>GitLab 宿主存储与进程隔离 | [持续交付设计](持续交付设计.md#gitlab-宿主存储与进程隔离) |
| <a id="ci-主链"></a>CI 主链 | [持续交付设计](持续交付设计.md#ci-主链) |
| <a id="gitlab-交付边界"></a>GitLab 交付边界 | [持续交付设计](持续交付设计.md#gitlab-交付边界) |
| <a id="github-单向镜像与-gpt-review"></a>GitHub 单向镜像与 GPT Review | [持续交付设计](持续交付设计.md#github-单向镜像与-gpt-review) |
| <a id="目标环境与真实数据"></a>目标环境与真实数据 | [持续交付设计](持续交付设计.md#目标环境与真实数据) |
| <a id="secrets权限与审计"></a>Secrets、权限与审计 | [持续交付设计](持续交付设计.md#secrets权限与审计) |
| <a id="备份恢复和回滚"></a>备份、恢复和回滚 | [持续交付设计](持续交付设计.md#备份恢复和回滚) |
| <a id="证据分层"></a>证据分层 | [发布门禁](发布门禁.md#分层门禁) |
| <a id="明确不做"></a>明确不做 | [持续交付设计](持续交付设计.md#明确不做) |
| <a id="验收证据-acceptance-evidence"></a>验收证据 Acceptance Evidence | [发布门禁](发布门禁.md#ci-cd-readiness-evidence) |
