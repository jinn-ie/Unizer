import { useEffect, useState } from 'react'
import { fetchShowAttendance, saveShowAttendance } from '../../api'
import { canViewGenTimepick } from '../../lib/permissions'
import { ATTENDANCE_REASONS, ATTENDANCE_STATUSES } from '../../types'
import type { AttendanceReason, AttendanceStatus, Member, ShowAttendance } from '../../types'

type AttendanceMark = Pick<ShowAttendance, 'status' | 'reason'>

export function Attendance({ eventId, member, members }: { eventId: number; member: Member; members: Member[] }) {
  const manager = canViewGenTimepick(member)
  const [records, setRecords] = useState<Record<number, AttendanceMark>>()
  const [changes, setChanges] = useState<Record<number, AttendanceMark | null>>({})
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [query, setQuery] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    fetchShowAttendance(eventId, controller.signal)
      .then((rows) => setRecords(Object.fromEntries(rows.map((row) => [
        row.member_id, { status: row.status, reason: row.reason ?? null },
      ]))))
      .catch(() => {
        if (!controller.signal.aborted) setMessage('출석 기록을 불러오지 못했어요.')
      })
    return () => controller.abort()
  }, [eventId, attempt])

  function changeStatus(id: number, status: AttendanceStatus | null, reason: AttendanceReason | null = null) {
    setChanges((current) => {
      const next = { ...current }
      const original = records?.[id]
      if (status === (original?.status ?? null) && reason === (original?.reason ?? null)) delete next[id]
      else next[id] = status === null ? null : { status, reason }
      return next
    })
    setMessage('')
  }

  async function save() {
    setBusy(true)
    setMessage('')
    const nextRecords = { ...records }
    const updates = []
    const removals = []
    for (const [id, mark] of Object.entries(changes)) {
      const memberId = Number(id)
      if (mark === null) {
        removals.push(memberId)
        delete nextRecords[memberId]
      } else {
        updates.push({ member_id: memberId, ...mark })
        nextRecords[memberId] = mark
      }
    }
    try {
      await saveShowAttendance(eventId, updates, removals)
      setRecords(nextRecords)
      setChanges({})
      setMessage('출석 대상과 기록을 저장했어요.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '출석을 저장하지 못했어요.')
    } finally {
      setBusy(false)
    }
  }

  if (!records) return message ? (
    <p role="alert">{message} <button type="button" className="retry-btn" onClick={() => {
      setMessage('')
      setAttempt((count) => count + 1)
    }}>다시 시도</button></p>
  ) : <p role="status">출석을 불러오는 중이에요.</p>
  if (!manager) {
    const own = records[member.id]
    return <p>내 출석 · {own?.status ?? '대상 아님'}{own?.reason && ` (${own.reason})`}</p>
  }

  const markFor = (id: number) => id in changes ? changes[id] : records[id] ?? null
  const statusFor = (id: number) => markFor(id)?.status ?? null
  const canChangeTarget = (id: number) => records[id] === undefined || records[id].status === '미기록'
  const targets = members.filter((person) => statusFor(person.id) !== null)
  const groups = new Map<number, Member[]>()
  for (const person of [...members].sort((a, b) => a.gen - b.gen || a.name.localeCompare(b.name, 'ko'))) {
    const group = groups.get(person.gen) ?? []
    group.push(person)
    groups.set(person.gen, group)
  }

  return (
    <div className="show-schedule-attendance">
      <details className="attendance-roster">
        <summary>출석 대상 선택 · {targets.length}명</summary>
        <label>기수·이름 검색 <input value={query} onChange={(e) => setQuery(e.target.value)} /></label>
        <p>이름을 체크하면 출석 대상에 들어가요. 기록이 있는 부원은 미기록으로 저장한 뒤 제외할 수 있어요.</p>
        {[...groups].map(([gen, group]) => {
          const people = group.filter((person) => `${gen}기 ${person.name}`.includes(query.trim()))
          if (!people.length) return null
          const toggleable = people.filter((person) => canChangeTarget(person.id))
          const allSelected = toggleable.every((person) => statusFor(person.id) !== null)
          return (
            <div key={gen} className="attendance-generation">
              <strong>{gen}기</strong>
              <div className="attendance-generation-people">
                <button type="button" disabled={busy || !toggleable.length}
                  onClick={() => toggleable.filter((person) => allSelected || statusFor(person.id) === null)
                    .forEach((person) => changeStatus(person.id, allSelected ? null : '미기록'))}>
                  {query.trim() ? '검색 결과' : '기수 전체'} {allSelected ? '취소' : '선택'}
                </button>
                {people.map((person) => (
                  <label key={person.id} className="attendance-chip">
                    <input type="checkbox" checked={statusFor(person.id) !== null}
                      disabled={busy || !canChangeTarget(person.id)}
                      onChange={(e) => changeStatus(person.id, e.target.checked ? '미기록' : null)} />
                    {person.name}
                  </label>
                ))}
              </div>
            </div>
          )
        })}
      </details>
      <h4>출석 체크 · {targets.filter((person) => statusFor(person.id) === '출석').length}/{targets.length}명</h4>
      {targets.length === 0 && <p>출석 대상을 먼저 선택해 주세요.</p>}
      <div className="attendance-checklist-columns">
        {[...groups].map(([gen, people]) => {
          const selected = people.filter((person) => statusFor(person.id) !== null)
          if (!selected.length) return null
          const allPresent = selected.every((person) => statusFor(person.id) === '출석')
          const bulkLabel = allPresent ? '전체 취소' : '전체 출석'
          return (
            <div key={gen} className="attendance-generation attendance-checklist">
              <div className="attendance-checklist-heading">
                <strong>{gen}기</strong>
                <button type="button" aria-label={`${gen}기 ${bulkLabel}`} disabled={busy}
                  onClick={() => selected.forEach((person) => changeStatus(person.id, allPresent ? '미기록' : '출석'))}>
                  {bulkLabel}
                </button>
              </div>
              <div className="attendance-generation-people">
                {selected.map((person) => {
                  const mark = markFor(person.id)
                  const status = mark?.status ?? '미기록'
                  return (
                    <div key={person.id} className="attendance-chip">
                      <label>
                        <input type="checkbox" checked={status === '출석'} disabled={busy}
                          onChange={(e) => changeStatus(person.id, e.target.checked ? '출석' : '미기록')} />
                        {person.name}
                      </label>
                      <select aria-label={`${gen}기 ${person.name} 출석 상태`} value={status} disabled={busy}
                        onChange={(e) => {
                          const nextStatus = e.target.value as AttendanceStatus
                          const reason = nextStatus === '지각' || nextStatus === '결석' ? mark?.reason : null
                          changeStatus(person.id, nextStatus, reason ?? null)
                        }}>
                        {ATTENDANCE_STATUSES.map((value) => <option key={value}>{value}</option>)}
                      </select>
                      {(status === '지각' || status === '결석') && (
                        <select aria-label={`${gen}기 ${person.name} ${status} 사유`} value={mark?.reason ?? ''} disabled={busy}
                          onChange={(e) => changeStatus(person.id, status, (e.target.value || null) as AttendanceReason | null)}>
                          <option value="">사유 선택</option>
                          {ATTENDANCE_REASONS.map((reason) => <option key={reason}>{reason}</option>)}
                        </select>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
      <button type="button" className="ss-btn-primary" disabled={busy || !Object.keys(changes).length} onClick={save}>출석 저장</button>
      {message && <p role="status">{message}</p>}
    </div>
  )
}
