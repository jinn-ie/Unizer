import { useEffect, useState, type FormEvent } from 'react'
import { fetchDatabasePage, fetchDatabaseTotals } from '../../api'
import { ATTENDANCE_REASONS, ATTENDANCE_STATUSES } from '../../types'
import type { DatabaseCategory, DatabasePage as DatabaseRows, DatabaseTarget } from '../../types'
import { Chevron } from '../schedule/WeekNav'
import { DatabaseEditor, type EditRecord } from './DatabaseEditor'
import '../schedule/SchedulePage.css' // 페이지 이동 줄 모양 (.icon-btn)
import '../schedule/DaySheet.css' // 수정 창 머리줄 모양 (.sheet-head)
import '../showSchedule/ShowSchedulePage.css' // 수정 창 입력칸 · 버튼 모양 (.show-schedule)
import './AdminPage.css' // 종류 칩 모양 (.admin-kind)
import './DatabasePage.css'

// '관리' 탭의 DB 화면 (데스크톱 관리자만): 모든 데이터를 표로 보고, 이름 등을 바로 고쳐요.
// 위에서부터: 종류 칩(건수) → 표 상자 [제목 · 열기 · 새로고침 / 검색 / 표 / 페이지 이동]

export type ManageTab = 'schedule' | 'songs' | 'show-schedule'
const sections: { key: DatabaseCategory; label: string; tab?: ManageTab; tabLabel?: string }[] = [
  { key: 'members', label: '부원' },
  { key: 'songs', label: '곡', tab: 'songs', tabLabel: '곡·시간표 탭 열기' },
  { key: 'shows', label: '공연', tab: 'songs', tabLabel: '공연 목록 열기' },
  { key: 'events', label: '일정', tab: 'show-schedule', tabLabel: 'UCDC 일정 열기' },
  { key: 'attendance', label: '출석', tab: 'show-schedule', tabLabel: '일정에서 출석 열기' },
  { key: 'reservations', label: '연습 예약', tab: 'schedule', tabLabel: '연습 공간 열기' },
  { key: 'timetables', label: '시간표', tab: 'songs', tabLabel: '시간표 탭 열기' },
]
const pageSize = 30

function recordForEdit(category: DatabaseCategory, row: DatabaseRows['rows'][number]): EditRecord | undefined {
  const id = Number(row[0])
  const name = String(row[1])
  switch (category) {
    case 'members': return { category, id, gen: Number(row[1]), name: String(row[2]) }
    case 'songs':
    case 'shows':
    case 'events': return { category, id, name }
    case 'attendance': return {
      category, id, name: `${name} · ${row[2]}기 ${row[3]}`, memberId: Number(row[6]),
      status: ATTENDANCE_STATUSES.find((value) => value === row[4]) ?? '미기록',
      reason: ATTENDANCE_REASONS.find((value) => value === row[5]) ?? null,
    }
  }
}

export function DatabasePage({ onManage }: { onManage: (tab: ManageTab, target?: DatabaseTarget) => void }) {
  const [section, setSection] = useState(sections[0])
  const [totals, setTotals] = useState<Record<DatabaseCategory, number>>()
  const [totalsError, setTotalsError] = useState(false)
  const [page, setPage] = useState<DatabaseRows>()
  const [error, setError] = useState(false)
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  const [offset, setOffset] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [editing, setEditing] = useState<EditRecord>()
  const [saved, setSaved] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    fetchDatabaseTotals(controller.signal).then((result) => {
      if (!controller.signal.aborted) {
        setTotals(result)
        setTotalsError(false)
      }
    }).catch(() => {
      if (!controller.signal.aborted) setTotalsError(true)
    })
    return () => controller.abort()
  }, [attempt])

  useEffect(() => {
    const controller = new AbortController()
    fetchDatabasePage(section.key, query, offset, pageSize, controller.signal).then((result) => {
      if (!controller.signal.aborted) setPage(result)
    }).catch(() => {
      if (!controller.signal.aborted) setError(true)
    })
    return () => controller.abort()
  }, [section.key, query, offset, attempt])

  function resetPage() {
    setPage(undefined)
    setError(false)
    setSaved('')
  }

  function search(event: FormEvent) {
    event.preventDefault()
    const nextQuery = text.trim().replace(/(\d+)기(?=\s|$)/g, '$1')
    if (nextQuery === query && offset === 0) return
    resetPage()
    setQuery(nextQuery)
    setOffset(0)
  }

  function movePage(next: number) {
    resetPage()
    setOffset(next)
  }

  function rowActions(row: DatabaseRows['rows'][number]) {
    const record = recordForEdit(section.key, row)
    const id = Number(row[0])
    return (
      <div className="database-row-actions">
        {record && <button type="button" aria-label={`${record.name} 수정`} onClick={() => setEditing(record)}>수정</button>}
        {section.key === 'shows' && (
          <button type="button" onClick={() => onManage('songs', { kind: 'show', id })}>곡 구성</button>
        )}
        {section.key === 'reservations' && typeof row[3] === 'string' && (
          <button type="button" onClick={() => onManage('schedule', { kind: 'reservation', id, day: String(row[3]).slice(0, 10) })}>
            예약 편집
          </button>
        )}
        {section.key === 'timetables' && (
          <button type="button" onClick={() => onManage('songs', { kind: 'timetable', id })}>시간표 편집</button>
        )}
      </div>
    )
  }

  return (
    <main className="data database-page">
      {/* 데이터 종류: 활동 기록의 분류 칩과 같은 모양 + 건수 */}
      <nav className="admin-kinds" aria-label="데이터 종류">
        {sections.map((entry) => (
          <button key={entry.key} type="button" aria-pressed={entry.key === section.key}
            className={`admin-kind${entry.key === section.key ? ' is-active' : ''}`} onClick={() => {
              if (section.key === entry.key) return
              resetPage()
              setSection(entry)
              setText('')
              setQuery('')
              setOffset(0)
            }}>
            {entry.label}
            {totals && <small>{totals[entry.key].toLocaleString('ko-KR')}</small>}
          </button>
        ))}
      </nav>
      {totalsError && <p className="database-message is-error" role="alert">전체 건수를 불러오지 못했어요.</p>}
      <section className="database-records" aria-label={`${section.label} 데이터`}>
        <header className="database-heading">
          <h3>{section.label}</h3>
          {page && <span className="database-count">{page.total.toLocaleString('ko-KR')}건</span>}
          <div className="database-heading-actions">
            {section.tab && (
              <button type="button" className="database-btn"
                onClick={() => section.tab && onManage(section.tab)}>{section.tabLabel}</button>
            )}
            <button type="button" className="icon-btn" aria-label="새로고침" title="새로고침"
              onClick={() => {
                resetPage()
                setAttempt((count) => count + 1)
              }}>
              <RefreshIcon />
            </button>
          </div>
        </header>
        <form className="database-search" onSubmit={search}>
          <input value={text} onChange={(event) => setText(event.target.value)} maxLength={100}
            aria-label={`${section.label} 검색어`} placeholder="이름, 날짜 등 검색" />
          <button type="submit" className="database-search-btn">검색</button>
        </form>
        {error && <p className="database-message is-error" role="alert">데이터를 불러오지 못했어요. 새로고침으로 다시 시도해 주세요.</p>}
        {saved && <p className="database-message is-saved" role="status">{saved}</p>}
        {!page && !error && <p className="database-empty" role="status">불러오는 중…</p>}
        {page?.total === 0 && <p className="database-empty">{query ? '검색 결과가 없어요.' : '등록된 데이터가 없어요.'}</p>}
        {page && page.total > 0 && (
          <>
            {/* 표가 화면 가로를 다 쓰면 칸 사이가 너무 벌어져서, 한 쪽의 줄을 반으로 나눠 좌우 2열로 보여요.
                예: 30줄이면 왼쪽 1~15번째 | 오른쪽 16~30번째 */}
            <div className="database-tables">
              {splitInHalf(page.rows).map((half, side) => half.rows.length > 0 && (
                <div key={side} className="database-table">
                  <table>
                    <thead><tr>
                      {page.columns.map((column) => <th key={column} scope="col">{column}</th>)}
                      <th scope="col">편집</th>
                    </tr></thead>
                    <tbody>
                      {half.rows.map((row, index) => (
                        <tr key={offset + half.start + index}>
                          {row.map((value, column) => <td key={page.columns[column]}>{value ?? '—'}</td>)}
                          <td>{rowActions(row)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
            {/* 페이지 이동: 주 이동 줄처럼 ‹ 1–30 / 128건 › */}
            <nav className="database-pagination" aria-label="조회 결과 페이지 이동">
              <button type="button" className="icon-btn" aria-label="이전 페이지" disabled={offset === 0}
                onClick={() => movePage(offset - pageSize)}>
                <Chevron dir="left" />
              </button>
              <span>{offset + 1}–{offset + page.rows.length} / {page.total.toLocaleString('ko-KR')}건</span>
              <button type="button" className="icon-btn" aria-label="다음 페이지" disabled={offset + pageSize >= page.total}
                onClick={() => movePage(offset + pageSize)}>
                <Chevron dir="right" />
              </button>
            </nav>
          </>
        )}
      </section>
      {editing && (
        <DatabaseEditor record={editing} onClose={() => setEditing(undefined)} onSaved={() => {
          setEditing(undefined)
          resetPage()
          setOffset(0)
          setSaved('변경 사항을 저장했어요.')
          setAttempt((count) => count + 1)
        }} />
      )}
    </main>
  )
}

/** 줄 목록을 앞 반 · 뒤 반으로 나눠요. 홀수면 앞쪽이 한 줄 더 많아요. (start: 그 반이 시작하는 위치) */
function splitInHalf<T>(rows: T[]): { start: number; rows: T[] }[] {
  const middle = Math.ceil(rows.length / 2)
  return [
    { start: 0, rows: rows.slice(0, middle) },
    { start: middle, rows: rows.slice(middle) },
  ]
}

// 새로고침 아이콘: 둥근 화살표 (주 이동 화살표와 같은 선 굵기)
function RefreshIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
      <path
        d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
