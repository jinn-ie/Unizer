import { parseDateKey, toDateKey } from '../../lib/date'
import type { ShowEvent } from '../../types'

export function getSeoulToday() {
  const now = new Date()
  return parseDateKey(now.toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' })) ?? now
}

export function eventsOnDay(events: ShowEvent[], day: Date) {
  const key = toDateKey(day)
  return events.filter((event) => {
    const first = event.starts_at.slice(0, 10)
    const last = event.ends_at?.slice(0, 10) ?? first
    return first <= key && key <= last
  })
}
