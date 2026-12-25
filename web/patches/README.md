# 前端依赖补丁

补丁由 `package.json` 的 `pnpm.patchedDependencies` 和 `pnpm-lock.yaml` 绑定，安装与镜像构建使用同一份文件。修改后运行对应测试及真实页面回归；升级依赖时先确认补丁是否仍适用。

<!-- dev-docs:overview -->

| 依赖 | 修正范围 | 依据与验证 | 退出条件 |
| --- | --- | --- | --- |
| `rc-resize-observer@1.4.3` | render prop 已提供显式 DOM ref，暂未挂载或移除后返回空节点，避免向隐式包装器调用弃用的 `ReactDOM.findDOMNode`；ESM / CJS 同步 | [上游实现](https://github.com/react-component/resize-observer/blob/v1.4.3/src/SingleObserver/index.tsx)、[`resizeObserverRef.test.mjs`](../src/common/components/select/resizeObserverRef.test.mjs)、开发模式 `business-split-overlays-light` 严格控制台回归 | 上游版本正确处理空的显式 ref 后，删除补丁与登记，重新安装并复验 |
| `antd@5.29.3` | Splitter 的 lazy 预览按逻辑面板尺寸计算边界，反向排列时先转换指针方向、再转换回物理偏移；ESM / CJS 及内部类型同步 | [上游预览计算](https://github.com/ant-design/ant-design/blob/5.29.3/components/splitter/SplitBar.tsx)、[`BusinessSplitWorkspace.test.mjs`](../src/erp/components/BusinessSplitWorkspace.test.mjs) 中的 lazy 专项用例。页头分栏使用实时拖动，独立验证双向边界和性能 | 上游正确处理 RTL lazy 边界后删除补丁登记，重新安装并复验普通、反向和竖排分隔器 |
| `write-excel-file@4.1.1` | 浏览器入口开放库内同步压缩方法 `toBlobWithSyncZip()`，仅单版 BOM 明细表使用。最多 1000 个部位，压缩期间占用主线程，避免大表创建受页面安全策略限制的临时 Worker。其他入口保留原行为 | [单版本导出与回导](../src/erp/utils/bomAnalysisWorkbook.test.mjs) 和浏览器 `bom-analysis-export-large` 在同源 Worker 限制下下载并读回 1000 个部位 | 上游可直接选择同步压缩或支持同源 Worker 时，改用公开接口，移除补丁并复验大小两种文件 |

观察器补丁保留普通 React child 的既有节点解析方式，不更改尺寸计算、监听、批处理、弹层动效或业务选择器行为。
