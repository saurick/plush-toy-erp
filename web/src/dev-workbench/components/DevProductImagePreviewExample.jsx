import React, { useEffect, useRef, useState } from 'react'
import { Button } from 'antd'
import DevSimulationControls from './DevSimulationControls.jsx'
import { PermissionCode } from '@/common/consts/permissions.generated.mjs'
import BusinessImagePlaceholder from '@/erp/components/media/BusinessImagePlaceholder.jsx'
import BusinessImagePreview from '@/erp/components/media/BusinessImagePreview.jsx'
import ProductAttachmentThumbnail from '@/erp/components/media/ProductAttachmentThumbnail.jsx'
import { BusinessPageContext } from '@/erp/hooks/useBusinessPageContext.js'
import elephantFront from '../../../../scripts/qa/fixtures/plush-products/pocket_elephant.jpg'
import elephantSide from '../../../../scripts/qa/fixtures/plush-products/views/pocket_elephant-side.jpg'
import bearFront from '../../../../scripts/qa/fixtures/plush-products/strawberry_bear.jpg'

const products = [
  { productID: 1, name: '口袋小象', code: 'DEMO-01' },
  { productID: 2, name: '草莓小熊', code: 'DEMO-02' },
]

const photos = [
  { id: 11, owner_id: 1, slot_key: 'primary', src: elephantFront },
  { id: 12, owner_id: 1, slot_key: 'secondary', src: elephantSide },
  { id: 21, owner_id: 2, slot_key: 'primary', src: bearFront },
].map((photo) => ({ ...photo, owner_type: 'product', attachment_type: 'product_image' }))

const sampleProduct = { ...products[0], kind: 'product', imageAttachmentID: photos[0].id }
const sampleContext = {
  adminProfile: {
    id: 1,
    permissions: [PermissionCode.PRODUCT_READ],
    effective_session: { actions: [PermissionCode.PRODUCT_READ] },
  },
}
const deniedContext = { adminProfile: null }
const placeholderStates = ['empty', 'loading', 'failed', 'denied']

async function loadSampleAlbum({ product_id: productID }) {
  return photos.filter((photo) => photo.owner_id === productID)
}

async function loadSamplePhoto({ productID, attachmentID }) {
  return photos.find((photo) => photo.owner_id === productID && photo.id === attachmentID).src
}

// 缩略图按权限和状态加载，每次重新读取内置素材。
loadSamplePhoto.invalidate = () => undefined

export function ProductAttachmentThumbnailExample({ simulating }) {
  const [scene, setScene] = useState('正常')
  const noImage = scene === '暂无图片' || scene === '加载中'
  const item = noImage ? { ...sampleProduct, imageAttachmentID: undefined } : sampleProduct
  return (
    <BusinessPageContext.Provider value={scene === '无权限' ? deniedContext : sampleContext}>
      {simulating && (
        <DevSimulationControls
          options={['正常', '暂无图片', '加载中', '无权限']}
          value={scene}
          onChange={setScene}
        />
      )}
      <div className="erp-control-example-row" data-sample-part="product-attachment-thumbnail">
        <ProductAttachmentThumbnail
          item={item}
          state={scene === '加载中' ? 'loading' : 'empty'}
          load={loadSamplePhoto}
          loadAlbum={loadSampleAlbum}
        />
        {scene === '正常' && <span>口袋小象 · 参考图</span>}
      </div>
    </BusinessPageContext.Provider>
  )
}

export function BusinessImagePlaceholderExample({ simulating }) {
  const [current, setCurrent] = useState('empty')
  const labels = { empty: '暂无图片', loading: '加载中', failed: '加载失败', denied: '无权限' }
  return (
    <div className="erp-control-example-row" data-sample-part="image-placeholder-states">
      {simulating && (
        <DevSimulationControls
          options={placeholderStates.map((value) => ({ value, label: labels[value] }))}
          value={current}
          onChange={setCurrent}
        />
      )}
      {(simulating ? [current] : placeholderStates).map((state) => <BusinessImagePlaceholder key={state} item={sampleProduct} state={state} />)}
    </div>
  )
}

export default function DevProductImagePreviewExample({ usageExample, onLocalLocate, simulating }) {
  const gallery = {
    title: '产品参考图',
    products,
    renderThumbnail: ({ productID }) => (
      <img src={photos.find((photo) => photo.owner_id === productID && photo.slot_key === 'primary').src} width={48} height={48} alt="" />
    ),
  }
  const [open, setOpen] = useState(false)
  const returnFocus = useRef(null)

  useEffect(() => {
    if (!usageExample) return
    returnFocus.current = document.activeElement
    setOpen(true)
  }, [usageExample])

  return (
    <>
      {simulating && (
        <DevSimulationControls
          options={['已关闭', '预览中']}
          value={open ? '预览中' : '已关闭'}
          onChange={(next) => {
            returnFocus.current = document.activeElement
            setOpen(next === '预览中')
          }}
        />
      )}
      <Button
        aria-haspopup="dialog"
        data-sample-part="product-image-preview-trigger"
        onClick={(event) => {
          returnFocus.current = event.currentTarget
          onLocalLocate()
          setOpen(true)
        }}
      >
        查看产品图片
      </Button>
      {open ? (
        <BusinessImagePreview
          item={products[0]}
          thumbnail={photos[0].src}
          gallery={gallery}
          loadAlbum={loadSampleAlbum}
          load={loadSamplePhoto}
          onClose={({ restoreFocus }) => {
            setOpen(false)
            onLocalLocate()
            if (restoreFocus) returnFocus.current?.focus({ preventScroll: true })
          }}
        />
      ) : null}
    </>
  )
}
