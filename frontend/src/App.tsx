import { useEffect, useState } from 'react'
import { fetchCurrentMember } from './api'
import type { DatabaseTarget, Member } from './types'
import { LoginPage } from './pages/auth/LoginPage'
import { MyPage } from './pages/mypage/MyPage'
import { PersonIcon } from './components/PersonIcon'
import { SchedulePage } from './pages/schedule/SchedulePage'
import { DataPage } from './pages/data/DataPage'
import { SetlistPage } from './pages/setlist/SetlistPage'
import { ShowSchedulePage } from './pages/showSchedule/ShowSchedulePage'
import { MyPracticePage } from './pages/mypractice/MyPracticePage'
import { MembersPage } from './pages/members/MembersPage'
import { ManagePage, type ManageView } from './pages/admin/ManagePage'
import { isAdmin } from './lib/permissions'
import { useDesktopLayout } from './lib/useDesktopLayout'

// account: 상단 사람 버튼 (로그인 전에는 로그인 화면, 로그인 후에는 마이페이지)
// admin: 관리자에게만 보이는 '관리' 탭 (활동 기록 + 데스크톱에서는 DB 관리)
type Tab = 'schedule' | 'songs' | 'members' | 'mine' | 'account' | 'admin' | 'setlist' | 'show-schedule'

// '의견 보내기' 탭은 잠시 숨겨 뒀어요. (화면 pages/feedback/ 과 백엔드 API 는 그대로 있어요)
// 다시 보이게 하려면: Tab 에 'feedback' 추가 → 아래 목록에 { key: 'feedback', label: '의견 보내기' }
// → 화면 그리는 곳에 {tab === 'feedback' && <FeedbackPage />} (import 도 다시)
const TABS: { key: Tab; label: string; access?: 'admin' | 'preview' }[] = [
  { key: 'show-schedule', label: '일정', access: 'preview' },
  { key: 'schedule', label: '연습공간' },
  { key: 'mine', label: '타임픽' },
  { key: 'setlist', label: '리스트', access: 'preview' },
  { key: 'songs', label: '곡·시간표' },
  { key: 'members', label: '부원' },
  { key: 'admin', label: '관리', access: 'admin' },
]

// 부원에게도 데스크톱 화면을 공개한 탭. 나머지 탭은 부원이 데스크톱에서 봐도 좁은 화면이에요.
// 다른 탭도 공개하려면 여기에 key 를 더하면 돼요.
const DESKTOP_PUBLIC_TABS: Tab[] = ['schedule', 'mine', 'songs', 'members']

export default function App() {
  const [selectedTab, setTab] = useState<Tab>('schedule')
  const [databaseTarget, setDatabaseTarget] = useState<DatabaseTarget>()
  const [manageView, setManageView] = useState<ManageView>('activity') // '관리' 탭에서 고른 화면
  const [member, setMember] = useState<Member | null>(null)
  const desktop = useDesktopLayout()
  const admin = isAdmin(member)
  // 공개 전까지 새 데스크톱 화면과 기능은 관리자 계정에서 확인해요.
  const preview = desktop && admin
  const access = { admin, preview }
  const tabs = TABS.filter((entry) => entry.access === undefined || access[entry.access])
  const tab = tabs.some((t) => t.key === selectedTab) || selectedTab === 'account'
    ? selectedTab
    : 'schedule'
  // 데스크톱 레이아웃(.desktop-preview 클래스)을 쓸지:
  // 관리자는 모든 탭, 부원은 공개한 탭(DESKTOP_PUBLIC_TABS)에서만 넓은 화면으로 봐요.
  const desktopLayout = preview || (desktop && DESKTOP_PUBLIC_TABS.includes(tab))
  const [sessionStatus, setSessionStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [sessionAttempt, setSessionAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    fetchCurrentMember(controller.signal)
      .then((currentMember) => {
        if (controller.signal.aborted) return
        setMember(currentMember)
        setSessionStatus('ready')
      })
      .catch(() => {
        if (!controller.signal.aborted) setSessionStatus('error')
      })
    return () => controller.abort()
  }, [sessionAttempt])

  function retrySession() {
    setSessionStatus('loading')
    setSessionAttempt((attempt) => attempt + 1)
  }

  return (
    <div className={`app${desktopLayout ? ' desktop-preview' : ''}`}>
      <header className="top">
        <img src="/logo.png" alt="UCDC" className="top-logo" />
        <div className="top-title">
          <h1>Unizer</h1>
          <p>편하게 춤춰라 유디 !</p>
        </div>
        <button
          type="button"
          className={`login-entry${member ? ' is-member' : ''}`}
          aria-pressed={tab === 'account'}
          aria-label={member ? `마이페이지 (${member.name}님)` : undefined}
          onClick={() => setTab('account')}
        >
          {member ? (
            <>
              <PersonIcon />
              <span>{member.name}님</span>
            </>
          ) : (
            '로그인'
          )}
        </button>
      </header>

      <nav className="tabs" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            className={`tab${tab === t.key ? ' is-active' : ''}`}
            onClick={() => {
              setDatabaseTarget(undefined)
              setTab(t.key)
            }}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {/* 연습은 로그인한 사람만 등록하고, 등록한 사람(과 관리자)만 고칠 수 있어요.
          곡·시간표 탭은 회장단 · 관리자만 등록 · 수정 · 삭제하고, 다른 부원은 보기만 해요. */}
      {tab === 'schedule' && <SchedulePage member={member} desktop={desktopLayout} onLogin={() => setTab('account')}
        target={preview && databaseTarget?.kind === 'reservation' ? databaseTarget : undefined} />}
      {tab === 'songs' && <DataPage member={member} desktop={desktopLayout}
        target={preview && databaseTarget?.kind !== 'reservation' ? databaseTarget : undefined} />}
      {tab === 'members' && <MembersPage member={member} />}
      {tab === 'setlist' && <SetlistPage />}
      {tab === 'show-schedule' && <ShowSchedulePage member={member} onLogin={() => setTab('account')} />}
      {/* 다른 부원으로 로그인하면 처음부터 다시 불러오게 key 로 구분 */}
      {tab === 'mine' && (
        <MyPracticePage
          key={member?.id ?? 'guest'}
          member={member}
          desktop={desktopLayout}
          onLogin={() => setTab('account')}
          // 로그인이 풀렸으면(예전 쿠키 등) 로그아웃 상태로 바꾸고 로그인 화면으로
          onSessionExpired={() => {
            setMember(null)
            setTab('account')
          }}
        />
      )}
      {tab === 'admin' && (
        <ManagePage desktop={desktop} view={manageView} onViewChange={setManageView}
          onManage={(tab, target) => {
            // DB 에서 '열기' · '편집' 을 누르면 그 탭으로 옮겨 가요 (target 이 있으면 그 항목을 바로 열어요)
            setDatabaseTarget(target)
            setTab(tab)
          }} />
      )}
      {tab === 'account' && member && <MyPage member={member} onLogout={() => setMember(null)} />}
      {/* 로그인 화면은 다른 탭에 다녀와도 입력한 값이 남게 숨겨만 둬요. */}
      <LoginPage
        visible={tab === 'account' && !member}
        status={sessionStatus}
        onLogin={setMember}
        onRetry={retrySession}
      />
    </div>
  )
}
