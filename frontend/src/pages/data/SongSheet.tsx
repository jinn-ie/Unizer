import { useEffect, useMemo, useState } from 'react'
import { updateSong } from '../../api'
import type { Member, Song } from '../../types'
import type { SongPerson } from './SongDetail'
import '../schedule/DaySheet.css' // 하단 시트 모양(.sheet-…)은 날짜 보드와 같이 써요
import './ShowSheet.css' // 제목 입력칸(.show-name) · 저장 버튼 줄은 공연 편집 시트와 같은 모양
import './SongSheet.css'

interface Props {
  song: { id: number; title: string; people: SongPerson[] } // 수정할 곡 (멤버는 리더가 맨 앞)
  members: Member[] // 전체 부원 (멤버 추가할 때 찾는 목록)
  onClose: () => void
  onSaved: (saved: Song) => void
}

// 멤버 찾기 결과는 이만큼만 보여줘요 (이름 한두 글자만 쳐도 너무 길어지지 않게)
const SEARCH_LIMIT = 8

// 곡 수정 시트: 제목 바꾸기 + 멤버 빼기 · 추가 + 리더 지정
// (회장단 · 관리자만 열 수 있어요. 진짜로 막는 건 백엔드)
export function SongSheet({ song, members, onClose, onSaved }: Props) {
  const [title, setTitle] = useState(song.title)
  const [people, setPeople] = useState<SongPerson[]>(song.people) // 지금 시트에 있는 멤버 (순서 그대로 저장)
  const [query, setQuery] = useState('') // 멤버 추가: 이름 찾기
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Esc 로 닫기 (PC 에서 쓸 때)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // 이름 찾기 결과: 이미 멤버인 사람은 빼고, 최근 기수가 위
  const results = useMemo(() => {
    const q = query.trim()
    if (!q) return []
    const inSong = new Set(people.map((p) => p.id))
    return members
      .filter((m) => !inSong.has(m.id) && m.name.includes(q))
      .sort((a, b) => b.gen - a.gen || a.name.localeCompare(b.name, 'ko'))
      .slice(0, SEARCH_LIMIT)
  }, [query, people, members])

  // 동명이인이 있으면 이름 앞에 기수를 붙여서 구분해요
  const sameName = useMemo(() => {
    const count = new Map<string, number>()
    for (const m of members) count.set(m.name, (count.get(m.name) ?? 0) + 1)
    return (name: string) => (count.get(name) ?? 0) > 1
  }, [members])

  const trimmed = title.trim()
  const leaderCount = people.filter((p) => p.leader).length

  // 처음 열었을 때와 달라진 게 있을 때만 저장 버튼을 켬 (순서만 바뀐 건 변경 아님)
  const changed = useMemo(() => {
    if (trimmed !== song.title) return true
    if (people.length !== song.people.length) return true
    const before = new Map(song.people.map((p) => [p.id, p.leader]))
    return people.some((p) => before.get(p.id) !== p.leader)
  }, [trimmed, people, song])

  function toggleLeader(id: number) {
    setPeople((prev) => prev.map((p) => (p.id === id ? { ...p, leader: !p.leader } : p)))
  }

  function removePerson(id: number) {
    setPeople((prev) => prev.filter((p) => p.id !== id))
  }

  function addPerson(m: Member) {
    setPeople((prev) => [...prev, { id: m.id, gen: m.gen, name: m.name, leader: false }])
    setQuery('') // 한 명 넣으면 찾기 칸을 비워서 바로 다음 사람을 찾을 수 있게
  }

  async function save() {
    setBusy(true)
    setError(null)
    try {
      const saved = await updateSong(song.id, {
        title: trimmed,
        members: people.map((p) => ({ member_id: p.id, leader: p.leader })),
      })
      onSaved(saved)
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장하지 못했어요.')
      setBusy(false)
    }
  }

  return (
    <div className="sheet-root" role="dialog" aria-modal aria-label="곡 수정">
      <div className="sheet-backdrop" onClick={onClose} />
      <section className="sheet">
        <div className="sheet-handle" aria-hidden />
        <header className="sheet-head">
          <input
            className="show-name"
            value={title}
            maxLength={100}
            aria-label="곡 제목"
            onChange={(e) => setTitle(e.target.value)}
          />
          <button type="button" className="sheet-close" onClick={onClose} aria-label="닫기">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </header>

        <p className="show-sub">
          멤버 <b>{people.length}명</b> · 리더 <b>{leaderCount}명</b> · 이름을 누르면 리더로 바뀌어요
        </p>

        {/* 1. 지금 멤버: 이름 칩 [이름 ×] 여러 줄로. 리더 칩은 곡 상세처럼 청록 */}
        {people.length > 0 ? (
          <ul className="song-edit-chips">
            {people.map((p) => (
              <li key={p.id} className={`song-edit-chip${p.leader ? ' is-leader' : ''}`}>
                <button
                  type="button"
                  className="song-edit-name"
                  aria-pressed={p.leader}
                  aria-label={`${p.name} ${p.leader ? '리더 해제' : '리더로 지정'}`}
                  onClick={() => toggleLeader(p.id)}
                >
                  {sameName(p.name) && <small>{p.gen}기</small>}
                  {p.name}
                </button>
                <button
                  type="button"
                  className="song-edit-remove"
                  onClick={() => removePerson(p.id)}
                  aria-label={`${p.name} 빼기`}
                >
                  <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden>
                    <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
                  </svg>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="show-sec-empty song-edit-empty">멤버가 없어요. 아래에서 한 명 이상 추가해 주세요.</p>
        )}

        {/* 2. 멤버 추가: 이름을 치면 아래에 후보가 나와요 */}
        <h3 className="show-sec-label">멤버 추가</h3>
        <input
          className="show-name song-edit-search"
          value={query}
          placeholder="이름으로 찾기"
          aria-label="추가할 부원 이름"
          onChange={(e) => setQuery(e.target.value)}
        />
        {query.trim() && (
          results.length > 0 ? (
            <ul className="song-edit-results">
              {results.map((m) => (
                <li key={m.id}>
                  <button type="button" onClick={() => addPerson(m)}>
                    <small>{m.gen}기</small>
                    {m.name}
                    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden>
                      <path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="show-sec-empty song-edit-empty">찾는 부원이 없어요</p>
          )
        )}

        {/* 목록을 스크롤해도 시트 아래에 항상 붙어 있는 버튼 */}
        <div className="sheet-add">
          {error && <p className="form-error show-error">{error}</p>}
          <button
            type="button"
            className="import-btn song-edit-save"
            onClick={save}
            disabled={busy || !changed || !trimmed || people.length === 0}
          >
            {busy ? '저장하는 중…' : '저장'}
          </button>
        </div>
      </section>
    </div>
  )
}
