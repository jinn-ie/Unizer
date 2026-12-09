import { useEffect, useMemo, useState } from 'react'
import { fetchMembers } from '../../api'
import type { Member } from '../../types'
import { canManageMembers } from '../../lib/permissions'
import { Toast } from '../../components/Toast'
import { MemberCreate } from './MemberCreate'
import { MemberActions } from './MemberActions'
import '../data/DataPage.css' // 불러오는 중 · 실패 화면(.data-state), 제목(.data-sec h2), 점선 버튼(.tt-open-btn)
import './MembersPage.css'

// 부원 탭: 기수마다 가로로 꽉 찬 카드 하나, 카드 안에 부원 이름 칩
// 기수는 오름차순(41기 → 42기 …). 같은 기수 안에서는 회장단이 맨 앞(청록 칩), 그다음 가나다순이에요.
// (모바일 · 데스크톱 같은 모양)
// 회장단 · 관리자: 맨 위 [부원 등록] 버튼 + 이름 칩을 누르면 그 카드 아래에 [회장단 지정 · 해제] [삭제] 칸

type LoadState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; members: Member[] }

interface Props {
  member: Member | null // 로그인한 부원 (회장단 · 관리자인지 보려고)
}

export function MembersPage({ member }: Props) {
  const [load, setLoad] = useState<LoadState>({ status: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)
  const [createOpen, setCreateOpen] = useState(false) // 부원 등록 칸을 펼쳤는지
  const [picked, setPicked] = useState<Member | null>(null) // 누른 부원 (한 번에 한 명)
  const [toast, setToast] = useState<{ id: number; message: string } | null>(null)
  const canManage = canManageMembers(member)

  useEffect(() => {
    const controller = new AbortController()
    fetchMembers(controller.signal)
      .then((members) => setLoad({ status: 'ready', members }))
      .catch((e) => {
        if (!controller.signal.aborted) {
          console.error(e)
          setLoad({ status: 'error' })
        }
      })
    return () => controller.abort()
  }, [reloadKey])

  // 기수별로 묶기: [{ gen: 41, members: [...] }, { gen: 42, ... }]
  const gens = useMemo(() => {
    if (load.status !== 'ready') return []
    const byGen = new Map<number, Member[]>()
    for (const m of load.members) {
      const list = byGen.get(m.gen) ?? []
      list.push(m)
      byGen.set(m.gen, list)
    }
    return [...byGen.entries()]
      .sort(([a], [b]) => a - b) // 기수 오름차순 (숫자가 작은 쪽이 위)
      .map(([gen, list]) => ({
        gen,
        // 회장단 먼저 → 그 안에서도, 나머지 부원도 가나다순
        members: [...list].sort(
          (a, b) => Number(!!b.is_executive) - Number(!!a.is_executive) || a.name.localeCompare(b.name, 'ko'),
        ),
      }))
  }, [load])

  if (load.status === 'loading') {
    return <div className="data-state">불러오는 중…</div>
  }

  if (load.status === 'error') {
    return (
      <div className="data-state">
        <div className="error-card">
          <strong>부원 목록을 불러오지 못했어요</strong>
          <p>잠시 후 다시 시도해 주세요.</p>
          <button
            type="button"
            className="retry-btn"
            onClick={() => {
              setLoad({ status: 'loading' })
              setReloadKey((k) => k + 1)
            }}
          >
            다시 시도
          </button>
        </div>
      </div>
    )
  }

  const reload = () => setReloadKey((k) => k + 1)
  const latestGen = gens.length > 0 ? gens[gens.length - 1].gen : null // 등록 칸에 미리 채울 기수

  return (
    <main className="data members-page">
      <section className="data-sec">
        <h2>
          부원 <span>{load.members.length}명</span>
        </h2>

        {/* 맨 위 [부원 등록]: 누르면 바로 아래에 등록 칸이 펼쳐져요 (회장단 · 관리자만) */}
        {canManage && (
          <>
            <button
              type="button"
              className={`tt-open-btn member-open-btn${createOpen ? ' is-active' : ''}`}
              aria-expanded={createOpen}
              onClick={() => setCreateOpen((o) => !o)}
            >
              <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden>
                <path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
              </svg>
              부원 등록
            </button>
            <MemberCreate
              open={createOpen}
              defaultGen={latestGen}
              members={load.members}
              onClose={() => setCreateOpen(false)}
              onCreated={(gen, count) => {
                reload()
                setToast({ id: Date.now(), message: `${gen}기 ${count}명을 등록했어요.` })
              }}
            />
            <p className="members-hint">이름을 누르면 회장단 지정 · 삭제를 할 수 있어요.</p>
          </>
        )}

        {gens.length === 0 ? (
          <p className="members-empty">등록된 부원이 없어요</p>
        ) : (
          <div className="gen-cards">
            {gens.map((g) => (
              <section key={g.gen} className="gen-card" aria-label={`${g.gen}기`}>
                <header className="gen-card-head">
                  <strong>{g.gen}기</strong>
                  <span>{g.members.length}명</span>
                </header>
                <ul className="gen-chips">
                  {g.members.map((m) => {
                    const cls = `gen-chip${m.is_executive ? ' is-executive' : ''}`
                    return (
                      <li key={m.id}>
                        {canManage ? (
                          // 회장단 · 관리자: 누르면 삭제 확인 칸이 열리고, 한 번 더 누르면 닫혀요
                          <button
                            type="button"
                            className={`${cls}${picked?.id === m.id ? ' is-picked' : ''}`}
                            aria-pressed={picked?.id === m.id}
                            onClick={() => setPicked(picked?.id === m.id ? null : m)}
                          >
                            {m.name}
                          </button>
                        ) : (
                          <span className={cls}>{m.name}</span>
                        )}
                      </li>
                    )
                  })}
                </ul>

                {/* 누른 부원이 이 기수에 있으면 칩 아래에 [회장단 지정 · 해제] [삭제] 칸
                    key 로 부원마다 따로 만들어서, 다른 부원을 누르면 처음(고르기 단계)부터 다시 보여요 */}
                {canManage && picked?.gen === g.gen && (
                  <MemberActions
                    key={picked.id}
                    member={picked}
                    me={member}
                    onCancel={() => setPicked(null)}
                    onExecutiveChanged={(changed) => {
                      setPicked(null)
                      reload()
                      setToast({
                        id: Date.now(),
                        message: `${changed.gen}기 ${changed.name} 부원을 회장단${changed.is_executive ? '으로 지정' : '에서 해제'}했어요.`,
                      })
                    }}
                    onDeleted={(deleted) => {
                      setPicked(null)
                      reload()
                      setToast({ id: Date.now(), message: `${deleted.gen}기 ${deleted.name} 부원을 삭제했어요.` })
                    }}
                  />
                )}
              </section>
            ))}
          </div>
        )}
      </section>

      {toast && <Toast key={toast.id} kind="success" message={toast.message} onDone={() => setToast(null)} />}
    </main>
  )
}
