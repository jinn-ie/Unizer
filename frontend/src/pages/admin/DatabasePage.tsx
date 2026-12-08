import { useEffect, useState, type FormEvent } from 'react'
import { fetchDatabasePage, fetchDatabaseTotals } from '../../api'
import { ATTENDANCE_REASONS, ATTENDANCE_STATUSES } from '../../types'
import type { DatabaseCategory, DatabasePage as DatabaseRows, DatabaseTarget } from '../../types'
import { DatabaseEditor, type EditRecord } from './DatabaseEditor'
import './DatabasePage.css'

type ManageTab = 'schedule' | 'songs' | 'show-schedule'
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
      <header className="database-heading">
        <h2>DB 관리</h2>
        <button type="button" onClick={() => {
          resetPage()
          setAttempt((count) => count + 1)
        }}>새로고침</button>
      </header>
      <nav className="database-overview" aria-label="데이터 종류">
        {sections.map((entry) => (
          <button key={entry.key} type="button" aria-pressed={entry.key === section.key} onClick={() => {
            if (section.key === entry.key) return
            resetPage()
            setSection(entry)
            setText('')
            setQuery('')
            setOffset(0)
          }}>
            <span>{entry.label}</span>
            {totals && <strong>{totals[entry.key].toLocaleString('ko-KR')}</strong>}
          </button>
        ))}
      </nav>
      {totalsError && <p role="alert">전체 건수를 불러오지 못했어요.</p>}
      <section className="database-records" aria-label={`${section.label} 데이터`}>
        <header className="database-heading">
          <h3>{section.label}</h3>
          {section.tab && <button type="button" onClick={() => section.tab && onManage(section.tab)}>{section.tabLabel}</button>}
        </header>
        <form className="database-search" onSubmit={search}>
          <input value={text} onChange={(event) => setText(event.target.value)} maxLength={100}
            aria-label={`${section.label} 검색어`} placeholder="이름, 날짜 등 검색" />
          <button type="submit">검색</button>
        </form>
        {error && <p role="alert">데이터를 불러오지 못했어요. 새로고침으로 다시 시도해 주세요.</p>}
        {saved && <p role="status">{saved}</p>}
        {!page && !error && <p role="status">불러오는 중이에요.</p>}
        {page?.total === 0 && <p>{query ? '검색 결과가 없어요.' : '등록된 데이터가 없어요.'}</p>}
        {page && page.total > 0 && (
          <>
            <div className="database-table">
              <table>
                <thead><tr>
                  {page.columns.map((column) => <th key={column} scope="col">{column}</th>)}
                  <th scope="col">편집</th>
                </tr></thead>
                <tbody>
                  {page.rows.map((row, index) => (
                    <tr key={offset + index}>
                      {row.map((value, column) => <td key={page.columns[column]}>{value ?? '—'}</td>)}
                      <td>{rowActions(row)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <nav className="database-pagination" aria-label="조회 결과 페이지 이동">
              <button type="button" disabled={offset === 0} onClick={() => movePage(offset - pageSize)}>이전</button>
              <span>{offset + 1}–{offset + page.rows.length} / {page.total}건</span>
              <button type="button" disabled={offset + pageSize >= page.total} onClick={() => movePage(offset + pageSize)}>다음</button>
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
