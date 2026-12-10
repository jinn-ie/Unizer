import { useState, type FormEvent } from 'react'
import { saveShowEvent } from '../../api'
import { toDateKey } from '../../lib/date'
import type { ShowEvent, ShowEventInput } from '../../types'
import './ShowSchedulePage.css'

const emptyEvent: ShowEventInput = {
  kind: '일반 일정', show_id: null, title: null, starts_at: '', ends_at: null, memo: '',
}

export function EventEditor({ event, day, onSaved, onClose }: {
  event?: ShowEvent; day: Date; onSaved: (event: ShowEvent) => void; onClose: () => void
}) {
  const [form, setForm] = useState<ShowEventInput>(() => event
    ? { ...event, title: event.title || event.kind }
    : { ...emptyEvent, starts_at: `${toDateKey(day)}T18:00` },
  )
  const [startDate, setStartDate] = useState(() => form.starts_at.slice(0, 10))
  const [startTime, setStartTime] = useState(() => form.starts_at.slice(11, 16))
  const [endDate, setEndDate] = useState(() => form.ends_at?.slice(0, 10) ?? '')
  const [endTime, setEndTime] = useState(() => form.ends_at?.slice(11, 16) ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      onSaved(await saveShowEvent({
        ...form,
        starts_at: `${startDate}T${startTime}`,
        ends_at: endDate ? `${endDate}T${endTime}` : null,
      }, event?.id))
    } catch (error) {
      setError(error instanceof Error ? error.message : '일정을 저장하지 못했어요.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="show-schedule-form" onSubmit={submit}>
      <fieldset disabled={busy}>
        <legend>{event ? '일정 수정' : '일정 추가'}</legend>
        <div className="show-schedule-fields">
          <label>일정 이름
            <input required maxLength={100} value={form.title ?? ''}
              onChange={(e) => setForm({ ...form, title: e.target.value || null })} />
          </label>
          <div className="show-schedule-date-time">
            <label>시작 날짜
              <input type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </label>
            <label>종료 날짜 (선택)
              <input type="date" min={startDate} required={!!endTime} value={endDate} onChange={(e) => {
                setEndDate(e.target.value)
                if (!e.target.value) setEndTime('')
                else if (!endTime) setEndTime(startTime)
              }} />
            </label>
          </div>
          <div className="show-schedule-date-time">
            <label>시작 시간
              <input type="text" required placeholder="18:30" pattern="([01][0-9]|2[0-3]):[0-5][0-9]" maxLength={5}
                title="한국 시간, 00:00~23:59" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            </label>
            <label>종료 시간
              <input type="text" required={!!endDate} placeholder="20:00" pattern="([01][0-9]|2[0-3]):[0-5][0-9]" maxLength={5}
                title="한국 시간, 00:00~23:59" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
            </label>
          </div>
          <label>메모
            <input value={form.memo} maxLength={300} onChange={(e) => setForm({ ...form, memo: e.target.value })} />
          </label>
        </div>
        <button type="submit" className="ss-btn-primary">일정 저장</button>
        <button type="button" onClick={onClose}>닫기</button>
      </fieldset>
      {error && <p role="alert" className="form-error">{error}</p>}
    </form>
  )
}
