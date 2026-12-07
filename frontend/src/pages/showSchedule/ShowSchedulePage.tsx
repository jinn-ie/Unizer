import { useEffect, useRef, useState } from 'react'
import { fetchMembers, fetchShowEvents } from '../../api'
import { canViewGenTimepick } from '../../lib/permissions'
import { formatDayTitle, parseDateKey } from '../../lib/date'
import type { Member, ShowEvent } from '../../types'
import { EventEditor } from './EventEditor'
import { Attendance } from './Attendance'
import { ShowCalendar } from './ShowCalendar'
import { eventsOnDay, getSeoulToday } from './showDates'
import './ShowSchedulePage.css'

function Schedule({ member, members, onLogin }: {
  member: Member | null; members: Member[]; onLogin: () => void
}) {
  const [events, setEvents] = useState<ShowEvent[]>()
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [editor, setEditor] = useState<ShowEvent | 'new' | null>(null)
  const [activeId, setActiveId] = useState<number>()
  const attendancePanel = useRef<HTMLElement>(null)
  const [today] = useState(getSeoulToday)
  const [selected, setSelected] = useState(today)
  const manager = canViewGenTimepick(member)
  useEffect(() => {
    const controller = new AbortController()
    fetchShowEvents(controller.signal).then(setEvents).catch(() => {
      if (!controller.signal.aborted) setError(true)
    })
    return () => controller.abort()
  }, [attempt])

  useEffect(() => {
    if (activeId !== undefined) attendancePanel.current?.scrollIntoView({ block: 'nearest' })
  }, [activeId])

  const visibleEvents = eventsOnDay(events ?? [], selected)
  const activeEvent = visibleEvents.find((event) => event.id === activeId)
  function selectDay(day: Date) {
    setSelected(day)
    setEditor(null)
    setActiveId(undefined)
  }

  return (
    <>
      {error && (
        <p role="alert">일정을 불러오지 못했어요. <button type="button" onClick={() => {
          setError(false)
          setAttempt((count) => count + 1)
        }}>다시 시도</button></p>
      )}
      {!events && !error && <p role="status">일정을 불러오는 중이에요.</p>}
      {events && (
        <div className="show-schedule-layout">
          <ShowCalendar events={events} selected={selected} today={today} onSelect={selectDay} />
          <section className="show-schedule-day" aria-label="선택한 날짜의 일정">
            <div className="show-schedule-day-heading">
              <h3>{formatDayTitle(selected)}</h3>
              {manager && <button type="button" onClick={() => setEditor('new')}>일정 추가</button>}
            </div>
            {manager && editor && (
              <EventEditor key={editor === 'new' ? 'new' : editor.id} day={selected}
                event={editor === 'new' ? undefined : editor} onClose={() => setEditor(null)}
                onSaved={(event) => {
                  setEvents((rows) => [...(rows ?? []).filter((row) => row.id !== event.id), event]
                    .sort((a, b) => a.starts_at.localeCompare(b.starts_at) || a.id - b.id))
                  if (!eventsOnDay([event], selected).length) {
                    selectDay(parseDateKey(event.starts_at.slice(0, 10)) ?? selected)
                  } else {
                    setEditor(null)
                  }
                }} />
            )}
            {visibleEvents.length === 0 && <p>이 날짜에는 등록된 일정이 없어요.</p>}
            {visibleEvents.map((event) => (
              <article className="show-schedule-card" key={event.id}>
                <h3>{event.title || event.kind}</h3>
                <p>{event.starts_at.slice(0, 16).replace('T', ' ')}{event.ends_at && ` ~ ${event.ends_at.slice(0, 16).replace('T', ' ')}`}</p>
                {event.memo && <p>{event.memo}</p>}
                {manager && <button type="button" onClick={() => setEditor(event)}>일정 수정</button>}
                <button type="button" aria-expanded={activeId === event.id} onClick={() => {
                  if (member) setActiveId(activeId === event.id ? undefined : event.id)
                  else onLogin()
                }}>{member ? '출석 확인' : '로그인하고 출석 확인'}</button>
              </article>
            ))}
          </section>
          {activeEvent && member && (
            <section className="show-schedule-attendance-panel" ref={attendancePanel} aria-label="일정 출석">
              <h3>{activeEvent.title || activeEvent.kind} 출석</h3>
              <Attendance key={`${activeEvent.id}-${member.id}`} eventId={activeEvent.id} member={member} members={members} />
            </section>
          )}
        </div>
      )}
    </>
  )
}

export function ShowSchedulePage({ member, onLogin }: { member: Member | null; onLogin: () => void }) {
  const manager = canViewGenTimepick(member)
  const [members, setMembers] = useState<Member[]>()
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!manager) return
    const controller = new AbortController()
    fetchMembers(controller.signal)
      .then(setMembers)
      .catch(() => {
        if (!controller.signal.aborted) setError(true)
      })
    return () => controller.abort()
  }, [manager, attempt])
  return (
    <main className="data show-schedule">
      <h2>UCDC 일정</h2>
      {manager && !members && !error && <p role="status">부원 명단을 불러오는 중이에요.</p>}
      {manager && error && <p role="alert">부원 명단을 불러오지 못했어요. <button type="button" onClick={() => {
        setError(false)
        setAttempt((count) => count + 1)
      }}>다시 시도</button></p>}
      {(!manager || members) && <Schedule member={member} members={members ?? []} onLogin={onLogin} />}
    </main>
  )
}
