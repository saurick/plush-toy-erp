# 可观测性 / Observability

查日志、审计、Trace、健康检查与集中日志接入。

<a id="先读哪几份--reader-paths"></a>
## 主要阅读入口 / Reader Paths

<!-- dev-docs:overview -->

<!-- dev-docs:cards -->

- [日志链路追踪与审计](日志链路追踪与审计.md) 按问题区分请求失败、管理操作和真实业务结果。
- [服务端观测接入](服务端观测接入.md) 日志、Trace、采样与系统审计的生成规则。
- [集中日志接入与运维](集中日志接入与运维.md) 日志采集、保留与查询规则。

改后台行为先查[后端入口](../../../server/README.md)。改健康检查查[部署说明](../../../server/deploy/README.md)和[部署约定](../部署约定.md)。

## 真源边界 / Source Boundary

观测日志、系统控制面审计与业务事实审计各有职责。文档说明设计；运行状态需核对当前代码、部署配置和目标证据。

## 更新规则 / Maintenance

口径变化时同步日志消费者、相关 server / 部署文档和测试；文档索引遵循[统一同步规则](../../README.md#索引同步--index-sync)。
