import { useEffect, useRef, useState } from 'react'
import { fetchMembers, fetchShows, fetchSongMembers, fetchSongs } from '../../api'
import type { Member, Show, Song, SongMember } from '../../types'
import { ExternalCast, type DraftSong } from './ExternalCast'
import type { SetlistOrder, SetlistRecommendations } from './setlist'
import { inspectSetlist } from './transitions'
import './SetlistPage.css'

type LoadState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; shows: Show[]; songs: Song[]; songMembers: SongMember[]; members: Member[] }

type DraftState = SetlistRecommendations | { status: 'idle' | 'running' | 'error' }

function SetlistDraft({ songs, members, external = false }: {
  songs: DraftSong[]; members: Member[]; external?: boolean
}) {
  const [result, setResult] = useState<DraftState>({ status: 'idle' })
  const [fixedPositions, setFixedPositions] = useState<Record<number, number>>({})
  const [breakCount, setBreakCount] = useState(0)
  const [maxPong, setMaxPong] = useState(3)
  const [partEnds, setPartEnds] = useState<number[]>([])
  const [selected, setSelected] = useState(0)
  const [edited, setEdited] = useState<SetlistOrder | null>(null)
  const workerRef = useRef<Worker | null>(null)
  useEffect(() => () => workerRef.current?.terminate(), [])

  const hasMissingCast = songs.some((song) => song.memberIds.length === 0)
  const songById = new Map(songs.map((song) => [song.id, song]))
  const positions = songs.map((_, index) => index + 1)
  const usedPositions = new Set(Object.values(fixedPositions))
  const running = result.status === 'running'
  const ends = [...partEnds, songs.length]
  const starts = [1, ...partEnds.map((end) => end + 1)]
  const displayedOrder = edited ?? (result.status === 'ready' ? result.orders[selected] : null)
  const issues = displayedOrder ? inspectSetlist(displayedOrder, songs) : []
  const memberNames = new Map(members.map((member) => [member.id, member.name]))
  const maxConsecutive = external ? 4 : 1

  function positionLabel(position: number) {
    const part = ends.findIndex((end) => position <= end)
    if (starts[part] === position && ends[part] === position) return `${part + 1}부 오프닝·엔딩`
    if (starts[part] === position) return `${part + 1}부 오프닝`
    if (ends[part] === position) return `${part + 1}부 엔딩`
    return ends.length === 1 ? `${position}번째` : `${part + 1}부 · ${position - starts[part] + 1}번째`
  }

  function resetOrder() {
    setResult({ status: 'idle' })
    setEdited(null)
    setSelected(0)
  }

  function balanceParts(count: number) {
    setPartEnds(Array.from({ length: count - 1 }, (_, index) =>
      Math.floor((index + 1) * songs.length / count),
    ))
    resetOrder()
  }

  function fixPosition(songId: number, value: string) {
    setFixedPositions((current) => {
      const next = { ...current }
      if (value) next[songId] = Number(value)
      else delete next[songId]
      return next
    })
    resetOrder()
  }

  function startEditing() {
    const pinned = new Map(Object.entries(fixedPositions).map(([id, position]) => [position, Number(id)]))
    const movable = songs.filter((song) => fixedPositions[song.id] === undefined).map((song) => song.id)
    const order = displayedOrder ?? {
      songIds: positions.map((position) => pinned.get(position) ?? movable.shift()!),
      breaksAfter: [],
    }
    setEdited(order)
  }

  function moveTarget(index: number, step: number) {
    if (!edited || fixedPositions[edited.songIds[index]] !== undefined) return undefined
    for (let next = index + step; next >= 0 && next < songs.length; next += step) {
      if (fixedPositions[edited.songIds[next]] === undefined) return next
    }
  }

  function move(index: number, step: number) {
    const next = moveTarget(index, step)
    if (!edited || next === undefined) return
    const ids = [...edited.songIds]
    ids[index] = edited.songIds[next]
    ids[next] = edited.songIds[index]
    setEdited({ ...edited, songIds: ids })
  }

  function toggleBreak(position: number) {
    if (!edited) return
    const breaksAfter = edited.breaksAfter.includes(position)
      ? edited.breaksAfter.filter((gap) => gap !== position)
      : [...edited.breaksAfter, position]
    setEdited({ ...edited, breaksAfter })
  }

  function generate() {
    if (workerRef.current || hasMissingCast || songs.length === 0) return
    setEdited(null)
    setSelected(0)
    try {
      const worker = new Worker(new URL('./setlist.worker.ts', import.meta.url), { type: 'module' })
      workerRef.current = worker
      setResult({ status: 'running' })

      function finish(next: DraftState) {
        worker.terminate()
        workerRef.current = null
        setResult(next)
      }

      worker.onmessage = (event: MessageEvent<SetlistRecommendations>) => finish(event.data)
      worker.onerror = () => finish({ status: 'error' })
      worker.postMessage({ songs, options: { fixedPositions, breakCount, maxConsecutive, maxPong } })
    } catch {
      workerRef.current?.terminate()
      workerRef.current = null
      setResult({ status: 'error' })
    }
  }

  return (
    <div className="setlist-columns">
      <section className="setlist-panel">
        <h3>공연 곡 <span>{songs.length}곡</span></h3>
        {songs.length === 0 && <p>곡·시간표 탭에서 이 공연에 곡을 넣어 주세요.</p>}
        {songs.length > 0 && (
          <>
            <div className="setlist-settings">
              <label className="setlist-select">
                부 구성
                <select
                  value={ends.length}
                  disabled={running}
                  onChange={(event) => balanceParts(Number(event.target.value))}
                >
                  {[1, 2, 3].slice(0, songs.length).map((count) => (
                    <option key={count} value={count}>{count}부 구성</option>
                  ))}
                </select>
              </label>
              {partEnds.map((end, index) => (
                <label key={index} className="setlist-select">
                  {index + 1}부 곡 수
                  <select
                    value={end - starts[index] + 1}
                    disabled={running}
                    onChange={(event) => {
                      const change = Number(event.target.value) - (end - starts[index] + 1)
                      setPartEnds(partEnds.map((value, i) => i >= index ? value + change : value))
                      resetOrder()
                    }}
                  >
                    {positions.slice(0, end - starts[index] + songs.length - (partEnds.at(-1) ?? 0)).map((count) => (
                      <option key={count} value={count}>{count}곡</option>
                    ))}
                  </select>
                </label>
              ))}
              {partEnds.length > 0 && (
                <>
                  <span>{ends.length}부 곡 수 · {songs.length - partEnds[partEnds.length - 1]}곡</span>
                  <button className="setlist-action" type="button" disabled={running}
                    onClick={() => balanceParts(ends.length)}>부별 곡 수 추천</button>
                </>
              )}
            </div>
            <p>오프닝·엔딩이나 원하는 자리에 곡을 고정할 수 있어요. 부가 바뀌는 자리에도 쉬는 시간을 넣어야 연곡이 끊겨요.</p>
            <ul className="setlist-songs">
              {songs.map((song) => (
                <li key={song.id}>
                  <span>{song.title}</span>
                  <small>{song.memberIds.length ? `${song.memberIds.length}명` : '출연자 미등록'}</small>
                  <select
                    aria-label={`${song.title} 순서 지정`}
                    value={fixedPositions[song.id] ?? ''}
                    disabled={running}
                    onChange={(event) => fixPosition(song.id, event.target.value)}
                  >
                    <option value="">자동</option>
                    {positions.map((position) => (
                      <option
                        key={position}
                        value={position}
                        disabled={usedPositions.has(position) && fixedPositions[song.id] !== position}
                      >
                        {positionLabel(position)}
                      </option>
                    ))}
                  </select>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <section className="setlist-panel">
        <h3>추천 순서</h3>
        <p>지정한 횟수만큼 곡 사이에 쉬는 시간을 넣어요.</p>
        <div className="setlist-settings">
        <label className="setlist-select">
          쉬는 시간 횟수
          <select
            value={breakCount}
            disabled={running || songs.length < 2}
            onChange={(event) => {
              setBreakCount(Number(event.target.value))
              resetOrder()
            }}
          >
            <option value={0}>0회</option>
            {positions.slice(0, -1).map((count) => <option key={count} value={count}>{count}회</option>)}
          </select>
        </label>
        <label className="setlist-select">
          퐁당퐁당 허용
          <select value={maxPong} disabled={running} onChange={(event) => {
            setMaxPong(Number(event.target.value))
            resetOrder()
          }}>
            <option value={1}>허용 안 함</option>
            <option value={2}>2퐁당까지</option>
            <option value={3}>3퐁당까지</option>
          </select>
        </label>
        </div>
        <button
          type="button"
          className="import-btn"
          onClick={generate}
          disabled={songs.length === 0 || hasMissingCast || result.status === 'running'}
        >
          {result.status === 'running' ? '순서를 찾는 중…' : '리스트 짜기'}
        </button>
        <button className="setlist-action" type="button" onClick={startEditing}
          disabled={running || edited !== null || hasMissingCast || songs.length === 0}>
          직접 수정
        </button>
        <div aria-live="polite">
          {hasMissingCast && <p>출연자가 등록되지 않은 곡의 명단을 확인해 주세요.</p>}
          {result.status === 'ready' && (
            <div className="setlist-options" aria-label="추천 순서 선택">
              {result.orders.map((order, index) => {
                const transitions = inspectSetlist(order, songs)
                return (
                <button
                  key={index}
                  className="setlist-action"
                  type="button"
                  aria-pressed={selected === index && !edited}
                  onClick={() => { setSelected(index); setEdited(null) }}
                >
                  추천 {index + 1}
                  <small>{starts.map((start, part) => `${part + 1}부 ${songById.get(order.songIds[start - 1])?.title} → ${songById.get(order.songIds[ends[part] - 1])?.title}`).join(' / ')}</small>
                  <small>연곡 {transitions.filter((issue) => issue.kind === '연곡').length} · 퐁당 {transitions.filter((issue) => issue.kind === '퐁당').length}</small>
                </button>
                )
              })}
            </div>
          )}
          {displayedOrder && (
            <>
              <p>쉬는 시간 {displayedOrder.breaksAfter.length}회{edited && ` / 지정 ${breakCount}회`}</p>
              {edited && edited.breaksAfter.length !== breakCount && (
                <p className="setlist-conflict">쉬는 시간을 지정한 횟수에 맞춰 주세요.</p>
              )}
              {starts.map((start, part) => (
                <section key={part} className="setlist-part">
                  <h4>{part + 1}부</h4>
                  <ol className="setlist-order" start={start}>
                    {displayedOrder.songIds.slice(start - 1, ends[part]).map((id, offset) => {
                      const index = start - 1 + offset
                      const song = songById.get(id)!
                      const next = songById.get(displayedOrder.songIds[index + 1])
                      const hasBreak = displayedOrder.breaksAfter.includes(index + 1)
                      return (
                        <li key={id}>
                          <div className="setlist-row">
                            <span>{song.title}</span>
                            {fixedPositions[id] !== undefined && <small>{positionLabel(index + 1)} 고정</small>}
                            {edited && (
                              <>
                                <button className="setlist-action" type="button" aria-label={`${song.title} 위로`}
                                  disabled={moveTarget(index, -1) === undefined} onClick={() => move(index, -1)}>↑</button>
                                <button className="setlist-action" type="button" aria-label={`${song.title} 아래로`}
                                  disabled={moveTarget(index, 1) === undefined} onClick={() => move(index, 1)}>↓</button>
                              </>
                            )}
                          </div>
                          {issues.filter((issue) => issue.from === index + 1).map((issue) => (
                            <span key={issue.memberId + '-' + issue.to}
                              className={`setlist-transition ${issue.length > (issue.kind === '연곡' ? maxConsecutive : maxPong) ? 'setlist-conflict' : ''}`}>
                              {issue.from}→{issue.to} {memberNames.get(issue.memberId) ?? '출연자'} {issue.length}{issue.kind}
                            </span>
                          ))}
                          {edited && next && (
                            <button className="setlist-action" type="button" aria-pressed={hasBreak}
                              onClick={() => toggleBreak(index + 1)}>
                              {hasBreak ? '쉬는 시간 빼기' : '쉬는 시간 넣기'}
                            </button>
                          )}
                          {hasBreak && <div className="setlist-break">쉬는 시간</div>}
                        </li>
                      )
                    })}
                  </ol>
                </section>
              ))}
            </>
          )}
          {!edited && result.status === 'impossible' && <p>지정한 조건을 만족하는 순서가 없어요.</p>}
          {!edited && result.status === 'limit' && <p>탐색 한도 안에서 조건을 만족하는 순서를 찾지 못했어요.</p>}
          {result.status === 'error' && <p>순서를 계산하지 못했어요. 다시 시도해 주세요.</p>}
        </div>
      </section>
    </div>
  )
}

export function SetlistPage() {
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [showId, setShowId] = useState('')
  const [mode, setMode] = useState<'regular' | 'external'>('regular')
  const [externalDraft, setExternalDraft] = useState<{ songs: DraftSong[]; version: number }>()
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    Promise.all([fetchShows(signal), fetchSongs(signal), fetchSongMembers(signal), fetchMembers(signal)])
      .then(([shows, songs, songMembers, members]) => {
        if (!signal.aborted) setState({ status: 'ready', shows, songs, songMembers, members })
      })
      .catch(() => {
        if (!signal.aborted) setState({ status: 'error' })
      })
    return () => controller.abort()
  }, [attempt])

  if (state.status === 'loading') return <div className="data-state" role="status">불러오는 중…</div>
  if (state.status === 'error') {
    return (
      <div className="data-state">
        <div className="error-card">
          <strong>공연이나 출연자 정보를 불러오지 못했어요</strong>
          <button
            type="button"
            className="retry-btn"
            onClick={() => {
              setState({ status: 'loading' })
              setAttempt((count) => count + 1)
            }}
          >
            다시 시도
          </button>
        </div>
      </div>
    )
  }

  const show = state.shows.find((entry) => String(entry.id) === showId)
  const songIds = new Set(show?.song_ids)
  const allSongs = state.songs.map((song) => ({
    ...song,
    memberIds: state.songMembers.filter((member) => member.song_id === song.id).map((member) => member.member_id),
  }))
  const songs = allSongs.filter((song) => songIds.has(song.id))

  return (
    <main className="data setlist-page">
      <h2>리스트 짜기</h2>
      <nav className="setlist-mode" aria-label="공연 유형">
        <button className="setlist-action" type="button" aria-pressed={mode === 'regular'} onClick={() => setMode('regular')}>정규 공연</button>
        <button className="setlist-action" type="button" aria-pressed={mode === 'external'} onClick={() => setMode('external')}>외부 공연</button>
      </nav>
      <section hidden={mode !== 'regular'} aria-label="정규 공연 리스트">
      {state.shows.length === 0 ? (
        <p>곡·시간표 탭에서 공연을 등록한 뒤 리스트를 짤 수 있어요.</p>
      ) : (
        <label className="setlist-select">
          공연
          <select value={showId} onChange={(event) => setShowId(event.target.value)}>
            <option value="">공연을 선택해 주세요</option>
            {state.shows.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select>
        </label>
      )}
      {show && (
        songs.length === songIds.size
          ? <SetlistDraft key={show.id} songs={songs} members={state.members} />
          : <p>공연 곡 목록이 바뀌었어요. 곡·시간표 탭에서 공연을 확인해 주세요.</p>
      )}
      </section>
      <section hidden={mode !== 'external'} aria-label="외부 공연 리스트">
        <ExternalCast members={state.members} songs={allSongs} onApply={(songs) => {
          setExternalDraft((draft) => ({ songs, version: (draft?.version ?? 0) + 1 }))
        }} />
        {externalDraft && <SetlistDraft key={externalDraft.version} songs={externalDraft.songs} members={state.members} external />}
      </section>
    </main>
  )
}
