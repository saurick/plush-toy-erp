import { Space } from 'antd'
import { DevRouteAction } from '../../components/DevReadingNavigation.jsx'
import { WorkbenchNotice } from '../../components/WorkbenchPattern.jsx'
import { releaseDocumentPresentation } from '../../config/devDelivery.mjs'
import { DEV_DOCS_ROUTE } from '../../config/devRoutes.mjs'

export default function ReleaseDocumentNotice({ result, reading }) {
  if (reading) return <WorkbenchNotice title="正在核对发版文档" />
  const { ready, title, detail } = releaseDocumentPresentation(result)
  if (ready) return <WorkbenchNotice title={title} />
  return (
    <WorkbenchNotice
      tone="warning"
      title={title}
      description={(
        <>
          {detail} 在仓库根目录运行 <code>node scripts/docs/check-document-sync.mjs --verify</code>，人工复核后更新对应基准并刷新。
        </>
      )}
      action={(
        <Space wrap>
          {result?.blocked > 0 && <DevRouteAction to={`${DEV_DOCS_ROUTE}?sync=blocked`}>查看需修正文档</DevRouteAction>}
          <DevRouteAction to={`${DEV_DOCS_ROUTE}?sync=review`}>查看待复核文档</DevRouteAction>
        </Space>
      )}
    />
  )
}
