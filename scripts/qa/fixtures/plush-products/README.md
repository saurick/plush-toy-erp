# 手测产品款式素材

此目录保存虚构毛绒产品的固定款式相册和可阅读附件。普通造数只读取这些文件，通过正式附件接口入库，不调用图片生成服务。

<!-- dev-docs:overview -->

| 文件 | 用途 |
| --- | --- |
| `catalog.json` | 20 款产品的名称、主图和各视角素材、SHA-256、尺寸及生成提示；产品名称必须精确匹配 |
| `*.jpg` | 对应款式的产品主图。同款系列共用图组；图组不宣称覆盖每个 SKU 的颜色 |
| `views/` | 每款侧面辅图、斜俯视图、工艺细节和背面图；包含 JPEG、PNG 和 WebP |
| `cloud_bear.png` | PNG 上传、预览和下载样本 |
| `order-requirements.pdf` | 可正常阅读的一页中文产品与包装要求，含对应产品图 |
| `generate-documents.mjs` | 使用现有 Node / Playwright 渲染 PDF；仅素材维护时使用 |

素材由内置 `image_gen` 分款生成，未使用客户原件或外站商品图片。主图生成母版为 1254×1254，仓库保留原有 1280×1280 JPEG 编码。新增照片以原主图作参考，每款生成一张 1254×1254 四格图，按格裁为 627×627，不放大；逐款核对主体、颜色与配件后保存。它们用于本批手测，不代表真实客户样品。

维护图片时，先核对产品款式，再同步 `catalog.json` 的哈希与提示。造数阶段逻辑指纹包含相册目录和所有入库素材。已有批次只补缺的固定图，逐张下载核对；人工图片或哈希冲突、附图无剩余名额时停止该产品写入。一次性占位图修复仍只按显式产品 ID、旧文件名和固定 SHA-256 核对旧主图，已冻结的引用由正式接口保护。

## 参考图维护 / Reference Images

按[模拟图片与参考图规范](../../../../docs/design/ui-design/交互设计说明.md#reference-images)维护。控制台、手测造数和浏览器演示共用带标识的文件，不在上传或下载时处理图片。对切的正背面各有一个角标。历史占位 PNG 只给旧图识别测试使用。

在仓库根运行 `node web/scripts/referenceImages.mjs --check`。脚本使用 Web 项目的 Chromium 解码全部相册、PNG 和 BOM 样图，检查角标、相册哈希与工作簿版本。核对中文笔画、关键细节、Excel 内嵌图及裁印效果后再更新固定素材。旧批次哈希不匹配时保留既有附件，用新批次验证。

### 从未标注母版重建 / Rebuild

母版由产品仓 Git 版本保存。素材维护使用已有 Web 依赖、中文字体及 zip、unzip。下面的命令在新的临时目录生成候选文件，不改工作区。源目录须沿用同一目录结构，目录中的相册哈希必须与母版一致。生成器拒绝重复加标，工作簿版式改变后须重新导出预览并核对图片区。

```bash
work=$(mktemp -d)
mkdir "$work/source"
git archive 5488c1c1ebb5032fa28a502368e51e7cb6dd8de5 scripts/qa/fixtures/plush-products web/src/erp/data/bom-example-images web/src/erp/data/bom-import-example.xlsx web/src/erp/data/bom-import-example-preview.png web/src/erp/data/bomImportExamplePreview.generated.json | tar -x -C "$work/source"
node web/scripts/referenceImages.mjs --source "$work/source" --out "$work/marked"
```

只取候选目录下的 `scripts/qa/fixtures/plush-products` 和 `web/src/erp/data`。核看后同步图片、相册目录、Excel 和预览元数据。再从当前工作区的云朵小熊主图生成 PDF，核对后更新固定附件。PDF 输出路径必须是新文件。

```bash
node scripts/qa/fixtures/plush-products/generate-documents.mjs --out "$work/order-requirements.pdf"
```

用 `manual-acceptance-product-images.test.mjs`、`manual-acceptance-attachment-data.test.mjs` 和 `web/src/erp/data/bomImportFormat.test.mjs` 分别核对相册、PDF 与工作簿的图片内容。普通造数无需 Git 历史、图片生成服务或浏览器重建素材。
