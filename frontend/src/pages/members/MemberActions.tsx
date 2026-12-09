import { useState } from 'react'
import { deleteMember, fetchMemberUsage, setMemberExecutive } from '../../api'
import type { Member, MemberUsage } from '../../types'
import '../schedule/DaySheet.css' // 작은 버튼(.act-btn) · 오류 문구(.form-error)는 날짜 보드와 같이 써요

interface Props {
  member: Member // 누른 부원
  me: Member | null // 로그인한 부원 (자기 자신은 회장단에서 해제할 수 없어요)
  onCancel: () => void
  onExecutiveChanged: (member: Member) => void // 회장단 지정 · 해제가 끝나면 (바뀐 부원)
  onDeleted: (member: Member) => void
}

// 지금 보여주는 단계: 고르기([회장단 지정 · 해제] [삭제]) → 삭제 확인
type Step =
  | { step: 'menu' }
  | { step: 'loading' } // 삭제 전에 같이 빠질 개수 불러오는 중
  | { step: 'confirm'; usage: MemberUsage }

/** 같이 빠지는 것들을 한 문장으로: "곡 2개 · 개인 보충 1건 · 출석 3건에서도 빠져요." */
function usageMessage(usage: MemberUsage): string {
  const parts: string[] = []
  if (usage.songs > 0) parts.push(`곡 ${usage.songs}개`)
  if (usage.practices > 0) parts.push(`개인 보충 ${usage.practices}건`)
  if (usage.attendance > 0) parts.push(`출석 ${usage.attendance}건`)
  return parts.length > 0 ? `${parts.join(' · ')}에서도 빠져요.` : '들어 있는 곡 · 개인 보충 · 출석 기록은 없어요.'
}

// 기수 카드 안, 이름 칩 아래에 뜨는 칸 (회장단 · 관리자만 열 수 있어요)
// - 회장단 지정 · 해제: 자기 자신은 해제할 수 없어요
// - 삭제: 관리자는 삭제할 수 없고, 회장단은 먼저 해제해야 삭제할 수 있어요 (백엔드도 같이 막아요)
export function MemberActions({ member, me, onCancel, onExecutiveChanged, onDeleted }: Props) {
  const [view, setView] = useState<Step>({ step: 'menu' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const label = `${member.gen}기 ${member.name}`
  const isMe = member.id === me?.id
  const canRelease = !(member.is_executive && isMe) // 자기 자신 해제는 안 돼요
  // 삭제를 못 하는 이유 (없으면 삭제 가능)
  const deleteBlock = member.is_admin
    ? '관리자는 삭제할 수 없어요.'
    : member.is_executive
      ? '회장단은 먼저 해제한 뒤 삭제할 수 있어요.'
      : null

  async function toggleExecutive() {
    setBusy(true)
    setError(null)
    try {
      const changed = await setMemberExecutive(member.id, !member.is_executive)
      onExecutiveChanged(changed)
    } catch (e) {
      setError(e instanceof Error ? e.message : '바꾸지 못했어요.')
      setBusy(false)
    }
  }

  // [삭제]를 누르면 바로 지우지 않고, 같이 빠질 개수를 먼저 보여줘요
  async function askDelete() {
    setError(null)
    setView({ step: 'loading' })
    try {
      const usage = await fetchMemberUsage(member.id)
      setView({ step: 'confirm', usage })
    } catch {
      setError('부원 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.')
      setView({ step: 'menu' })
    }
  }

  async function remove() {
    setBusy(true)
    setError(null)
    try {
      await deleteMember(member.id)
      onDeleted(member)
    } catch (e) {
      setError(e instanceof Error ? e.message : '삭제하지 못했어요.')
      setBusy(false)
    }
  }

  // 2단계: 삭제 확인 (빨간 칸)
  if (view.step === 'confirm') {
    return (
      <div className="member-actions is-danger" role="alert">
        <p>
          <b>{label}</b> 부원을 삭제할까요? {usageMessage(view.usage)}
        </p>
        {error && <p className="form-error">{error}</p>}
        <div className="member-actions-row">
          <button type="button" className="act-btn" onClick={() => setView({ step: 'menu' })} disabled={busy}>
            취소
          </button>
          <button type="button" className="act-btn is-confirm" onClick={remove} disabled={busy}>
            {busy ? '삭제하는 중…' : '삭제'}
          </button>
        </div>
      </div>
    )
  }

  // 1단계: [회장단 지정 · 해제] [삭제]
  return (
    <div className="member-actions">
      <div className="member-actions-top">
        <b>{label}</b>
        {member.is_executive && <em>회장단</em>}
        <button type="button" className="member-actions-close" onClick={onCancel} aria-label="닫기">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      <div className="member-actions-row">
        <button
          type="button"
          className="act-btn"
          onClick={toggleExecutive}
          disabled={busy || view.step === 'loading' || !canRelease}
        >
          {busy ? '바꾸는 중…' : member.is_executive ? '회장단 해제' : '회장단 지정'}
        </button>
        <button
          type="button"
          className="act-btn is-danger"
          onClick={askDelete}
          disabled={busy || view.step === 'loading' || deleteBlock !== null}
        >
          {view.step === 'loading' ? '확인 중…' : '삭제'}
        </button>
      </div>

      {/* 못 누르는 버튼이 있으면 이유를 한 줄로 */}
      {!canRelease && <p className="member-actions-note">자기 자신은 회장단에서 해제할 수 없어요.</p>}
      {deleteBlock && <p className="member-actions-note">{deleteBlock}</p>}
      {error && <p className="form-error">{error}</p>}
    </div>
  )
}
