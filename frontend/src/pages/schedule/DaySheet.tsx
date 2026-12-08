import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { Member, Note, Reservation, ScheduleItem } from '../../types'
import { spaceInfo, SPACE_INDEX } from '../../lib/spaces'
import { canChange as canChangeItem } from '../../lib/permissions'
import {
  addDays,
  formatCreated,
  formatDayTitle,
  formatStamp,
  formatTime,
} from '../../lib/date'
import { deleteReservation } from '../../api'
import { PracticeBox } from './PracticeBox'
import { NoteForm, NoteList } from './NoteList'
import './DaySheet.css'

interface Props {
  day: Date
  focusKey?: string
  initialEditKey?: string
  items: ScheduleItem[]
  notes: Note[] // 이 날의 메모
  member: Member | null // 로그인한 부원 (로그인 전이면 null)
  onLogin: () => void // 로그인 화면으로 가기
  onClose: () => void
  // true: 팝업 대신 캘린더 옆에 늘 붙어 있는 보드로 보여줘요 (데스크톱)
  panel?: boolean
  onChanged: (focusKey?: string) => void // 추가/수정/삭제 후 다시 불러오기
}

/** 등록한 사람 이름. 등록자가 없으면 시간표로 만든 일정(기본기 등)은 '시간표', 예전 일정은 없음(null) */
function creatorLabel(r: Reservation): string | null {
  if (r.created_by_name) return r.created_by_name
  if (r.slot_id != null) return '시간표'
  return null
}

export function DaySheet({ day, focusKey, initialEditKey, items, notes, member, onLogin, onClose, onChanged, panel = false }: Props) {
  const focusRef = useRef<HTMLLIElement>(null)
  const [activeKey, setActiveKey] = useState<string | null>(null) // 수정/삭제 버튼이 열린 연습
  const [editKey, setEditKey] = useState<string | null>(initialEditKey ?? null) // 입력창으로 바뀐 연습
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const toggleActive = (key: string) => {
    setActiveKey((k) => (k === key ? null : key))
    setConfirmDelete(false)
    setActionError(null)
  }

  const remove = async (id: number) => {
    setBusy(true)
    setActionError(null)
    try {
      await deleteReservation(id)
      setActiveKey(null)
      setConfirmDelete(false)
      onChanged()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '삭제하지 못했어요.')
    } finally {
      setBusy(false)
    }
  }

  const dayItems = useMemo(() => {
    const dayStart = day.getTime()
    const dayEnd = addDays(day, 1).getTime()
    return items
      .filter((it) => it.start.getTime() < dayEnd && it.end.getTime() > dayStart)
      // 공간 순서(동방 → 바깥거울 → 대회의실1 → 대회의실2 → 아라), 같은 공간 안에서는 시간순
      .sort(
        (a, b) =>
          (SPACE_INDEX.get(a.space) ?? 9) - (SPACE_INDEX.get(b.space) ?? 9) ||
          a.start.getTime() - b.start.getTime(),
      )
  }, [day, items])

  useEffect(() => {
    // Esc: 수정 중이면 수정 취소, 아니면 닫기 (옆에 붙은 보드는 닫는 게 없어요)
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (editKey) setEditKey(null)
      else if (!panel) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editKey, onClose, panel])

  useEffect(() => {
    focusRef.current?.scrollIntoView({ block: 'nearest' })
  }, [focusKey, dayItems])

  // 보드 내용. 팝업(모바일)과 옆 보드(데스크톱)가 같이 써요
  const board = (
    <section className={`sheet${panel ? ' is-panel' : ''}`} aria-label={panel ? formatDayTitle(day) : undefined}>
      {!panel && <div className="sheet-handle" aria-hidden />}
      <header className="sheet-head">
        <h2>{formatDayTitle(day)}</h2>
        <span className="sheet-count">{dayItems.length}건</span>
        {!panel && (
          <button type="button" className="sheet-close" onClick={onClose} aria-label="닫기">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        )}
      </header>

      {dayItems.length === 0 ? (
        <p className="sheet-empty">이 날은 연습이 없어요</p>
      ) : (
        <ul className="sheet-list">
          {dayItems.map((it, idx) => {
            const space = spaceInfo(it.space)
            // 앞 연습과 공간이 다르면 위에 구분선
            const newSpace = idx > 0 && dayItems[idx - 1].space !== it.space
            const focused = it.key === focusKey
            const r = it.reservation
            const active = it.key === activeKey
            const canChange = canChangeItem(member, r) // 등록한 본인 · 관리자만
            const creator = creatorLabel(r)

            // 수정 중: 같은 자리에 기존 값이 채워진 입력 박스
            if (it.key === editKey && canChange) {
              return (
                <li key={it.key} className={`sheet-edit${newSpace ? ' is-new-space' : ''}`}>
                  <PracticeBox
                    day={day}
                    editing={r}
                    onCancel={() => setEditKey(null)}
                    onSaved={(saved) => {
                      setEditKey(null)
                      setActiveKey(null)
                      onChanged(`r-${saved.id}`)
                    }}
                  />
                </li>
              )
            }

            return (
              <li
                key={it.key}
                ref={focused ? focusRef : undefined}
                className={`sheet-item${focused || active ? ' is-focused' : ''}${newSpace ? ' is-new-space' : ''}`}
                onClick={() => toggleActive(it.key)}
              >
                <span className="sheet-bar" style={{ '--c': space.color } as CSSProperties} />
                {/* 시간 | 곡명 (시간이 먼저, 더 크게) */}
                <div className="sheet-main">
                  <span className="sheet-time">
                    {formatTime(it.start)}–{formatTime(it.end)}
                  </span>
                  <span className="sheet-sep" aria-hidden>
                    |
                  </span>
                  <strong className="sheet-song">
                    {it.title}
                  </strong>
                  {r.personal && <em className="sheet-personal">개인</em>}
                </div>
                <span className="sheet-space" style={{ color: space.color, borderColor: space.color }}>
                  {space.label}
                </span>

                {active && (
                  <div className="sheet-actions" onClick={(e) => e.stopPropagation()}>
                    <p className="sheet-created">
                      {/* 등록한 사람 · 등록일시 (등록자를 모르는 예전 연습은 일시만) */}
                      {creator && (
                        <>
                          <b className="sheet-creator">{creator}</b>
                          {' · '}
                        </>
                      )}
                      {formatCreated(r.created_at)}
                      {/* 수정한 적 있을 때만: 오른쪽에 | 로 구분해서 최종 수정일시 */}
                      {r.updated_at && ` | 수정 ${formatStamp(r.updated_at)}`}
                    </p>
                    {canChange ? (
                      <>
                        <button
                          type="button"
                          className="act-btn"
                          onClick={() => {
                            setEditKey(it.key)
                            setActiveKey(null)
                          }}
                        >
                          수정
                        </button>
                        <button
                          type="button"
                          className={`act-btn is-danger${confirmDelete ? ' is-confirm' : ''}`}
                          disabled={busy}
                          onClick={() => (confirmDelete ? remove(r.id) : setConfirmDelete(true))}
                        >
                          {busy ? '삭제하는 중…' : confirmDelete ? '정말 삭제할까요?' : '삭제'}
                        </button>
                      </>
                    ) : (
                      // 고칠 수 없는 연습: 버튼 대신 이유를 한 줄로
                      <p className="sheet-locked">
                        {member
                          ? '등록한 사람만 수정 · 삭제할 수 있어요'
                          : '로그인하면 내가 등록한 연습을 수정 · 삭제할 수 있어요'}
                      </p>
                    )}
                    {actionError && <p className="form-error">{actionError}</p>}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {/* 메모 목록: 연습 목록 바로 아래 */}
      <NoteList notes={notes} member={member} onChanged={() => onChanged()} />

      {/* 연습 추가 박스 + 메모 입력칸: 목록을 스크롤해도 보드 아래에 항상 붙어 있음 */}
      <div className="sheet-add">
        {/* 연습 · 메모는 누가 남겼는지 보여줘야 해서 로그인한 사람만 등록해요 */}
        {member ? (
          <>
            <PracticeBox day={day} onSaved={(created) => onChanged(`r-${created.id}`)} />
            <NoteForm day={day} onChanged={() => onChanged()} />
          </>
        ) : (
          <button type="button" className="sheet-login" onClick={onLogin}>
            로그인하고 연습 · 메모 등록하기
          </button>
        )}
      </div>
    </section>
  )

  // 데스크톱: 캘린더 옆에 그대로 놓아요 (어둡게 덮는 배경 없음)
  if (panel) return board

  // 모바일: 화면 아래에서 올라오는 팝업
  return (
    <div className="sheet-root" role="dialog" aria-modal aria-label={formatDayTitle(day)}>
      <div className="sheet-backdrop" onClick={onClose} />
      {board}
    </div>
  )
}
