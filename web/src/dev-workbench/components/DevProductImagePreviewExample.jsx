import React, { useEffect, useRef, useState } from 'react'
import { Button } from 'antd'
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
const placeholderStates = ['empty', 'loading', 'failed', 'denied']

const gallery = {
  title: '演示产品',
  products,
  renderThumbnail: ({ productID }) => (
    <img src={photos.find((photo) => photo.owner_id === productID && photo.slot_key === 'primary').src} width={48} height={48} alt="" />
  ),
}

async function loadSampleAlbum({ product_id: productID }) {
  return photos.filter((photo) => photo.owner_id === productID)
}

async function loadSamplePhoto({ productID, attachmentID }) {
  return photos.find((photo) => photo.owner_id === productID && photo.id === attachmentID).src
}

// Fixture URLs are read directly on every call.
loadSamplePhoto.invalidate = () => undefined

export function ProductAttachmentThumbnailExample() {
  return (
    <BusinessPageContext.Provider value={sampleContext}>
      <div className="erp-control-example-row" data-sample-part="product-attachment-thumbnail">
        <ProductAttachmentThumbnail item={sampleProduct} load={loadSamplePhoto} loadAlbum={loadSampleAlbum} />
      </div>
    </BusinessPageContext.Provider>
  )
}

export function BusinessImagePlaceholderExample() {
  return (
    <div className="erp-control-example-row" data-sample-part="image-placeholder-states">
      {placeholderStates.map((state) => <BusinessImagePlaceholder key={state} item={sampleProduct} state={state} />)}
    </div>
  )
}

export default function DevProductImagePreviewExample({ usageExample, onLocalLocate }) {
  const [open, setOpen] = useState(false)
  const returnFocus = useRef(null)

  useEffect(() => {
    if (!usageExample) return
    returnFocus.current = document.activeElement
    setOpen(true)
  }, [usageExample])

  return (
    <>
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
          thumbnail={elephantFront}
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
