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
  const availableIds = new Set(available)
  const eligibleSongs = songs.flatMap((song) => {
    const memberIds = song.memberIds.filter((id) => availableIds.has(id))
    const missing = song.memberIds.length - memberIds.length
    return memberIds.length && missing <= (allowedMissing[song.id] ?? 0)
      ? [{ ...song, memberIds }]
      : []
  })
  const eligibleIds = new Set(eligibleSongs.map((song) => song.id))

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
          {members.filter((member) => `${member.gen}기 ${member.name}`.includes(query.trim())).map((member) => (
            <label key={member.id}>
              <input type="checkbox" checked={availableIds.has(member.id)} onChange={(event) => {
                const checked = event.target.checked
                setAvailable((ids) => checked ? [...ids, member.id] : ids.filter((id) => id !== member.id))
              }} />
              {member.gen}기 {member.name}
            </label>
          ))}
        </div>
      </div>
      <div>
        <h3>공연 곡 후보 <span>{eligibleSongs.length}곡 가능</span></h3>
        <p>곡마다 빠져도 되는 인원을 정한 뒤 가능한 곡을 선택해 주세요.</p>
        <div className="setlist-checklist">
          {songs.map((song) => {
            const missing = song.memberIds.filter((id) => !availableIds.has(id)).length
            return (
              <div className="setlist-row" key={song.id}>
                <label>
                  <input type="checkbox" disabled={!eligibleIds.has(song.id)}
                    checked={eligibleIds.has(song.id) && picked.includes(song.id)} onChange={(event) => {
                      const checked = event.target.checked
                      setPicked((ids) => checked ? [...ids, song.id] : ids.filter((id) => id !== song.id))
                    }} />
                  {song.title}
                </label>
                <small>불참 {missing}/{song.memberIds.length}명</small>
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
