import { useEffect, useRef, useState, type FormEvent } from 'react'
import { fetchShowEvent, saveShowAttendance, updateDatabaseName } from '../../api'
import { parseDateKey } from '../../lib/date'
import { EventEditor } from '../showSchedule/EventEditor'
import { ATTENDANCE_REASONS, ATTENDANCE_STATUSES } from '../../types'
import type { AttendanceReason, AttendanceStatus, ShowEvent } from '../../types'

export type EditRecord =
  | { category: 'members'; id: number; name: string; gen: number }
  | { category: 'songs' | 'shows'; id: number; name: string }
  | { category: 'events'; id: number; name: string }
  | { category: 'attendance'; id: number; name: string; memberId: number; status: AttendanceStatus; reason: AttendanceReason | null }

function EditEvent({ id, onSaved, onClose }: { id: number; onSaved: () => void; onClose: () => void }) {
  const [event, setEvent] = useState<ShowEvent>()
  const [error, setError] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    fetchShowEvent(id, controller.signal).then(setEvent).catch(() => {
      if (!controller.signal.aborted) setError(true)
    })
    return () => controller.abort()
  }, [id])
  if (error) return <p role="alert">일정 정보를 불러오지 못했어요.</p>
  if (!event) return <p role="status">일정을 불러오는 중이에요.</p>
  const day = parseDateKey(event.starts_at.slice(0, 10))
  if (!day) return <p role="alert">일정 날짜를 읽을 수 없어요.</p>
  return <EventEditor event={event} day={day} onSaved={onSaved} onClose={onClose} />
}

function EditFields({ record, onSaved, onClose }: {
  record: Exclude<EditRecord, { category: 'events' }>; onSaved: () => void; onClose: () => void
}) {
  const [name, setName] = useState(record.name)
  const [gen, setGen] = useState(record.category === 'members' ? String(record.gen) : '')
  const [status, setStatus] = useState<AttendanceStatus>(record.category === 'attendance' ? record.status : '미기록')
  const [reason, setReason] = useState<AttendanceReason | null>(record.category === 'attendance' ? record.reason : null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const needsReason = status === '지각' || status === '결석'

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      if (record.category === 'attendance') {
        await saveShowAttendance(record.id, [{ member_id: record.memberId, status, reason: needsReason ? reason : null }], [])
      } else {
        await updateDatabaseName(record.category, record.id, name.trim(),
          record.category === 'members' ? Number(gen) : undefined)
      }
      onSaved()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '변경 내용을 저장하지 못했어요.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="database-edit-fields" onSubmit={save}>
      {record.category === 'attendance' ? (
        <>
          <label>출석 상태
            <select value={status} disabled={busy} onChange={(event) => {
              const next = event.target.value as AttendanceStatus
              setStatus(next)
              if (next !== '지각' && next !== '결석') setReason(null)
            }}>
              {ATTENDANCE_STATUSES.map((value) => <option key={value}>{value}</option>)}
            </select>
          </label>
          {needsReason && (
            <label>사유
              <select value={reason ?? ''} disabled={busy}
                onChange={(event) => setReason((event.target.value || null) as AttendanceReason | null)}>
                <option value="">사유 선택</option>
                {ATTENDANCE_REASONS.map((value) => <option key={value}>{value}</option>)}
              </select>
            </label>
          )}
        </>
      ) : (
        <>
          {record.category === 'members' && <label>기수
            <input type="number" required min={0} max={999} value={gen} disabled={busy}
              onChange={(event) => setGen(event.target.value)} />
          </label>}
          <label>{record.category === 'songs' ? '곡 이름' : record.category === 'shows' ? '공연 이름' : '이름'}
            <input required maxLength={record.category === 'members' ? 30 : 100} value={name} disabled={busy}
              onChange={(event) => setName(event.target.value)} />
          </label>
        </>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="database-edit-actions">
        <button type="submit" className="ss-btn-primary" disabled={busy}>{busy ? '저장 중…' : '저장'}</button>
        <button type="button" disabled={busy} onClick={onClose}>취소</button>
      </div>
    </form>
  )
}

export function DatabaseEditor({ record, onSaved, onClose }: {
  record: EditRecord; onSaved: () => void; onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])
  return (
    <dialog className="database-editor show-schedule" ref={dialog} aria-labelledby="database-edit-heading"
      onCancel={(event) => { event.preventDefault(); onClose() }}>
      {/* 수정 창: 날짜 보드 팝업과 같은 모양. 입력칸 · 버튼 모양은 '일정' 탭(.show-schedule)과 같이 써요 */}
      <header className="sheet-head">
        <h2 id="database-edit-heading">{record.name} 수정</h2>
        <button type="button" className="sheet-close" aria-label="닫기" onClick={onClose}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
            <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </header>
      {record.category === 'events'
        ? <EditEvent id={record.id} onSaved={onSaved} onClose={onClose} />
        : <EditFields record={record} onSaved={onSaved} onClose={onClose} />}
    </dialog>
  )
}
