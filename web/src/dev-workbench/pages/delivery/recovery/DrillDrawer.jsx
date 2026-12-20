import Drawer from '@/common/components/drawer/AppDrawer.jsx'
import { WorkbenchFacts } from '../../../components/WorkbenchPattern.jsx'
import { devDrillStatusPresentation } from '../../../config/devRecovery.mjs'
import { DrillDetail } from './shared.jsx'

export function DrillDrawer({
  customerReady,
  loading,
  overview,
  refresh,
  refreshing,
  selectedDrillKey,
  backup,
  backupMatched,
  onClose,
  onAfterOpen,
  stale,
}) {
  return (
    <Drawer
      title={
        overview.drills.find((drill) => drill.key === selectedDrillKey)
          ?.title || '演练要点'
      }
      open={Boolean(selectedDrillKey)}
      width={600}
      onClose={onClose}
      afterOpenChange={onAfterOpen}
      destroyOnHidden
    >
      {backup ? <WorkbenchFacts items={[
        { label: '选定备份', value: backup.name },
        { label: '备份环境', value: backup.environment },
        { label: '备份位置', value: backup.location },
      ]}
      /> : null}
      {overview.drills
        .filter((drill) => drill.key === selectedDrillKey)
        .map((drill) => (
          <DrillDetail
            key={drill.key}
            drill={backup && !backupMatched ? {
              ...drill,
              status: 'guarded',
              statusPresentation: devDrillStatusPresentation('guarded'),
              evidenceState: { status: 'guarded', note: '该份备份没有匹配的恢复回执。' },
            } : drill}
            refreshing={loading || refreshing}
            disabled={!customerReady}
            onRefresh={refresh}
            stale={stale}
          />
        ))}
    </Drawer>
  )
}
