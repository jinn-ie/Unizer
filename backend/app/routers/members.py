from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import ADMINS, Member, Note, Reservation, ReservationMember, ShowAttendance, SongMember
from app.routers.auth import SessionCookie, logged_in_member
from app.schemas import ExecutiveIn, MemberRead, MembersIn, MemberUsage
from app.services.activity import log, member_label

# 부원 목록 · 등록 · 삭제 + 회장단 지정 · 해제 (이름 수정은 없어요. 고칠 일은 DB 관리 화면에서)
# 보기는 누구나, 등록 · 삭제 · 회장단 지정은 회장단 · 관리자만
router = APIRouter(prefix="/api/members", tags=["부원"])

NAME_MAX = 30   # members.name 칸 길이 (models.py 의 String(30))


def require_manager(db: Session, token: str | None) -> Member:
    """부원 등록 · 삭제 · 회장단 지정은 회장단과 관리자만 (로그인 안 했으면 401, 권한이 없으면 403)"""
    member = logged_in_member(db, token)
    if not member.can_view_gen_timepick:
        raise HTTPException(403, "부원 관리는 회장단과 관리자만 할 수 있어요.")
    return member


def get_or_404(db: Session, member_id: int) -> Member:
    member = db.get(Member, member_id)
    if member is None:
        raise HTTPException(404, "해당하는 부원이 없어요.")
    return member


def count_usage(db: Session, member_id: int) -> MemberUsage:
    """이 부원이 들어 있는 곡 · 개인 보충 · 출석 기록이 몇 개인지 세기"""
    def count(column) -> int:
        return db.scalar(select(func.count()).where(column == member_id))

    return MemberUsage(
        songs=count(SongMember.member_id),
        practices=count(ReservationMember.member_id),
        attendance=count(ShowAttendance.member_id),
    )


@router.get("", response_model=list[MemberRead])                         # → GET /api/members
def list_members(db: Annotated[Session, Depends(get_db)]):
    stmt = select(Member).order_by(Member.gen, Member.id)
    return db.scalars(stmt).all()


@router.post("", response_model=list[MemberRead], status_code=201)       # → POST /api/members
def create_members(data: MembersIn, db: Annotated[Session, Depends(get_db)], token: SessionCookie = None):
    """한 기수에 여러 명을 한 번에 등록. 하나라도 문제가 있으면 아무도 등록 안 함"""
    actor = require_manager(db, token)

    # 1. 빈 이름은 빼고, 같은 이름이 두 번 오면 하나만 남김
    names = []
    for name in data.names:
        if name and name not in names:
            names.append(name)
    if not names:
        raise HTTPException(422, "등록할 이름을 적어 주세요.")
    too_long = [n for n in names if len(n) > NAME_MAX]
    if too_long:
        raise HTTPException(422, f"이름은 {NAME_MAX}자까지 적을 수 있어요: {', '.join(too_long)}")

    # 2. 같은 기수에 이미 있는 이름이면 거절 (기수 + 이름이 같으면 같은 사람이라서)
    taken = db.scalars(select(Member.name).where(Member.gen == data.gen, Member.name.in_(names))).all()
    if taken:
        raise HTTPException(409, f"{data.gen}기에 이미 있는 부원이에요: {', '.join(taken)}")

    created = [Member(gen=data.gen, name=name) for name in names]
    db.add_all(created)
    log(db, actor, "부원", "등록", f"{data.gen}기 {len(names)}명 · {', '.join(names)}")
    db.commit()
    for member in created:
        db.refresh(member)
    return created


@router.get("/{member_id}/usage", response_model=MemberUsage)           # → GET /api/members/{id}/usage
def member_usage(member_id: int, db: Annotated[Session, Depends(get_db)]):
    """삭제 전에 '곡 N개 · 개인 보충 N건에서도 빠져요'를 보여주려고 개수만 돌려줌"""
    get_or_404(db, member_id)
    return count_usage(db, member_id)


@router.delete("/{member_id}", status_code=204)                          # → DELETE /api/members/{id}
def delete_member(member_id: int, db: Annotated[Session, Depends(get_db)], token: SessionCookie = None):
    """부원 삭제. 곡 멤버 · 개인 보충 참여 · 출석 기록에서도 빼요"""
    actor = require_manager(db, token)
    member = get_or_404(db, member_id)

    # 관리자는 권한 목록(models.py 의 ADMINS)에 기수 + 이름으로 적혀 있어서,
    # 지우면 나중에 같은 이름으로 등록한 사람이 권한을 그대로 받게 돼요. 목록에서 먼저 빼야 해요.
    if (member.gen, member.name) in ADMINS:
        raise HTTPException(409, "관리자는 삭제할 수 없어요. 권한 목록에서 먼저 빼 주세요.")
    # 회장단은 실수로 지우지 않게, 먼저 해제한 뒤에만 지울 수 있어요
    if member.is_executive:
        raise HTTPException(409, "회장단은 먼저 해제한 뒤 삭제할 수 있어요.")

    usage = count_usage(db, member_id)

    # 부원을 가리키는 줄(외래 키)이 남아 있으면 부원을 지울 수 없어서, 가리키는 쪽부터 정리해요
    # 1. 곡 멤버 · 개인 보충에 함께하는 부원 · 출석 기록에서 빼기
    db.execute(delete(SongMember).where(SongMember.member_id == member_id))
    db.execute(delete(ReservationMember).where(ReservationMember.member_id == member_id))
    db.execute(delete(ShowAttendance).where(ShowAttendance.member_id == member_id))
    # 2. 이 부원이 등록한 연습 · 메모는 남기고, '등록자'만 빈칸으로 (이후엔 관리자만 고칠 수 있어요)
    db.execute(update(Reservation).where(Reservation.created_by == member_id).values(created_by=None))
    db.execute(update(Note).where(Note.created_by == member_id).values(created_by=None))
    # 3. 마지막으로 부원. 로그인 기록 · 타임픽은 DB 가 CASCADE 로 같이 지우고,
    #    활동 기록은 남긴 채 부원 칸만 빈칸(SET NULL)이 돼요
    db.delete(member)

    log(
        db, actor, "부원", "삭제",
        f"{member_label(member)} · 곡 {usage.songs}개 · 개인 보충 {usage.practices}건 · 출석 {usage.attendance}건",
    )
    db.commit()


@router.put("/{member_id}/executive", response_model=MemberRead)        # → PUT /api/members/{id}/executive
def set_executive(
    member_id: int, data: ExecutiveIn, db: Annotated[Session, Depends(get_db)], token: SessionCookie = None
):
    """회장단 지정 (is_executive=true) · 해제 (false)"""
    actor = require_manager(db, token)
    member = get_or_404(db, member_id)

    # 자기 자신을 해제하면 바로 권한을 잃어서 되돌릴 수 없으니 막아요 (다른 회장단 · 관리자가 해 줘야 해요)
    if member.id == actor.id and not data.is_executive:
        raise HTTPException(409, "자기 자신은 회장단에서 해제할 수 없어요.")

    if member.is_executive != data.is_executive:         # 이미 그 상태면 기록 없이 그대로
        member.is_executive = data.is_executive
        log(db, actor, "부원", "회장단 지정" if data.is_executive else "회장단 해제", member_label(member))
        db.commit()
        db.refresh(member)
    return member
