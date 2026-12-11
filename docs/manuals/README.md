# 完整项目手册 / Project Handbooks

三册覆盖当前产品的业务使用、管理员实施和技术运维路径。手册以当前正式代码、配置与操作入口为依据；它们不证明某个目标已部署、已导入或已验收。

<!-- dev-docs:overview -->

<!-- dev-docs:cards -->

- [业务使用手册](业务使用手册.md) 员工、老板及培训人员读首笔办理、岗位交接、打印附件和异常恢复。
- [管理员与实施手册](管理员与实施手册.md) 项目负责人和管理员查账号权限、审批责任、客户配置、培训验收与变更交接。
- [技术维护与运维手册](技术维护与运维手册.md) 开发及运维查环境、接口、迁移、验证、发布、备份和排障。

## 在线与离线 / Reading And Export

| 读者 | 从哪里读 |
| --- | --- |
| 一线员工 | 在当前业务页打开「这页怎么用」核对办理顺序、完成标准及交接。字段旁的 ⓘ 说明公式、来源和填写条件。手机按任务的「任务信息 → 任务办理 → 结果回执」操作。 |
| 项目与开发维护人员 | 在研发效能工作台的[项目文档](/__dev/docs?path=docs%2Fmanuals%2FREADME.md)展开「使用与实施手册」，可按书名和正文搜索、进入章节并复制链接。 |
| 培训、实施与运维交接人员 | 使用交付方按固定产品版本提供的三册离线包，按个人职责使用对应手册。 |

从仓库根目录维护和生成离线包：

```bash
node scripts/docs/project-manuals.mjs
node scripts/docs/project-manuals.mjs --check
node scripts/docs/project-manuals.mjs --export
```

离线包生成到 `output/pdf/project-manuals/`，含三册 Markdown、HTML、PDF、阅读首页和来源校验清单。HTML 自带可点击目录。正式交付从固定产品版本重新生成，工作区导出仅供本地核对。

## 内容真源与维护 / Sources And Maintenance

业务手册复用岗位说明、页面说明和字段词条。`businessUsabilityCatalog.mjs` 维护页内顺序和词条，`businessHandbookOperations.mjs` 维护详细办理动作及异常恢复，`businessHandbook.mjs` 组装生成正文。调整字段或动作时，先核对实际表单和服务端规则，再更新所属来源并重新生成。

管理与运维册直接维护 Markdown 正文，专题文档保存细则。工作台和导出器均读取仓库手册。归档中的企业说明与员工纠错按[历史资料保全](技术维护与运维手册.md#帮助资料保全--archived-help-data)查阅。
