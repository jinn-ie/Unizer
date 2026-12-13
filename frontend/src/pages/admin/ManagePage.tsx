import type { DatabaseTarget } from '../../types'
import { AdminPage } from './AdminPage'
import { DatabasePage, type ManageTab } from './DatabasePage'
import './AdminPage.css'

export type ManageView = 'activity' | 'database'

// '관리' 탭 (관리자에게만 보여요): 맨 위 [활동 기록 | DB] 스위치로 두 화면을 오가요.
// DB 화면은 넓은 표라서 데스크톱에서만 써요. 모바일에서는 스위치 없이 활동 기록만 보여요.
// 고른 화면(view)은 App 이 기억해요. DB 에서 다른 탭으로 갔다가 돌아와도 DB 가 그대로 보이게요.
export function ManagePage({ desktop, view, onViewChange, onManage }: {
  desktop: boolean
  view: ManageView
  onViewChange: (view: ManageView) => void
  onManage: (tab: ManageTab, target?: DatabaseTarget) => void
}) {
  const shown = desktop ? view : 'activity'

  return (
    <>
      {desktop && (
        // 리스트 탭의 [정규 공연 | 외부 공연] 과 같은 두 칸 스위치
        <nav className="admin-switch" aria-label="관리 화면">
          <button type="button" aria-pressed={shown === 'activity'} onClick={() => onViewChange('activity')}>
            활동 기록
          </button>
          <button type="button" aria-pressed={shown === 'database'} onClick={() => onViewChange('database')}>
            DB
          </button>
        </nav>
      )}
      {shown === 'activity' ? <AdminPage /> : <DatabasePage onManage={onManage} />}
    </>
  )
}
