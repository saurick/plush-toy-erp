import { useOverlayPopupAlign, useOverlayScope } from '@/common/components/overlay/OverlayScopeContext.mjs'

const overflow = { adjustX: true, adjustY: true, shiftX: true, shiftY: true }

export default function useDatePopup(popupAlign) {
  const overlay = useOverlayScope()
  const align = useOverlayPopupAlign({
    ...popupAlign,
    overflow: { ...overflow, ...popupAlign?.overflow },
  })
  // 日历按视口或分栏定位，避免内层卡片的裁剪边界把面板挤回输入框上。
  const getPopupContainer = overlay?.portalScoped ? () => overlay.host : undefined
  return { overlay, align, getPopupContainer }
}
