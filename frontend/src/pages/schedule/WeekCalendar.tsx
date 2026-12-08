import { useLayoutEffect, useMemo, useRef } from 'react'
import type { CSSProperties } from 'react'
import type { ScheduleItem } from '../../types'
import { SPACES, SPACE_INDEX } from '../../lib/spaces'
import {
  addDays,
  formatMinutes,
  isSameDay,
  WEEKDAYS,
} from '../../lib/date'
import {
  CAL_DAY_MIN as DAY_MIN,
  CAL_DEFAULT_BOTTOM_MIN as DEFAULT_BOTTOM_MIN,
  CAL_SLOT_MIN as SLOT_MIN,
  CAL_START_MIN as BASE_START_MIN,
} from '../../lib/schedule'
import './WeekCalendar.css'

// 시간 범위(08:00~24:00)는 lib/schedule.ts 에서 타임픽 표와 같이 써요.
// 칸 높이는 고정이에요. 화면(달력 영역)이 넓어지면 칸이 커지는 대신 위쪽 시간이 더 보여요.
const ROW_PX = 24 // 30분 한 칸 높이 (타임픽 표와 같아요)

interface Segment {
  item: ScheduleItem
  dayIndex: number
  startMin: number // 그 날 0시 기준 분
  endMin: number
  space: number // 공간 번호 (SPACES 순서) → 색
  lane: number // 날짜 칸 안에서 몇 번째 세로줄인지 (0부터)
  lanes: number // 세로줄이 몇 개로 나뉘는지
}

interface Props {
  weekStart: Date
  items: ScheduleItem[]
  now: Date
  onSelectDay: (day: Date, focusKey?: string) => void
  selectedDay?: Date // 지금 옆 보드에 보이는 날 (데스크톱에서만 표시)
  // spaces: 날짜 칸을 공간 수만큼 세로줄로 나눔 ('연습 공간', 기본값)
  // single: 날짜마다 한 칸, 색으로 공간 구분 + 막대 안에 곡명 · 공간 (데스크톱)
  layout?: 'spaces' | 'single'
}

/** 한 칸 모드: 겹치는 연습끼리만 칸을 나눠 나란히 놓음 (안 겹치면 칸 전체 폭) */
function packColumns(segments: Segment[]): void {
  for (let d = 0; d < 7; d++) {
    const daySegs = segments.filter((s) => s.dayIndex === d).sort((a, b) => a.startMin - b.startMin)
    let group: Segment[] = [] // 시간이 이어서 겹치는 연습 묶음
    let colEnds: number[] = [] // 묶음 안에서 각 세로줄이 언제 비는지
    let groupEnd = 0
    const closeGroup = () => {
      for (const s of group) s.lanes = colEnds.length
      group = []
      colEnds = []
    }
    for (const s of daySegs) {
      if (group.length > 0 && s.startMin >= groupEnd) closeGroup() // 앞 묶음과 안 겹치면 새 묶음
      // 이미 비어 있는 세로줄이 있으면 거기에, 없으면 새 줄
      let col = colEnds.findIndex((end) => end <= s.startMin)
      if (col === -1) {
        col = colEnds.length
        colEnds.push(s.endMin)
      } else {
        colEnds[col] = s.endMin
      }
      s.lane = col
      group.push(s)
      groupEnd = group.length === 1 ? s.endMin : Math.max(groupEnd, s.endMin)
    }
    closeGroup()
  }
}

export function WeekCalendar({ weekStart, items, now, onSelectDay, selectedDay, layout = 'spaces' }: Props) {
  const single = layout === 'single'
  const days = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart],
  )

  // 예약을 날짜별 조각으로 자르기 (자정을 넘는 예약도 날마다 나눠서 그림)
  const segments = useMemo(() => {
    const out: Segment[] = []
    for (const item of items) {
      const space = SPACE_INDEX.get(item.space)
      if (space === undefined) continue
      const start = item.start.getTime()
      const end = item.end.getTime()
      days.forEach((day, dayIndex) => {
        const dayStart = day.getTime()
        const dayEnd = addDays(day, 1).getTime()
        const s = Math.max(start, dayStart)
        const e = Math.min(end, dayEnd)
        if (e <= s) return
        out.push({
          item,
          dayIndex,
          startMin: (s - dayStart) / 60000,
          endMin: (e - dayStart) / 60000,
          space,
          lane: space, // 공간 줄 모드: 공간 번호 = 세로줄
          lanes: SPACES.length,
        })
      })
    }
    if (single) packColumns(out)
    return out
  }, [items, days, single])

  // 기본 08:00 부터. 그보다 이른 예약이 있는 주는 그 시각(정시)까지 확장
  const gridStartMin = useMemo(() => {
    const earliest = Math.min(BASE_START_MIN, ...segments.map((s) => s.startMin))
    return Math.floor(earliest / 60) * 60
  }, [segments])
  const totalRows = (DAY_MIN - gridStartMin) / SLOT_MIN

  // ── 스크롤: 처음엔 23:00 이 화면 맨 아래에 오게 ──
  // 달력 영역 높이가 바뀌면(안내를 펼치고 접는 등) 아래 끝은 그대로 두고 위쪽이 늘거나 줄어요.
  const scrollRef = useRef<HTMLDivElement>(null)
  const gridStartRef = useRef(gridStartMin)

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    // 23:00 의 위치 - 보이는 높이 = 23:00 이 바닥에 오는 스크롤 위치 (0 보다 작으면 브라우저가 0 으로 맞춰요)
    const bottomY = ((DEFAULT_BOTTOM_MIN - gridStartRef.current) / SLOT_MIN) * ROW_PX
    el.scrollTop = bottomY - el.clientHeight
    let prevHeight = el.clientHeight
    const ro = new ResizeObserver(() => {
      // 영역이 커진 만큼 위로 올려야 아래 끝이 그대로 있어요 (작아지면 반대로)
      el.scrollTop -= el.clientHeight - prevHeight
      prevHeight = el.clientHeight
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // 주를 바꿔서 시작 시각이 달라져도 보던 시각이 그대로 보이게
  useLayoutEffect(() => {
    const el = scrollRef.current
    const prevStart = gridStartRef.current
    gridStartRef.current = gridStartMin
    if (!el || prevStart === gridStartMin) return
    el.scrollTop += ((prevStart - gridStartMin) / SLOT_MIN) * ROW_PX
  }, [gridStartMin])

  const toY = (min: number) => ((min - gridStartMin) / SLOT_MIN) * ROW_PX
  const bodyHeight = totalRows * ROW_PX

  const hourMarks: number[] = []
  for (let m = gridStartMin; m < DAY_MIN; m += 60) hourMarks.push(m)

  const nowMin = now.getHours() * 60 + now.getMinutes()

  return (
    // --spaces: 날짜 칸을 몇 줄로 나눌지 (공간 수). CSS 가 이 값으로 줄 너비를 계산해요
    <div className={`cal${single ? ' is-single' : ''}`} style={{ '--spaces': SPACES.length } as CSSProperties}>
      <div className="cal-head">
        <div className="cal-corner" />
        {days.map((d, i) => {
          const isToday = isSameDay(d, now)
          const isSelected = selectedDay != null && isSameDay(d, selectedDay)
          return (
            <button
              key={i}
              type="button"
              className={`cal-day-head${isToday ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}`}
              aria-pressed={selectedDay ? isSelected : undefined}
              onClick={() => onSelectDay(d)}
            >
              <span className="cal-dow">{WEEKDAYS[i]}</span>
              <span className="cal-date">{d.getDate()}</span>
              {/* 공간 줄 모드에서만: 날짜 아래 공간 색 줄 */}
              {!single && (
                <span className="cal-lane-key" aria-hidden>
                  {SPACES.map((s) => (
                    <i key={s.key} style={{ background: s.color }} />
                  ))}
                </span>
              )}
            </button>
          )
        })}
      </div>

      <div className="cal-scroll" ref={scrollRef}>
        <div className="cal-body" style={{ height: bodyHeight }}>
          <div className="cal-times" aria-hidden>
            {hourMarks.map((m) => (
              <span key={m} className="cal-time" style={{ top: toY(m) }}>
                {formatMinutes(m)}
              </span>
            ))}
          </div>

          {/* 가로 격자선: 예약 막대와 같은 계산(toY)으로 그려서 어긋나지 않게 */}
          <div className="cal-lines" aria-hidden>
            {Array.from({ length: totalRows }, (_, k) => (
              <i
                key={k}
                className={(gridStartMin + k * SLOT_MIN) % 60 === 0 ? 'is-hour' : undefined}
                style={{ top: k * ROW_PX }}
              />
            ))}
          </div>

          {days.map((d, i) => {
            const isToday = isSameDay(d, now)
            const isSelected = selectedDay != null && isSameDay(d, selectedDay)
            return (
              <div
                key={i}
                className={`cal-day${isToday ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}`}
                onClick={() => onSelectDay(d)}
              >
                {/* 공간 줄 모드: 날짜 칸 양옆에 여백(--gut)을 두고, 그 안을 공간 수만큼 나눔 (줄 사이 선 = 공간 수 - 1개) */}
                {!single &&
                  Array.from({ length: SPACES.length - 1 }, (_, k) => k + 1).map((n) => (
                    <i key={n} className="cal-lane-line" style={{ '--lane': n } as CSSProperties} />
                  ))}

                {segments
                  .filter((s) => s.dayIndex === i)
                  .map((s) => (
                    <button
                      key={`${s.item.key}-${i}`}
                      type="button"
                      className="cal-block"
                      aria-label={`${s.item.title} ${s.item.space}`}
                      title={single ? `${s.item.title} · ${SPACES[s.space].label}` : undefined}
                      style={
                        {
                          top: toY(s.startMin) + 1,
                          height: Math.max(toY(s.endMin) - toY(s.startMin) - 2, 4),
                          '--lane': s.lane,
                          '--lanes': s.lanes,
                          '--c': SPACES[s.space].color,
                        } as CSSProperties
                      }
                      onClick={(e) => {
                        e.stopPropagation()
                        onSelectDay(d, s.item.key)
                      }}
                    >
                      {/* 한 칸 모드: 막대 안에 곡명 · 공간 (막대가 짧으면 공간 줄부터 잘림) */}
                      {single && (
                        <>
                          <span className="cal-block-title">{s.item.title}</span>
                          <span className="cal-block-space">{SPACES[s.space].label}</span>
                        </>
                      )}
                    </button>
                  ))}

                {isToday && nowMin >= gridStartMin && (
                  <div className="cal-now" style={{ top: toY(nowMin) }} aria-hidden />
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
