import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { fetchGenTimepick, fetchMembers, fetchSongs, fetchTeamTimepick, HttpError } from '../../api'
import type { Member, Reservation, Song, SongMember } from '../../types'
import { addDays, formatMinutes, isSameDay, toDateKey, WEEKDAYS } from '../../lib/date'
import { canViewGenTimepick } from '../../lib/permissions'
import { CAL_DAY_MIN, CAL_SLOT_MIN, CAL_START_MIN, reservationToItem } from '../../lib/schedule'
import { useScrollSync } from '../../lib/useScrollSync'
import { useWeekSwipe } from '../../lib/useWeekSwipe'
import { WeekNav } from '../schedule/WeekNav'
import { isMemberPractice } from './memberPractice'
import {
  cellState,
  dayKey,
  EMPTY_TIMEPICK,
  fromServer,
  isBusy,
  practiceCells,
  setDayCell,
  setWeeklyCell,
  weeklyKey,
} from './timepick'
import type { CellState, Timepick } from './timepick'
import type { SaveScope, SaveState } from './MyPracticePage'
import { TimepickGrid } from './TimepickGrid'
import type { GridBlock, GridCell, GridColumn, GridPaint } from './TimepickGrid'
import './TimepickView.css'

interface Props {
  member: Member // 로그인한 나
  now: Date
  weekStart: Date
  isThisWeek: boolean
  onShiftWeek: (n: number) => void
  onToday: () => void
  reservations: Reservation[] // 모든 연습 (나와 팀원의 유디 연습을 여기서 골라요)
  songMembers: SongMember[]
  myPick: Timepick // 내가 칠한 칸 (MyPracticePage 가 들고 있다가 자동 저장해요)
  onEditPick: (update: (tp: Timepick) => Timepick, scope: SaveScope) => void // 칸 바꾸기 + 저장할 범위
  saveState: SaveState
  onRetrySave: () => void
  onRelogin: () => void // 로그인이 풀렸을 때 다시 로그인
  overlay?: ReactNode // 불러오는 중 · 실패 안내 (MyPracticePage 가 만들어 줘요)
  desktop: boolean // 넓은 화면: '나'는 이 주 표 | 매주 표를 1:1로 나란히 보여줘요 (스위치 없이)
}

// 여럿을 겹쳐 보는 화면: 내가 리더인 곡의 팀 / 내 기수 전체 (회장단 · 관리자만)
type GroupTarget = { kind: 'team'; songId: number } | { kind: 'gen'; gen: number }
// 누구의 타임픽을 보나: 나 / 여럿
type Target = { kind: 'me' } | GroupTarget

/** 불러온 결과가 지금 고른 대상의 것인지 알아보는 이름표 ("team-3", "gen-42") */
function groupKey(t: GroupTarget): string {
  return t.kind === 'team' ? `team-${t.songId}` : `gen-${t.gen}`
}

// 여럿 화면에서 불러온 사람들의 칠한 칸 (대상마다 따로)
type GroupLoad =
  | { key: string; status: 'loading' }
  | { key: string; status: 'error'; message: string }
  | { key: string; status: 'ready'; picks: Map<number, Timepick> } // 부원 번호 → 칠한 칸
// 나를 칠하는 방식: 이 주만(날짜) / 매주(요일)
type Mode = 'day' | 'weekly'

// 나: 칸 상태 → 칸 모양. 가능은 청록, 불가능은 회색 (매주 · 이 날만 구분 없이)
// 유디 연습은 곡명이 들어간 회색 막대를 따로 그려서 칸은 비워 둬요.
const MY_CELL_CLASS: Record<CellState, string | null> = {
  practice: null,
  'day-busy': 'is-busy',
  'day-free': 'is-free', // 매주 불가능인데 이 날만 됨
  weekly: 'is-busy',
  free: 'is-free',
}

/** 이 부원이 멤버로 들어간 곡 번호들 */
function songIdsOf(memberId: number, songMembers: SongMember[]): Set<number> {
  return new Set(songMembers.filter((sm) => sm.member_id === memberId).map((sm) => sm.song_id))
}

// '타임픽' 탭 화면
// - 나: 안 되는 시간을 칠해요. 내 유디 연습은 자동으로 회색(잠김)
// - 곡 팀 (리더만): 팀원 전원을 겹쳐서, 되는 사람이 많을수록 진한 청록 (모두 안 되면 회색)
// - 기수 전체 (회장단 · 관리자만): 곡 팀과 같은 방식으로 내 기수 부원 전원을 겹쳐요
export function TimepickView({
  member,
  now,
  weekStart,
  isThisWeek,
  onShiftWeek,
  onToday,
  reservations,
  songMembers,
  myPick,
  onEditPick,
  saveState,
  onRetrySave,
  onRelogin,
  overlay,
  desktop,
}: Props) {
  const [target, setTarget] = useState<Target>({ kind: 'me' })
  const [mode, setMode] = useState<Mode>('day')
  const [selected, setSelected] = useState<{ col: number; min: number } | null>(null) // 여럿 화면에서 고른 칸
  const [group, setGroup] = useState<GroupLoad | null>(null)

  // 팀 칩 이름(곡명)과 팀원 이름 · 기수를 알아야 해서 곡 · 부원 목록을 따로 불러와요.
  // 실패하면 팀 칩만 안 보이고 '나'는 그대로 쓸 수 있어요.
  const [lists, setLists] = useState<{ songs: Song[]; members: Member[] } | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    Promise.all([fetchSongs(controller.signal), fetchMembers(controller.signal)])
      .then(([songs, members]) => setLists({ songs, members }))
      .catch((e) => {
        if (!controller.signal.aborted) console.error(e)
      })
    return () => controller.abort()
  }, [])

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart])

  // 팀 칩: 내가 리더인 곡만 (리더가 아니면 팀 칩 없이 '나'만)
  const teamSongs = useMemo(() => {
    if (!lists) return []
    const ids = new Set(
      songMembers
        .filter((sm) => sm.member_id === member.id && sm.leader)
        .map((sm) => sm.song_id),
    )
    return lists.songs.filter((s) => ids.has(s.id))
  }, [lists, songMembers, member.id])

  // 기수 칩: 회장단 · 관리자에게만, 내 기수 하나 (예: "42기 전체")
  const showGenChip = canViewGenTimepick(member)

  // ── 나 ──
  const myReservations = useMemo(() => {
    const mySongIds = songIdsOf(member.id, songMembers)
    return reservations.filter((r) => isMemberPractice(r, member, mySongIds))
  }, [reservations, songMembers, member])
  const myPractice = useMemo(() => practiceCells(myReservations), [myReservations])

  // 이 주의 내 유디 연습 → 회색 막대 (잠긴 칸과 딱 맞게 30분 단위로 늘려서 그려요)
  const myBlocks = useMemo(() => {
    const out: GridBlock[] = []
    for (const r of myReservations) {
      const item = reservationToItem(r)
      days.forEach((day, col) => {
        const dayStart = day.getTime()
        const s = Math.max(item.start.getTime(), dayStart)
        const e = Math.min(item.end.getTime(), addDays(day, 1).getTime())
        if (e <= s) return
        const startMin = Math.max(Math.floor((s - dayStart) / 60000 / CAL_SLOT_MIN) * CAL_SLOT_MIN, CAL_START_MIN)
        const endMin = Math.min(Math.ceil((e - dayStart) / 60000 / CAL_SLOT_MIN) * CAL_SLOT_MIN, CAL_DAY_MIN)
        if (endMin <= startMin) return // 표 범위(08:00 전) 밖
        out.push({ key: `${item.key}-${col}`, col, startMin, endMin, title: item.title })
      })
    }
    return out
  }, [myReservations, days])

  // ── 여럿 (곡 팀 · 기수 전체) ──
  // 칩을 고를 때마다 그 사람들의 칠한 칸을 새로 불러와요 (그 사이 바뀐 것까지 보이게)
  useEffect(() => {
    if (target.kind === 'me') return
    const key = groupKey(target)
    const controller = new AbortController()
    const request =
      target.kind === 'team'
        ? fetchTeamTimepick(target.songId, controller.signal)
        : fetchGenTimepick(target.gen, controller.signal)
    request
      .then((list) => {
        const picks = new Map(list.map((t) => [t.member_id, fromServer(t)]))
        setGroup({ key, status: 'ready', picks })
      })
      .catch((e) => {
        if (controller.signal.aborted) return
        console.error(e)
        let message = '타임픽을 불러오지 못했어요'
        if (e instanceof HttpError && e.status === 401) message = '다시 로그인해 주세요'
        else if (e instanceof HttpError && e.status === 403)
          message = target.kind === 'team' ? '이 곡의 리더만 볼 수 있어요' : '회장단만 볼 수 있어요'
        setGroup({ key, status: 'error', message })
      })
    return () => controller.abort()
  }, [target])

  // 겹쳐 볼 사람마다: 유디 연습 칸 + 칠한 칸 (나는 지금 칠하고 있는 값을 바로 써요)
  const groupMembers = useMemo(() => {
    if (target.kind === 'me' || !lists) return []
    if (group?.status !== 'ready' || group.key !== groupKey(target)) return []
    const picks = group.picks

    // 누구를 겹칠까: 곡 팀이면 그 곡 멤버, 기수면 그 기수 부원 전원
    let people: Member[]
    if (target.kind === 'team') {
      const ids = new Set(songMembers.filter((sm) => sm.song_id === target.songId).map((sm) => sm.member_id))
      people = lists.members.filter((m) => ids.has(m.id))
    } else {
      people = lists.members.filter((m) => m.gen === target.gen)
    }

    return people.map((m) => {
      const songIds = songIdsOf(m.id, songMembers)
      const practice = practiceCells(reservations.filter((r) => isMemberPractice(r, m, songIds)))
      const pick = m.id === member.id ? myPick : (picks.get(m.id) ?? EMPTY_TIMEPICK)
      return { member: m, practice, pick }
    })
  }, [target, group, lists, songMembers, reservations, member.id, myPick])

  /** 그 칸에 되는 사람 · 안 되는 사람으로 나누기 (유디 연습 때문에 안 되면 practice = true) */
  const splitPeople = (col: number, min: number) => {
    const free: string[] = []
    const busy: { name: string; practice: boolean }[] = []
    for (const t of groupMembers) {
      const state = cellState(t.pick, t.practice, days[col], min)
      if (isBusy(state)) busy.push({ name: t.member.name, practice: state === 'practice' })
      else free.push(t.member.name)
    }
    return { free, busy }
  }

  // ── 표에 넘길 값 ──
  const isGroup = target.kind !== 'me' // 곡 팀 · 기수 전체
  // 넓은 화면: 화면을 1:1로 나눠요. '나'는 이 주 표 | 매주 표를 둘 다 보여줘서 스위치가 필요 없어요
  const isWeekly = !isGroup && !desktop && mode === 'weekly'

  // 이 주 표 (날짜): '나'와 여럿 화면이 같이 써요
  const dayColumns: GridColumn[] = days.map((d) => ({
    dow: WEEKDAYS[d.getDay()],
    date: d.getDate(),
    isToday: isSameDay(d, now),
  }))
  const dayCellOf = (col: number, min: number): GridCell | null => {
    const cls = MY_CELL_CLASS[cellState(myPick, myPractice, days[col], min)]
    return cls ? { className: cls } : null
  }
  const dayPaint: GridPaint = {
    busyAt: (col, min) => isBusy(cellState(myPick, myPractice, days[col], min)),
    lockedAt: (col, min) => myPractice.has(dayKey(days[col], min)),
    // 저장 범위 = 이 주 (일요일 날짜)
    set: (col, min, busy) => onEditPick((tp) => setDayCell(tp, days[col], min, busy), toDateKey(weekStart)),
  }

  // 매주 표 (요일만, 날짜 없음)
  const weeklyColumns: GridColumn[] = WEEKDAYS.map((dow) => ({ dow, date: null, isToday: false }))
  const weeklyCellOf = (col: number, min: number): GridCell => ({
    className: myPick.weekly.has(weeklyKey(col, min)) ? 'is-busy' : 'is-free',
  })
  const weeklyPaint: GridPaint = {
    busyAt: (col, min) => myPick.weekly.has(weeklyKey(col, min)),
    lockedAt: () => false,
    set: (col, min, busy) => onEditPick((tp) => setWeeklyCell(tp, col, min, busy), 'weekly'),
  }

  // 여럿 화면: 되는 사람이 많을수록 진한 청록. 모두 안 되면 회색
  const groupCellOf = (col: number, min: number): GridCell | null => {
    const total = groupMembers.length
    if (total === 0) return null
    const free = splitPeople(col, min).free.length // 되는 사람 수
    if (free === 0) return { className: 'is-busy' }
    // 모두 되는 칸만 가장 진한 4단계 (리더가 제일 먼저 찾을 칸이라 따로 눈에 띄게)
    // 나머지는 되는 사람 비율로 1~3단계 + 되는 사람 수
    if (free === total) return { className: 'is-lv4' }
    const level = Math.ceil((free / total) * 3)
    return { className: `is-lv${level}`, text: String(free) }
  }

  // 주를 넘기거나 대상을 바꾸면 고른 칸은 지워요
  const shiftWeek = (n: number) => {
    setSelected(null)
    onShiftWeek(n)
  }
  const goToday = () => {
    setSelected(null)
    onToday()
  }
  const pickTarget = (t: Target) => {
    setSelected(null)
    if (t.kind !== 'me') setGroup({ key: groupKey(t), status: 'loading' }) // 불러오는 동안 안내
    setTarget(t)
  }

  // 여럿 화면: 불러오는 중 · 실패 안내 (탭 전체 안내가 있으면 그게 먼저)
  let groupOverlay: ReactNode = null
  if (isGroup && group?.status === 'loading') {
    groupOverlay = <div className="cal-overlay">불러오는 중…</div>
  } else if (isGroup && group?.status === 'error') {
    groupOverlay = (
      <div className="cal-overlay">
        <div className="error-card">
          <strong>{group.message}</strong>
        </div>
      </div>
    )
  }

  // 나: 자동 저장 상태 (아래 안내 줄 밑에 작게)
  let saveLine: ReactNode = null
  if (!isGroup) {
    if (saveState === 'saving') saveLine = <span className="tp-save">저장 중…</span>
    else if (saveState === 'saved') saveLine = <span className="tp-save is-saved">저장했어요</span>
    else if (saveState === 'error')
      saveLine = (
        <span className="tp-save is-error">
          저장하지 못했어요
          <button type="button" onClick={onRetrySave}>
            다시 시도
          </button>
        </span>
      )
    else if (saveState === 'login')
      saveLine = (
        <span className="tp-save is-error">
          로그인이 풀려서 저장하지 못했어요
          <button type="button" onClick={onRelogin}>
            다시 로그인
          </button>
        </span>
      )
  }

  // 좌우로 밀어 주 이동은 여럿 화면에서만 (나는 끌어서 칠하기와 헷갈려서 화살표로만)
  const swipe = useWeekSwipe(shiftWeek)

  // 넓은 화면 '나': 이 주 표와 매주 표를 같이 스크롤해요 (같은 시각끼리 옆에 오게)
  const scrollSync = useScrollSync()

  // 맨 아래: 여럿 화면에서 고른 칸의 사람들을 반으로 나눠서
  // 왼쪽 초록 박스 = 되는 사람, 오른쪽 빨간 박스 = 안 되는 사람 (몇 명인지 제목에)
  // 넓은 화면은 이 목록 대신 오른쪽 칸에 크게 보여줘요 (아래 PeoplePanel)
  const picked = isGroup && selected ? splitPeople(selected.col, selected.min) : null
  let people: ReactNode = null
  if (picked) {
    const { free, busy } = picked
    people = (
      <div className="tp-people">
        <section className="tp-people-box is-free" aria-label="되는 사람">
          <h3>되는 사람 {free.length}명</h3>
          <p>{free.length > 0 ? free.join(', ') : '없어요'}</p>
        </section>
        <section className="tp-people-box is-busy" aria-label="안 되는 사람">
          <h3>안 되는 사람 {busy.length}명</h3>
          <p>
            {busy.length > 0
              ? busy.map((p) => (p.practice ? `${p.name}(연습)` : p.name)).join(', ')
              : '없어요'}
          </p>
        </section>
      </div>
    )
  }

  const genOn = target.kind === 'gen'

  // 볼 수 있는 여럿 화면이 있을 때만: [나] [42기 전체] [곡A] [곡B]
  // 기수 칩은 회장단 · 관리자에게만. 곡이 많아 옆으로 밀려도 잘 보이게 '나' 바로 옆에 둬요
  const chips = (teamSongs.length > 0 || showGenChip) && (
    <div className="tp-chips" role="group" aria-label="누구의 타임픽">
      <button
        type="button"
        className={`tp-chip${!isGroup ? ' is-on' : ''}`}
        aria-pressed={!isGroup}
        onClick={() => pickTarget({ kind: 'me' })}
      >
        나
      </button>
      {showGenChip && (
        <button
          type="button"
          className={`tp-chip${genOn ? ' is-on' : ''}`}
          aria-pressed={genOn}
          onClick={() => pickTarget({ kind: 'gen', gen: member.gen })}
        >
          {member.gen}기 전체
        </button>
      )}
      {teamSongs.map((s) => {
        const on = target.kind === 'team' && target.songId === s.id
        return (
          <button
            key={s.id}
            type="button"
            className={`tp-chip${on ? ' is-on' : ''}`}
            aria-pressed={on}
            onClick={() => pickTarget({ kind: 'team', songId: s.id })}
          >
            {s.title}
          </button>
        )
      })}
    </div>
  )

  // 주 이동 줄 / 매주 제목 (매주 표는 날짜가 없어서 주 이동 대신 제목)
  const weekNav = <WeekNav weekStart={weekStart} isThisWeek={isThisWeek} onShift={shiftWeek} onToday={goToday} />
  const weeklyHead = (
    <div className="tp-weekly-head">
      <strong>매주 반복</strong>
      <span>수업 · 알바 등 반복 일정 | 유디 연습 표시할 필요 X</span>
    </div>
  )

  /** '나'의 색 설명: 가능 / 불가능 (매주 표면 '매주 불가능') */
  const myLegend = (weekly: boolean) => (
    <ul className="legend tp-legend" aria-label="칸 색 설명">
      <li>
        <i className="tp-sw is-free" />
        가능
      </li>
      <li>
        <i className="tp-sw is-busy" />
        {weekly ? '매주 불가능' : '불가능'}
      </li>
      {/* 유디 연습(곡명이 든 회색 막대)은 따로 설명하지 않아요. 회색 = 불가능으로 충분해서 */}
    </ul>
  )

  // 여럿 화면의 색 설명: 모두 안 됨 [회색][옅은 청록 … 진한 청록] 모두 됨
  const groupLegend = (
    <ul className="legend tp-legend" aria-label="칸 색 설명">
      <li className="tp-legend-scale">
        모두 안 됨
        <span className="tp-sw-row" aria-hidden>
          <i className="tp-sw is-busy" />
          <i className="tp-sw is-lv1" />
          <i className="tp-sw is-lv2" />
          <i className="tp-sw is-lv3" />
          <i className="tp-sw is-lv4" />
        </span>
        모두 됨
      </li>
    </ul>
  )

  // 여럿 화면의 표 (보기 전용, 칸을 누르면 그 칸의 사람들을 보여줘요)
  const groupGrid = (
    <TimepickGrid
      columns={dayColumns}
      cellOf={groupCellOf}
      onTapCell={(col, min) => setSelected({ col, min })}
      selected={selected}
    />
  )

  // 넓은 화면: 왼쪽 | 오른쪽 (1:1)
  // - 나: 왼쪽 이 주 표 | 오른쪽 매주 표
  // - 여럿(곡 팀 · 기수 전체): '이 주만' 자리인 왼쪽에만 표, 고른 칸의 사람들은 오른쪽에 크게
  // 두 표 모두 바로 칠할 수 있어서 [이 주만 | 매주] 스위치는 없어요.
  // 두 표는 높이가 같고(CSS 의 subgrid) 위아래 스크롤도 같이 움직여요(scrollSync).
  if (desktop && isGroup) {
    return (
      <>
        {chips && <div className="tp-bar">{chips}</div>}

        <main className="tp-split">
          <section className="tp-pane" aria-label="여럿의 타임픽">
            {weekNav}
            {groupLegend}
            <div className="cal-wrap" {...swipe}>
              {groupGrid}
              {overlay ?? groupOverlay}
            </div>
          </section>

          {/* 오른쪽: 고른 칸의 되는 사람 · 안 되는 사람을 크게 */}
          <PeoplePanel day={selected ? days[selected.col] : null} min={selected?.min ?? 0} picked={picked} />
        </main>
      </>
    )
  }

  if (desktop) {
    return (
      <>
        {chips && <div className="tp-bar">{chips}</div>}

        <main className="tp-split">
          <section className="tp-pane" aria-label="이 주만">
            {weekNav}
            {myLegend(false)}
            <div className="cal-wrap">
              <TimepickGrid
                columns={dayColumns}
                cellOf={dayCellOf}
                blocks={myBlocks}
                paint={dayPaint}
                scrollSync={scrollSync}
              />
              {overlay}
            </div>
          </section>

          <section className="tp-pane" aria-label="매주">
            {weeklyHead}
            {myLegend(true)}
            <div className="cal-wrap">
              <TimepickGrid
                columns={weeklyColumns}
                cellOf={weeklyCellOf}
                paint={weeklyPaint}
                scrollSync={scrollSync}
              />
              {overlay}
            </div>
          </section>
        </main>

        {saveLine && <p className="week-summary tp-summary">{saveLine}</p>}
      </>
    )
  }

  return (
    <>
      <div className="tp-bar">
        {chips}

        {/* 나를 칠할 때만: 이 주만(날짜) / 매주(요일) */}
        {!isGroup && (
          <div className="tp-mode" role="group" aria-label="칠하는 방식">
            <button
              type="button"
              className={mode === 'day' ? 'is-on' : undefined}
              aria-pressed={mode === 'day'}
              onClick={() => setMode('day')}
            >
              이 주만
            </button>
            <button
              type="button"
              className={mode === 'weekly' ? 'is-on' : undefined}
              aria-pressed={mode === 'weekly'}
              onClick={() => setMode('weekly')}
            >
              매주
            </button>
          </div>
        )}
      </div>

      {isWeekly ? weeklyHead : weekNav}

      {isGroup ? groupLegend : myLegend(isWeekly)}

      <main className="cal-wrap" {...(isGroup ? swipe : {})}>
        {isGroup ? (
          groupGrid
        ) : (
          <TimepickGrid
            columns={isWeekly ? weeklyColumns : dayColumns}
            cellOf={isWeekly ? weeklyCellOf : dayCellOf}
            blocks={isWeekly ? [] : myBlocks}
            paint={isWeekly ? weeklyPaint : dayPaint}
          />
        )}
        {overlay ?? groupOverlay}
      </main>

      {/* 여럿 화면: 칸을 골랐을 때만 되는 / 안 되는 사람 */}
      {people}

      {/* 나: 자동 저장 상태가 있을 때만 */}
      {saveLine && <p className="week-summary tp-summary">{saveLine}</p>}
    </>
  )
}

interface PeoplePanelProps {
  day: Date | null // 고른 칸의 날짜 (아직 안 골랐으면 null)
  min: number // 고른 칸의 시작 시각 (0시부터 몇 분)
  picked: { free: string[]; busy: { name: string; practice: boolean }[] } | null
}

// 넓은 화면 여럿 화면의 오른쪽 칸: 고른 칸에 되는 사람 | 안 되는 사람을 크게 보여줘요.
// 맨 위 줄(시각)은 왼쪽의 주 이동 줄과, 박스는 왼쪽의 색 설명 ~ 표 아래 끝과 높이를 맞춰요. (CSS)
function PeoplePanel({ day, min, picked }: PeoplePanelProps) {
  return (
    <section className="tp-pane tp-people-pane" aria-label="고른 칸의 사람들">
      <div className="tp-people-head">
        {day ? (
          <strong>
            {day.getMonth() + 1}/{day.getDate()} ({WEEKDAYS[day.getDay()]}) {formatMinutes(min)} –{' '}
            {formatMinutes(min + CAL_SLOT_MIN)}
          </strong>
        ) : (
          <span>표에서 칸을 눌러 보세요</span>
        )}
      </div>

      {picked ? (
        <div className="tp-people is-large">
          <section className="tp-people-box is-free" aria-label="되는 사람">
            <h3>되는 사람 {picked.free.length}명</h3>
            {picked.free.length > 0 ? (
              <ul className="tp-names">
                {picked.free.map((name, i) => (
                  <li key={i}>{name}</li>
                ))}
              </ul>
            ) : (
              <p className="tp-names-empty">없어요</p>
            )}
          </section>
          <section className="tp-people-box is-busy" aria-label="안 되는 사람">
            <h3>안 되는 사람 {picked.busy.length}명</h3>
            {picked.busy.length > 0 ? (
              <ul className="tp-names">
                {picked.busy.map((p, i) => (
                  <li key={i}>
                    {p.name}
                    {/* 유디 연습 때문에 안 되는 사람은 작게 표시 */}
                    {p.practice && <small>연습</small>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="tp-names-empty">없어요</p>
            )}
          </section>
        </div>
      ) : (
        <div className="tp-people-empty">
          칸을 누르면 그 시간에 되는 사람 · 안 되는 사람이 여기에 보여요
        </div>
      )}
    </section>
  )
}
