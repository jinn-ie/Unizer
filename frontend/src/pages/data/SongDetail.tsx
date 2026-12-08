import { useState } from 'react'
import { deleteSong, fetchSongUsage } from '../../api'
import type { SongUsage } from '../../types'
import '../schedule/DaySheet.css' // 작은 버튼(.act-btn) · 오류 문구(.form-error)는 날짜 보드와 같이 써요

// 곡 칩을 누르면 바로 아래에 펼쳐지는 칸: 인원 · 멤버 이름
// 회장단 · 관리자에게는 오른쪽 위에 [수정] [삭제] 버튼도 보여요
export interface SongPerson {
  id: number
  gen: number
  name: string
  leader: boolean
}

interface Props {
  song: { id: number; title: string; people: SongPerson[] }
  canManage: boolean // 수정 · 삭제 버튼을 보여줄지 (회장단 + 관리자)
  onEdit: () => void // 수정 시트 열기
  onDeleted: (title: string) => void
}

// 삭제 확인 상태: 닫힘 → (개수 불러오는 중) → 확인 칸 → 지우는 중
type DeleteStep =
  | { step: 'idle' }
  | { step: 'loading' }
  | { step: 'confirm'; usage: SongUsage }
  | { step: 'deleting'; usage: SongUsage }

/** 같이 지워지는 것들을 한 문장으로: "연습 7건 · 시간표 블록 1개도 같이 지워지고, 공연 1개에서 빠져요." */
function usageMessage(usage: SongUsage): string {
  const gone: string[] = []
  if (usage.reservations > 0) gone.push(`연습 ${usage.reservations}건`)
  if (usage.slots > 0) gone.push(`시간표 블록 ${usage.slots}개`)
  const goneText = gone.length > 0 ? `${gone.join(' · ')}도 같이 지워지` : ''
  const showText = usage.shows > 0 ? `공연 ${usage.shows}개에서 빠져요.` : ''

  if (goneText && showText) return `${goneText}고, ${showText}`
  if (goneText) return `${goneText}어요.`
  if (showText) return showText
  return '이 곡을 쓰는 연습 · 시간표 · 공연은 없어요.'
}

export function SongDetail({ song, canManage, onEdit, onDeleted }: Props) {
  const [del, setDel] = useState<DeleteStep>({ step: 'idle' })
  const [error, setError] = useState<string | null>(null)

  // [삭제]를 누르면 먼저 같이 지워질 개수를 불러와서 확인 칸을 보여줘요 (바로 지우지 않음)
  async function askDelete() {
    setError(null)
    setDel({ step: 'loading' })
    try {
      const usage = await fetchSongUsage(song.id)
      setDel({ step: 'confirm', usage })
    } catch {
      setError('곡 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.')
      setDel({ step: 'idle' })
    }
  }

  async function remove(usage: SongUsage) {
    setError(null)
    setDel({ step: 'deleting', usage })
    try {
      await deleteSong(song.id)
      onDeleted(song.title)
    } catch (e) {
      setError(e instanceof Error ? e.message : '삭제하지 못했어요.')
      setDel({ step: 'confirm', usage })
    }
  }

  const asking = del.step === 'confirm' || del.step === 'deleting'

  return (
    <div className="song-detail">
      {/* 맨 윗줄: [N명] ……… [수정] [삭제] */}
      <div className="song-meta">
        <span className="song-count">{song.people.length}명</span>
        {canManage && (
          <div className="song-manage">
            <button type="button" className="song-manage-btn" onClick={onEdit} disabled={del.step !== 'idle'}>
              수정
            </button>
            <button
              type="button"
              className="song-manage-btn is-danger"
              onClick={askDelete}
              disabled={del.step !== 'idle'}
            >
              {del.step === 'loading' ? '확인 중…' : '삭제'}
            </button>
          </div>
        )}
      </div>

      <ul className="name-list">
        {song.people.map((p) => (
          <li key={p.id} className={p.leader ? 'is-leader' : undefined}>
            {p.name}
          </li>
        ))}
      </ul>

      {/* 삭제 확인: 같이 지워지는 것을 알려주고 한 번 더 확인받아요 */}
      {asking && (
        <div className="song-delete-ask" role="alert">
          <p>
            <b>'{song.title}'</b> 곡을 삭제할까요? {usageMessage(del.usage)}
          </p>
          <div className="song-delete-actions">
            <button
              type="button"
              className="act-btn"
              onClick={() => setDel({ step: 'idle' })}
              disabled={del.step === 'deleting'}
            >
              취소
            </button>
            <button
              type="button"
              className="act-btn is-confirm"
              onClick={() => remove(del.usage)}
              disabled={del.step === 'deleting'}
            >
              {del.step === 'deleting' ? '삭제하는 중…' : '삭제'}
            </button>
          </div>
        </div>
      )}

      {error && <p className="form-error song-detail-error">{error}</p>}
    </div>
  )
}
