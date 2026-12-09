import { useEffect, useMemo, useState } from 'react'
import { fetchMembers } from '../../api'
import type { Member } from '../../types'
import '../data/DataPage.css' // 불러오는 중 · 실패 화면(.data-state), 제목(.data-sec h2)
import './MembersPage.css'

// 부원 탭: 기수마다 가로로 꽉 찬 카드 하나, 카드 안에 부원 이름 칩
// 기수는 오름차순(41기 → 42기 …). 같은 기수 안에서는 회장단이 맨 앞(청록 칩), 그다음 가나다순이에요.
// (모바일 · 데스크톱 같은 모양)

type LoadState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; members: Member[] }

export function MembersPage() {
  const [load, setLoad] = useState<LoadState>({ status: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)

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

  return (
    <main className="data members-page">
      <section className="data-sec">
        <h2>
          부원 <span>{load.members.length}명</span>
        </h2>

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
                  {g.members.map((m) => (
                    <li key={m.id}>
                      <span className={`gen-chip${m.is_executive ? ' is-executive' : ''}`}>{m.name}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </section>
    </main>
  )
}
