import { useState } from 'react'
import { createMembers } from '../../api'
import type { Member } from '../../types'
import '../data/SongImport.css' // 등록 칸 모양(.import-…)은 곡 등록과 같이 써요
import '../schedule/DaySheet.css' // 오류 문구(.form-error)는 날짜 보드와 같이 써요

interface Props {
  open: boolean
  defaultGen: number | null // 처음 채워 둘 기수 (가장 최근 기수)
  members: Member[] // 전체 부원 (이미 있는 이름을 미리 알려주는 데 써요)
  onClose: () => void
  onCreated: (gen: number, count: number) => void
}

/** "홍길동, 김철수\n이영희" → ["홍길동", "김철수", "이영희"] (띄어쓰기 · 쉼표 · 줄바꿈으로 나누고, 같은 이름은 하나만) */
function splitNames(text: string): string[] {
  const names: string[] = []
  for (const name of text.split(/[\s,]+/)) {
    if (name && !names.includes(name)) names.push(name)
  }
  return names
}

// 부원 등록 칸: [기수] + 이름 여러 명 → 한 번에 등록 (회장단 · 관리자만 열 수 있어요)
export function MemberCreate({ open, defaultGen, members, onClose, onCreated }: Props) {
  const [gen, setGen] = useState(defaultGen ? String(defaultGen) : '')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!open) return null

  const genNumber = Number(gen)
  const genOk = Number.isInteger(genNumber) && genNumber >= 1 && genNumber <= 999
  const names = splitNames(text)
  // 같은 기수에 이미 있는 이름 (등록 버튼을 누르기 전에 미리 알려줘요. 진짜 확인은 백엔드)
  const taken = genOk ? names.filter((n) => members.some((m) => m.gen === genNumber && m.name === n)) : []

  async function submit() {
    setBusy(true)
    setError(null)
    try {
      const created = await createMembers({ gen: genNumber, names })
      setText('')
      onCreated(genNumber, created.length)
    } catch (e) {
      setError(e instanceof Error ? e.message : '등록하지 못했어요.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="import member-create">
      <div className="import-top">
        <h3 className="import-head">부원 등록</h3>
        <button type="button" className="import-close" onClick={onClose} aria-label="부원 등록 닫기">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      <p className="import-hint">
        기수를 정하고, 이름을 <b>띄어쓰기 · 쉼표 · 줄바꿈</b>으로 나눠 적어 주세요.
      </p>

      {/* 기수: [ 43 ] 기 */}
      <label className="member-gen">
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={999}
          value={gen}
          aria-label="기수"
          onChange={(e) => {
            setGen(e.target.value)
            setError(null)
          }}
        />
        <span>기</span>
      </label>

      <textarea
        className="import-text member-names"
        value={text}
        placeholder={'홍길동 김철수 이영희'}
        rows={3}
        spellCheck={false}
        aria-label="등록할 이름"
        onChange={(e) => {
          setText(e.target.value)
          setError(null)
        }}
      />

      {/* 적은 이름을 칩으로 미리 보여줘요. 이미 있는 이름은 빨갛게 */}
      {names.length > 0 && (
        <ul className="gen-chips member-preview">
          {names.map((n) => (
            <li key={n}>
              <span className={`gen-chip${taken.includes(n) ? ' is-taken' : ''}`}>{n}</span>
            </li>
          ))}
        </ul>
      )}

      {taken.length > 0 && (
        <p className="form-error">{genNumber}기에 이미 있는 부원이에요: {taken.join(', ')}</p>
      )}
      {error && <p className="form-error">{error}</p>}

      <button
        type="button"
        className="import-btn"
        disabled={busy || !genOk || names.length === 0 || taken.length > 0}
        onClick={submit}
      >
        {busy ? '등록하는 중…' : names.length > 0 && genOk ? `${genNumber}기 ${names.length}명 등록` : '등록'}
      </button>
    </div>
  )
}
