// 仅供维护仓内虚构素材。业务上传、手测造数和构建均不运行生成器。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright'
import { BOM_IMPORT_EXAMPLE_IMAGES } from '../src/erp/data/bomImportFormat.mjs'
import { readXlsxWorkbook } from '../src/erp/utils/xlsxWorkbook.mjs'

const root = path.resolve(import.meta.dirname, '../..')
const productDir = 'scripts/qa/fixtures/plush-products'
const dataDir = 'web/src/erp/data'
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const mime = { '.jpg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png' }
const dataURL = (type, bytes) => 'data:' + type + ';base64,' + bytes.toString('base64')
const bytesOf = (url) => Buffer.from(url.split(',')[1], 'base64')

// 蓝熊正背面在打印模板中会被分开裁切，两个图位各自保留角标。
async function processPhoto({ src, type, panels, generate }) {
  const image = new Image()
  image.src = src
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const ctx = canvas.getContext('2d')
  ctx.drawImage(image, 0, 0)
  const width = canvas.width / panels
  const unit = Math.min(width, canvas.height) / 600
  for (let i = 0; i < panels; i++) {
    const x = width * i
    const pixels = ctx.getImageData(x + 16 * unit, 16 * unit, 104 * unit, 40 * unit).data
    let background = 0
    let letters = 0
    for (let k = 0; k < pixels.length; k += 4) {
      const r = pixels[k]
      const g = pixels[k + 1]
      const b = pixels[k + 2]
      if (Math.abs(r - 32) + Math.abs(g - 86) + Math.abs(b - 79) < 45) background++
      if (Math.min(r, g, b) > 220) letters++
    }
    const marked = background > pixels.length / 8 && letters > pixels.length / 80
    if (marked === generate) throw new Error(generate ? '母版已带角标' : '缺少参考图底色或白字')
    if (!generate) continue
    ctx.save()
    ctx.translate(x, 0)
    ctx.scale(unit, unit)
    ctx.fillStyle = '#20564f'
    ctx.beginPath()
    ctx.roundRect(16, 16, 104, 40, 8)
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.font = '600 24px "PingFang SC", "Noto Sans CJK SC", sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('参考图', 68, 37)
    ctx.restore()
  }
  if (generate) return canvas.toDataURL(type, 0.94)
}

const args = process.argv.slice(2)
const generate = args[0] === '--source' && args[2] === '--out' && args.length === 4
if (!generate && !(args.length === 1 && args[0] === '--check')) {
  throw new Error('使用 --check 或 --source <未标注母版根目录> --out <新目录>')
}
const source = generate ? path.resolve(args[1]) : root
const output = generate ? path.resolve(args[3]) : root
const read = (file) => readFile(path.join(source, file))
const write = async (file, bytes) => {
  const target = path.join(output, file)
  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(target, bytes, { flag: 'wx' })
}
const writeJSON = (file, value) => write(file, JSON.stringify(value, null, 2) + '\n')
const catalogFile = productDir + '/catalog.json'
const catalog = JSON.parse(await read(catalogFile))
if (generate) {
  assert(!catalog.referenceMark, '请使用未标注母版')
  await mkdir(output)
} else {
  assert.equal(catalog.referenceMark, '参考图')
}

async function preparePhoto(page, file, record) {
  const type = mime[path.extname(file)]
  assert(type && !file.includes('..'), file)
  const original = await read(file)
  if (record) assert.equal(hash(original), record.sha256, file)
  const params = { type, panels: file.endsWith('/product.jpg') ? 2 : 1, src: dataURL(type, original) }
  try {
    if (generate) {
      params.src = await page.evaluate(processPhoto, { ...params, generate: true })
      assert(params.src.startsWith('data:' + type + ';base64,'))
    }
    await page.evaluate(processPhoto, { ...params, generate: false })
  } catch (error) {
    throw new Error(file, { cause: error })
  }
  const result = bytesOf(params.src)
  if (generate) {
    if (record) record.sha256 = hash(result)
    await write(file, result)
  }
  return result
}

async function prepareWorkbook(page, assets) {
  const workbook = dataDir + '/bom-import-example.xlsx'
  const preview = dataDir + '/bom-import-example-preview.png'
  const metadata = dataDir + '/bomImportExamplePreview.generated.json'
  const info = JSON.parse(await read(metadata))
  const book = await read(workbook)
  const snapshot = await read(preview)
  assert.equal(hash(book), info.workbookSha256)
  assert.equal(hash(snapshot), info.previewSha256)
  if (!generate) {
    const { sheets } = await readXlsxWorkbook(book, { includeImages: true })
    for (const { sheet, row, column, file } of BOM_IMPORT_EXAMPLE_IMAGES) {
      const images = sheets.find((item) => item.name === sheet).imagesByCell.get(row + ':' + column)
      assert.equal(images?.length, 1, file)
      assert(assets.get(file).equals(images[0].bytes), file)
    }
    return
  }
  // 仅替换这份固定工作簿的媒体项。表格版式变更需要重新导出整页图示。
  assert.equal(info.workbookSha256, '5fdc2d9d12e9bb9c0827959659c94fe76044b474de99276df9d80b10e980d628')
  assert.equal(info.previewSha256, '83fc3c82b96908a8b75583e7a7887c576de79bd33d65b681fdeedc29a5e44ca4')
  const names = []
  for (const [i, placement] of BOM_IMPORT_EXAMPLE_IMAGES.entries()) {
    const entry = 'xl/media/image' + (i ? i + 1 : '') + '.jpg'
    const original = execFileSync('unzip', ['-p', path.join(source, workbook), entry])
    assert(original.equals(await read(dataDir + '/bom-example-images/' + placement.file)), entry)
    await write(entry, assets.get(placement.file))
    names.push(entry)
  }
  await write(workbook, book)
  const target = path.join(output, workbook)
  execFileSync('zip', ['-q', '-X', target, ...names], { cwd: output })
  const embedded = execFileSync('unzip', ['-p', target, names[0]])
  const result = await page.evaluate(async ([base, photo]) => {
    const [sheet, image] = await Promise.all([base, photo].map(async (src) => {
      const img = new Image()
      img.src = src
      await img.decode()
      return img
    }))
    const canvas = document.createElement('canvas')
    canvas.width = sheet.width
    canvas.height = sheet.height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(sheet, 0, 0)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, 1168, 15, 164, 92)
    return canvas.toDataURL()
  }, [dataURL('image/png', snapshot), dataURL('image/jpeg', embedded)])
  const previewBytes = bytesOf(result)
  await write(preview, previewBytes)
  await writeJSON(metadata, {
    ...info, workbookSha256: hash(await readFile(target)), previewSha256: hash(previewBytes),
  })
}

const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  const photos = catalog.products.flatMap((style) => [style, ...style.views])
  for (const row of photos) {
    assert.match(row.file, /^(?:views\/)?[a-z0-9_-]+\.(?:jpg|png|webp)$/u)
    await preparePhoto(page, productDir + '/' + row.file, row)
  }
  const png = await preparePhoto(page, productDir + '/cloud_bear.png')
  if (generate) {
    catalog.referenceMark = '参考图'
    catalog.samplePngSha256 = hash(png)
    await writeJSON(catalogFile, catalog)
  } else {
    assert.equal(hash(png), catalog.samplePngSha256)
    const pdf = await read(productDir + '/order-requirements.pdf')
    assert(pdf.includes(await read(productDir + '/cloud_bear.jpg')), 'PDF 与带标识的产品主图不一致')
  }
  const assets = new Map()
  for (const { file } of BOM_IMPORT_EXAMPLE_IMAGES) {
    if (!assets.has(file)) assets.set(file, await preparePhoto(page, dataDir + '/bom-example-images/' + file))
  }
  await prepareWorkbook(page, assets)
  console.log('参考图核对通过', photos.length, '张相册图片、1 张 PNG、', assets.size, '张 BOM 素材')
} finally {
  await browser.close()
}
