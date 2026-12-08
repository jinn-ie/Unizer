import { Fragment, useEffect, useMemo, useState } from 'react'
import { fetchMembers, fetchShows, fetchSongMembers, fetchSongs, fetchTimetables } from '../../api'
import type { DatabaseTarget, Member, Show, Song, SongMember, Timetable } from '../../types'
import { parseDateKey, toDateKey } from '../../lib/date'
import { canManageSongTab } from '../../lib/permissions'
import { Toast } from '../../components/Toast'
import { ShowCreate } from './ShowCreate'
import { ShowSheet } from './ShowSheet'
import { SongDetail, type SongPerson } from './SongDetail'
import { SongImport } from './SongImport'
import { SongSheet } from './SongSheet'
import { TimetableBuilder } from './TimetableBuilder'
import './DataPage.css'

type LoadState =
  | { status: 'loading' }
  | { status: 'error' }
  | {
      status: 'ready'
      members: Member[]
      songs: Song[]
      songMembers: SongMember[]
      timetables: Timetable[]
      shows: Show[] | null // null = 공연 목록을 못 불러옴 → 공연 구분 없이 곡만 보여줌
      loadedAt: number // 불러온 시각 (시간표가 지났는지 · 진행 중인지 판단하는 기준)
    }

// 펼친 시간표 칸: 새로 등록('시간표 등록' 버튼 아래) / 저장된 시간표 보기 · 고치기(그 카드 아래)
type Builder = { mode: 'new' } | { mode: 'edit'; timetable: Timetable }

/** "2026-11-24" → "11/24" */
function shortDate(key: string): string {
  const d = parseDateKey(key)
  return d ? `${d.getMonth() + 1}/${d.getDate()}` : key
}

/** 오늘 기준 시간표 상태 */
function timetableStatus(t: Timetable, today: string): { label: string; cls: string } {
  if (t.ends_on < today) return { label: '지남', cls: 'is-past' }
  if (t.starts_on > today) return { label: '예정', cls: 'is-soon' }
  return { label: '진행 중', cls: 'is-now' }
}

// 한글로 시작하는 제목인지 (완성된 글자 가~힣, 자음 · 모음 ㄱ~ㅣ)
const HANGUL_START = /^[가-힣ㄱ-ㆎ]/

/**
 * 곡 제목 정렬: 영어(한글이 아닌 제목) 먼저 → 한글 가나다순
 * - 같은 무리 안에서는 대소문자를 가리지 않고, 숫자는 크기대로 (2 < 10)
 * - 'ko' 정렬만 쓰면 한글이 영어보다 앞에 와서, 무리를 먼저 나눠요
 */
function compareTitle(a: string, b: string): number {
  const ka = HANGUL_START.test(a.trim()) ? 1 : 0
  const kb = HANGUL_START.test(b.trim()) ? 1 : 0
  if (ka !== kb) return ka - kb
  return a.localeCompare(b, ka ? 'ko' : 'en', { sensitivity: 'base', numeric: true })
}

// 공연 토글 하나 (또는 맨 아래 "미분류")
interface SongGroup {
  key: string // "show-3" / "none"
  name: string
  show: Show | null // 미분류면 null
}

// 곡 + 참여자 (곡 칩 · 곡 상세 · 곡 수정 시트에서 같이 써요)
type SongWithPeople = Song & { people: SongPerson[] }

// 곡 탭: [곡 등록 | 공연 등록] 버튼 + 공연별 토글 안에 곡 칩(누르면 인원·멤버) / [시간표 등록] + 시간표 목록
// (버튼 이름은 모두 '등록'으로 맞춰요. 연습 등록 · "연습 N건 등록하기"와 같은 말)
// (부원 목록은 곡 멤버 이름을 보여주는 데 써요)
// 등록 · 수정 · 삭제는 회장단 · 관리자만. 다른 부원(과 로그인 전)은 버튼 없이 보기만 해요.
interface Props {
  member: Member | null // 로그인한 부원 (로그인 전이면 null)
  target?: Exclude<DatabaseTarget, { kind: 'reservation' }>
  desktop: boolean // 데스크톱 레이아웃: 시간표가 팝업 대신 곡 탭 안에 펼쳐져요
}

export function DataPage({ member, target, desktop }: Props) {
  const canManage = canManageSongTab(member) // 회장단 · 관리자: 등록 · 수정 · 삭제 버튼이 보여요
  // 펼친 곡 칩 (한 번에 하나). 한 곡이 여러 공연에 있을 수 있어서 "토글 키:곡 번호"로 구분
  const [openSongKey, setOpenSongKey] = useState<string | null>(null)
  // 공연 토글을 직접 열고 닫은 기록. 기록이 없는 토글은 접힌 채로 시작
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
  const [showEditor, setEditingShow] = useState<Show | null>() // 곡 넣기 · 편집 시트
  const [editingSong, setEditingSong] = useState<SongWithPeople | null>(null) // 곡 수정 시트 (회장단 · 관리자)
  // 곡 탭 맨 위 두 버튼 중 펼친 것 (한 번에 하나만)
  const [panel, setPanel] = useState<'import' | 'show' | null>(null)
  const [timetableEditor, setBuilder] = useState<Builder | null>() // 펼친 시간표 칸 (한 번에 하나)
  const [builderDirty, setBuilderDirty] = useState(false) // 펼친 시간표 칸에 고친 게 있는지
  const [toast, setToast] = useState<{ id: number; message: string } | null>(null)
  const [load, setLoad] = useState<LoadState>({ status: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)
  const initialShow = target?.kind === 'show' && load.status === 'ready'
    ? load.shows?.find((show) => show.id === target.id)
    : undefined
  const initialTimetable = target?.kind === 'timetable' && load.status === 'ready'
    ? load.timetables.find((timetable) => timetable.id === target.id)
    : undefined
  const editingShow = showEditor === undefined ? initialShow : showEditor
  const builder: Builder | null | undefined = timetableEditor === undefined && initialTimetable
    ? { mode: 'edit', timetable: initialTimetable }
    : timetableEditor

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      fetchMembers(controller.signal),
      fetchSongs(controller.signal),
      fetchSongMembers(controller.signal),
      fetchTimetables(controller.signal).catch(() => [] as Timetable[]),
      // 공연도 부가 정보: 실패하면 null 로 두고 예전처럼 곡만 보여줌
      fetchShows(controller.signal).catch(() => null),
    ])
      .then(([members, songs, songMembers, timetables, shows]) =>
        setLoad({
          status: 'ready',
          members,
          songs,
          songMembers,
          timetables,
          shows,
          loadedAt: Date.now(),
        }),
      )
      .catch((e) => {
        if (!controller.signal.aborted) {
          console.error(e)
          setLoad({ status: 'error' })
        }
      })
    return () => controller.abort()
  }, [reloadKey])

  // 곡별 참여자 (리더가 맨 앞)
  // 곡은 영어 → 한글 가나다순으로 정렬해 둬요. 아래 공연 토글 · 미분류도 이 순서를 그대로 따라가요.
  const songs = useMemo((): SongWithPeople[] => {
    if (load.status !== 'ready') return []
    const memberById = new Map(load.members.map((m) => [m.id, m]))
    const sorted = [...load.songs].sort((a, b) => compareTitle(a.title, b.title))
    return sorted.map((song) => {
      const rows = load.songMembers
        .filter((sm) => sm.song_id === song.id)
        .sort((a, b) => Number(b.leader) - Number(a.leader))
      return {
        ...song,
        people: rows.flatMap((sm) => {
          const m = memberById.get(sm.member_id)
          return m ? [{ ...m, leader: sm.leader }] : []
        }),
      }
    })
  }, [load])

  // 공연 토글 목록: 최근에 만든 공연이 위, 어느 공연에도 없는 곡은 맨 아래 "미분류"
  // 토글 안의 곡 순서는 영어 → 한글 가나다순 (compareTitle)
  const groups = useMemo(() => {
    if (load.status !== 'ready' || load.shows === null) return null
    const shows = [...load.shows].sort((a, b) => b.id - a.id) // 번호가 클수록 최근에 만든 공연
    const inShow = new Set(shows.flatMap((s) => s.song_ids))
    const list: (SongGroup & { songs: typeof songs })[] = shows.map((show) => {
      const ids = new Set(show.song_ids)
      return { key: `show-${show.id}`, name: show.name, show, songs: songs.filter((s) => ids.has(s.id)) }
    })
    const rest = songs.filter((s) => !inShow.has(s.id))
    if (rest.length > 0) list.push({ key: 'none', name: '미분류', show: null, songs: rest })
    return list
  }, [load, songs])

  // 시간표 목록: 들어간 곡 수 + 오늘 기준 상태
  const timetables = useMemo(() => {
    if (load.status !== 'ready') return []
    const today = toDateKey(new Date(load.loadedAt))
    return load.timetables.map((t) => {
      const ids = new Set(t.slots.map((s) => s.song_id))
      return {
        ...t,
        songCount: load.songs.filter((s) => ids.has(s.id)).length, // 같은 곡 블록이 여러 개여도 1곡
        status: timetableStatus(t, today),
      }
    })
  }, [load])

  if (load.status === 'loading') {
    return <div className="data-state">불러오는 중…</div>
  }

  if (load.status === 'error') {
    return (
      <div className="data-state">
        <div className="error-card">
          <strong>데이터를 불러오지 못했어요</strong>
          <p>백엔드 서버와 부원·곡 API 를 확인해 주세요.</p>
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

  // 곡 칩 목록 (누르면 바로 아래에 인원 · 멤버)
  function renderChips(groupKey: string, list: typeof songs) {
    return (
      <div className="song-chips">
        {list.map((song) => {
          const key = `${groupKey}:${song.id}`
          const open = openSongKey === key
          return (
            <Fragment key={song.id}>
              <button
                type="button"
                className={`song-chip${open ? ' is-open' : ''}`}
                aria-expanded={open}
                onClick={() => setOpenSongKey(open ? null : key)}
              >
                {song.title}
              </button>

              {open && (
                <SongDetail
                  song={song}
                  canManage={canManage}
                  onEdit={() => setEditingSong(song)}
                  onDeleted={(title) => {
                    setOpenSongKey(null)
                    reload()
                    setToast({ id: Date.now(), message: `'${title}' 곡을 삭제했어요.` })
                  }}
                />
              )}
            </Fragment>
          )
        })}
      </div>
    )
  }

  const reload = () => setReloadKey((k) => k + 1)

  // 시간표 칸 바꾸기 (열기 · 닫기 · 다른 시간표 열기)
  // 지금 펼친 칸에 고친 게 있으면 사라지기 전에 한 번 물어봐요.
  const switchBuilder = (next: Builder | null) => {
    if (builderDirty && !window.confirm('고치던 시간표 내용이 사라져요. 닫을까요?')) return
    setBuilderDirty(false)
    setBuilder(next)
  }

  // 펼친 시간표 칸 (새로 등록은 버튼 아래, 보기 · 수정은 그 카드 아래에 그려요)
  // 모바일은 같은 자리에서 그려도 전체 화면 팝업으로 떠요. (inline 이 false)
  // key 로 시간표마다 따로 만들어서, 다른 시간표를 열면 처음부터 다시 채워요.
  function renderBuilder(b: Builder) {
    if (load.status !== 'ready') return null
    return (
      <TimetableBuilder
        key={b.mode === 'edit' ? `edit-${b.timetable.id}` : 'new'}
        songs={load.songs}
        timetable={b.mode === 'edit' ? b.timetable : undefined}
        // 다른 부원은 이미 있는 시간표를 보기만 해요. (새로 등록하는 버튼은 아예 안 보임)
        readOnly={!canManage}
        onDirtyChange={setBuilderDirty}
        inline={desktop}
        // 닫기 버튼은 시간표 칸이 이미 확인을 받아서, 여기서는 바로 닫아요
        onClose={() => {
          setBuilderDirty(false)
          setBuilder(null)
        }}
        onSaved={(saved, mode) => {
          setBuilderDirty(false)
          setBuilder(null)
          reload()
          setToast({
            id: Date.now(),
            message: `'${saved.name}' 시간표를 ${mode === 'created' ? '등록' : '수정'}했어요.`,
          })
        }}
        onDeleted={(name) => {
          setBuilderDirty(false)
          setBuilder(null)
          reload()
          setToast({ id: Date.now(), message: `'${name}' 시간표를 삭제했어요.` })
        }}
      />
    )
  }

  // 방금 만들거나 저장한 공연은 펼쳐서 보여줌
  const openShow = (id: number) => setToggled((t) => ({ ...t, [`show-${id}`]: true }))

  // 맨 위 버튼: 누르면 펼치고, 이미 펼쳐져 있으면 접기
  const togglePanel = (next: 'import' | 'show') => setPanel((cur) => (cur === next ? null : next))
  const plusIcon = (
    <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden>
      <path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  )

  return (
    <main className="data songs-page">
      <section className="data-sec">
        <h2>
          곡 <span>{songs.length}곡</span>
        </h2>

        {/* 맨 위: [곡 등록 | 공연 등록] 반씩 한 줄. 누른 쪽 입력칸이 바로 아래에 펼쳐짐
            회장단 · 관리자에게만 보여요 */}
        {canManage && (
          <div className="song-tools">
            <button
              type="button"
              className={`tt-open-btn${panel === 'import' ? ' is-active' : ''}`}
              aria-expanded={panel === 'import'}
              onClick={() => togglePanel('import')}
            >
              {plusIcon}
              곡 등록
            </button>
            <button
              type="button"
              className={`tt-open-btn${panel === 'show' ? ' is-active' : ''}`}
              aria-expanded={panel === 'show'}
              onClick={() => togglePanel('show')}
              disabled={groups === null} // 공연 목록을 못 불러왔으면 등록할 수도 없음
            >
              {plusIcon}
              공연 등록
            </button>
          </div>
        )}

        {canManage && <SongImport open={panel === 'import'} onClose={() => setPanel(null)} onImported={reload} />}
        {canManage && groups && (
          <ShowCreate
            open={panel === 'show'}
            onClose={() => setPanel(null)}
            names={groups.flatMap((g) => (g.show ? [g.show.name] : []))}
            onCreated={(created) => {
              openShow(created.id)
              reload()
              setToast({ id: Date.now(), message: `'${created.name}' 공연을 등록했어요.` })
            }}
          />
        )}
        {groups === null ? (
          // 공연 목록을 못 불러왔을 때: 예전처럼 곡만
          <>
            <p className="show-unavailable">공연 목록을 불러오지 못해서 곡만 보여드려요.</p>
            {renderChips('all', songs)}
          </>
        ) : (
          <div className="show-groups">
            {groups.map((group) => {
              const open = toggled[group.key] ?? false // 직접 연 적 없으면 접힌 채로
              const show = group.show
              return (
                <div key={group.key} className={`show-group${open ? ' is-open' : ''}`}>
                  {/* 제목 줄: [▶ 공연 이름 N곡] ……… [곡 넣기 · 편집]
                      버튼 안에 버튼을 넣을 수 없어서, 펼치기 버튼과 편집 버튼을 나란히 둠 */}
                  <div className="show-head">
                    <button
                      type="button"
                      className="show-toggle"
                      aria-expanded={open}
                      onClick={() => setToggled((t) => ({ ...t, [group.key]: !open }))}
                    >
                      <svg className="show-toggle-arrow" viewBox="0 0 24 24" width="16" height="16" aria-hidden>
                        <path
                          d="M6 9l6 6 6-6"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                      <strong className={show ? undefined : 'is-none'}>{group.name}</strong>
                      <span className="show-toggle-count">{group.songs.length}곡</span>
                    </button>
                    {show && canManage && (
                      <button type="button" className="show-edit-btn" onClick={() => setEditingShow(show)}>
                        곡 넣기 · 편집
                      </button>
                    )}
                  </div>

                  {open && (
                    <div className="show-body">
                      {group.songs.length > 0 ? (
                        renderChips(group.key, group.songs)
                      ) : (
                        <p className="show-empty">
                          {canManage ? '아직 곡이 없어요. 오른쪽 위 버튼으로 곡을 넣어 주세요.' : '아직 곡이 없어요.'}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>

      <section className="data-sec">
        <h2>
          시간표 <span>{timetables.length}개</span>
        </h2>

        {/* 맨 위: [시간표 등록] (곡 등록 · 공연 등록처럼). 누르면 바로 아래에 펼쳐짐
            회장단 · 관리자에게만 보여요 */}
        {canManage && (
          <div className="tt-tools">
            <button
              type="button"
              className={`tt-open-btn${builder?.mode === 'new' ? ' is-active' : ''}`}
              aria-expanded={builder?.mode === 'new'}
              onClick={() => switchBuilder(builder?.mode === 'new' ? null : { mode: 'new' })}
              disabled={songs.length === 0}
            >
              <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden>
                <rect x="3.5" y="5" width="17" height="15" rx="2.5" fill="none" stroke="currentColor" strokeWidth="2" />
                <path
                  d="M3.5 10h17M9 5v15M8 3v3M16 3v3"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
              시간표 등록
            </button>
            {builder?.mode === 'new' && renderBuilder(builder)}
          </div>
        )}

        {/* 시간표 카드: 누르면 그 카드 바로 아래에 시간표가 펼쳐짐 (곡 칩처럼, 한 번에 하나) */}
        {timetables.length > 0 && (
          <ul className="tt-list">
            {timetables.map((t) => {
              const open = builder?.mode === 'edit' && builder.timetable.id === t.id
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    className={`tt-card${open ? ' is-open' : ''}`}
                    aria-expanded={open}
                    onClick={() => switchBuilder(open ? null : { mode: 'edit', timetable: t })}
                  >
                    <span className="tt-card-top">
                      <strong>{t.name}</strong>
                      <em className={`tt-status ${t.status.cls}`}>{t.status.label}</em>
                    </span>
                    <span className="tt-card-period">
                      {shortDate(t.starts_on)} – {shortDate(t.ends_on)} · {t.songCount}곡
                    </span>
                  </button>
                  {open && renderBuilder(builder)}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {canManage && editingShow && load.shows && (
        <ShowSheet
          show={editingShow}
          shows={load.shows}
          songs={load.songs}
          onClose={() => setEditingShow(null)}
          onSaved={(saved) => {
            setEditingShow(null)
            openShow(saved.id)
            reload()
            setToast({ id: Date.now(), message: `'${saved.name}' 공연을 저장했어요.` })
          }}
          onDeleted={(name) => {
            setEditingShow(null)
            reload()
            setToast({ id: Date.now(), message: `'${name}' 공연을 삭제했어요.` })
          }}
        />
      )}

      {canManage && editingSong && load.status === 'ready' && (
        <SongSheet
          song={editingSong}
          members={load.members}
          onClose={() => setEditingSong(null)}
          onSaved={(saved) => {
            setEditingSong(null)
            reload()
            setToast({ id: Date.now(), message: `'${saved.title}' 곡을 수정했어요.` })
          }}
        />
      )}

      {toast && <Toast key={toast.id} kind="success" message={toast.message} onDone={() => setToast(null)} />}
    </main>
  )
}
