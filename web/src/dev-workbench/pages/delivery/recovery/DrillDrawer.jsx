import AppPanel from '@/common/components/layout/AppPanel.jsx'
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
  backupIssue,
  onClose,
  onAfterOpen,
  stale,
}) {
  return (
    <AppPanel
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
            drill={backup && (backupIssue || !backupMatched) ? {
              ...drill,
              status: 'guarded',
              statusPresentation: devDrillStatusPresentation('guarded'),
              evidenceState: { status: 'guarded', note: backupIssue || '该份备份没有匹配的恢复回执。' },
            } : drill}
            refreshing={loading || refreshing}
            disabled={!customerReady}
            onRefresh={refresh}
            stale={stale}
          />
        ))}
    </AppPanel>
  )
}
