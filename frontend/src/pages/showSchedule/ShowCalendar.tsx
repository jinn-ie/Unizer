import { addDays, startOfWeek, toDateKey, WEEKDAYS } from '../../lib/date'
import type { ShowEvent } from '../../types'
import { eventsOnDay } from './showDates'

export function ShowCalendar({ events, selected, today, onSelect }: {
  events: ShowEvent[]; selected: Date; today: Date; onSelect: (day: Date) => void
}) {
  const year = selected.getFullYear()
  const month = selected.getMonth()
  const first = new Date(year, month, 1)
  const firstCell = startOfWeek(first)
  const lastDay = new Date(year, month + 1, 0).getDate()
  const cellCount = Math.ceil((first.getDay() + lastDay) / 7) * 7
  const activeKey = toDateKey(selected)
  const todayKey = toDateKey(today)

  return (
    <section className="show-calendar" aria-label="UCDC 월간 일정">
      <div className="show-calendar-heading">
        <h3 aria-live="polite">{year}년 {month + 1}월</h3>
        <nav aria-label="UCDC 일정 월 이동">
          <button type="button" aria-label="이전 달" onClick={() => onSelect(new Date(year, month - 1, 1))}>‹</button>
          <button type="button" onClick={() => onSelect(today)}>오늘</button>
          <button type="button" aria-label="다음 달" onClick={() => onSelect(new Date(year, month + 1, 1))}>›</button>
        </nav>
      </div>
      <div className="show-calendar-grid">
        {WEEKDAYS.map((day) => <span key={day} className="show-calendar-weekday">{day}</span>)}
        {Array.from({ length: cellCount }, (_, index) => {
          const day = addDays(firstCell, index)
          const key = toDateKey(day)
          const items = eventsOnDay(events, day)
          return (
            <button key={key} type="button"
              className={`show-calendar-day${day.getMonth() !== month ? ' is-outside' : ''}`}
              aria-label={`${day.getMonth() + 1}월 ${day.getDate()}일, 일정 ${items.length}개`}
              aria-pressed={key === activeKey}
              aria-current={key === todayKey ? 'date' : undefined}
              onClick={() => onSelect(day)}
            >
              <span className="show-calendar-number">{day.getDate()}</span>
              {items.slice(0, 2).map((event) => (
                <span key={event.id} className={`show-calendar-event${event.ends_at &&
                    event.starts_at.slice(0, 10) !== event.ends_at.slice(0, 10) ? ' is-period' : ''}`}>
                  {event.title || event.kind}
                </span>
              ))}
              {items.length > 2 && <span className="show-calendar-more">+{items.length - 2}개</span>}
            </button>
          )
        })}
      </div>
    </section>
  )
}
