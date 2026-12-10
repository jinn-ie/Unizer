import { useState } from 'react'
import type { Member } from '../../types'
import type { SetlistSong } from './setlist'

export interface DraftSong extends SetlistSong {
  title: string
}

export function ExternalCast({ members, songs, onApply }: {
  members: Member[]
  songs: DraftSong[]
  onApply: (songs: DraftSong[]) => void
}) {
  const [available, setAvailable] = useState<number[]>([])
  const [allowedMissing, setAllowedMissing] = useState<Record<number, number>>({})
  const [picked, setPicked] = useState<number[]>([])
  const [query, setQuery] = useState('')
  // 활동기 = 올해 연도 - 1984기, 준비기 = 올해 연도 - 1983기 (예: 2026년 → 42기, 43기)
  // 올해 연도는 화면을 처음 열 때 한 번만 정해요 (그릴 때마다 날짜를 다시 읽지 않게)
  const [year] = useState(() => new Date().getFullYear())
  const activeGen = year - 1984
  const prepGen = year - 1983
  // 처음에는 활동기 · 준비기만 펼쳐 둬요
  const [openGens, setOpenGens] = useState<number[]>([activeGen, prepGen])
  const availableIds = new Set(available)

  // 기수 순서: 활동기 → 준비기 → 나머지 기수는 큰 숫자부터 (내림차순)
  function genOrder(gen: number) {
    if (gen === activeGen) return 0
    if (gen === prepGen) return 1
    return 2
  }

  // 검색어에 맞는 부원을 위 순서대로 기수별로 묶기 (기수 안에서는 가나다순)
  const searching = query.trim() !== ''
  const genGroups: { gen: number; people: Member[] }[] = []
  const sortedMembers = [...members].sort((a, b) =>
    genOrder(a.gen) - genOrder(b.gen) || b.gen - a.gen || a.name.localeCompare(b.name, 'ko'))
  for (const member of sortedMembers) {
    if (!`${member.gen}기 ${member.name}`.includes(query.trim())) continue
    const last = genGroups[genGroups.length - 1]
    if (last && last.gen === member.gen) last.people.push(member)
    else genGroups.push({ gen: member.gen, people: [member] })
  }
  const eligibleSongs = songs.flatMap((song) => {
    const memberIds = song.memberIds.filter((id) => availableIds.has(id))
    const missing = song.memberIds.length - memberIds.length
    return memberIds.length && missing <= (allowedMissing[song.id] ?? 0)
      ? [{ ...song, memberIds }]
      : []
  })
  const eligibleIds = new Set(eligibleSongs.map((song) => song.id))

  // 곡 후보 순서: 빠지는 사람이 적은 곡부터 (같으면 원래 순서)
  // 출연자가 등록되지 않은 곡은 맨 아래로 보내요
  const sortedSongs = songs
    .map((song) => ({ song, missing: song.memberIds.filter((id) => !availableIds.has(id)).length }))
    .sort((a, b) => {
      const aMissing = a.song.memberIds.length === 0 ? Infinity : a.missing
      const bMissing = b.song.memberIds.length === 0 ? Infinity : b.missing
      if (aMissing === bMissing) return 0
      return aMissing < bMissing ? -1 : 1
    })

  return (
    <section className="setlist-panel setlist-external">
      <div>
        <h3>참석 가능한 부원</h3>
        <label className="setlist-select">
          기수·이름 검색
          <input value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <p>{available.length}명 선택</p>
        <div className="setlist-checklist">
          {genGroups.map(({ gen, people }) => {
            // 검색 중이면 찾은 사람이 보이도록 모든 기수를 펼쳐요
            const open = searching || openGens.includes(gen)
            const pickedCount = people.filter((member) => availableIds.has(member.id)).length
            return (
              <div key={gen} className="setlist-gen">
                <button type="button" className="setlist-gen-toggle" aria-expanded={open}
                  onClick={() => setOpenGens((gens) => gens.includes(gen)
                    ? gens.filter((value) => value !== gen)
                    : [...gens, gen])}>
                  <span className="setlist-gen-arrow" aria-hidden>▸</span>
                  {gen}기
                  <small>{pickedCount}/{people.length}명</small>
                </button>
                {open && (
                  <div className="setlist-gen-people">
                    {people.map((member) => (
                      <label key={member.id}>
                        <input type="checkbox" checked={availableIds.has(member.id)} onChange={(event) => {
                          const checked = event.target.checked
                          setAvailable((ids) => checked ? [...ids, member.id] : ids.filter((id) => id !== member.id))
                        }} />
                        <span>{member.name}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
      <div>
        <h3>공연 곡 후보 <span>{eligibleSongs.length}곡 가능</span></h3>
        <p>곡마다 빠져도 되는 인원을 정한 뒤 가능한 곡을 선택해 주세요.</p>
        <div className="setlist-checklist">
          {sortedSongs.map(({ song, missing }) => {
            // 출연자가 모두 참석할 수 있는 곡은 청록 테두리로 표시해요
            const everyone = song.memberIds.length > 0 && missing === 0
            return (
              <div className={`setlist-row setlist-candidate${everyone ? ' is-everyone' : ''}`} key={song.id}>
                <label>
                  <input type="checkbox" disabled={!eligibleIds.has(song.id)}
                    checked={eligibleIds.has(song.id) && picked.includes(song.id)} onChange={(event) => {
                      const checked = event.target.checked
                      setPicked((ids) => checked ? [...ids, song.id] : ids.filter((id) => id !== song.id))
                    }} />
                  {song.title}
                </label>
                {/* 참석 가능한 출연자 / 전체 출연자 (전원 참여 곡은 청록 글씨) */}
                <small className={everyone ? 'setlist-everyone' : undefined}>
                  {song.memberIds.length - missing}/{song.memberIds.length}명
                </small>
                <select aria-label={`${song.title} 불참 허용 인원`} value={allowedMissing[song.id] ?? 0}
                  onChange={(event) => setAllowedMissing({ ...allowedMissing, [song.id]: Number(event.target.value) })}>
                  {Array.from({ length: Math.max(1, song.memberIds.length) }, (_, count) => (
                    <option key={count} value={count}>{count}명까지 허용</option>
                  ))}
                </select>
              </div>
            )
          })}
        </div>
        <button type="button" className="import-btn" disabled={!picked.some((id) => eligibleIds.has(id))}
          onClick={() => onApply(eligibleSongs.filter((song) => picked.includes(song.id)))}>
          선택한 곡으로 리스트 만들기
        </button>
      </div>
    </section>
  )
}
