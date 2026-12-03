from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, NaiveDatetime, model_validator
from sqlalchemy import delete, select
from sqlalchemy.dialects.sqlite import insert

from app.models import AttendanceReason, AttendanceStatus, Member, Show, ShowAttendance, ShowEvent, ShowEventKind
from app.routers.auth import Db, SessionCookie, logged_in_member, require_admin


# 일정 화면 공개 전에는 이 API 전체를 관리자만 사용할 수 있어요.
def require_schedule_preview(db: Db, token: SessionCookie = None) -> None:
    require_admin(db, token)


router = APIRouter(
    prefix="/api/show-schedule", tags=["UCDC 일정"], dependencies=[Depends(require_schedule_preview)],
)


class ShowEventInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    kind: ShowEventKind
    show_id: int | None = None
    title: str | None = Field(default=None, max_length=100)
    starts_at: NaiveDatetime
    ends_at: NaiveDatetime | None = None
    memo: str = Field(default="", max_length=300)


class ShowEventRead(ShowEventInput):
    model_config = ConfigDict(from_attributes=True)

    id: int


class AttendanceRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    member_id: int
    status: AttendanceStatus
    reason: AttendanceReason | None = None

    @model_validator(mode="after")
    def check_reason(self):
        if self.reason is not None and self.status not in (AttendanceStatus.LATE, AttendanceStatus.ABSENT):
            raise ValueError("지각이나 결석에만 사유를 기록할 수 있어요.")
        return self


class AttendanceUpdate(BaseModel):
    records: list[AttendanceRead] = Field(default_factory=list)
    remove_member_ids: list[int] = Field(default_factory=list)


def require_manager(db: Db, token: SessionCookie) -> None:
    if not logged_in_member(db, token).can_view_gen_timepick:
        raise HTTPException(403, "회장단과 관리자만 동아리 일정과 출석을 수정할 수 있어요.")


def get_event(db: Db, event_id: int) -> ShowEvent:
    event = db.get(ShowEvent, event_id)
    if event is None:
        raise HTTPException(404, "일정을 찾을 수 없어요.")
    return event


def event_values(db: Db, data: ShowEventInput, show_id: int | None) -> dict:
    if data.ends_at is not None and data.ends_at < data.starts_at:
        raise HTTPException(422, "종료 시각은 시작 시각 이후로 정해 주세요.")
    if data.kind == ShowEventKind.GENERAL and not data.title:
        raise HTTPException(422, "일정 이름을 입력해 주세요.")
    if show_id is not None and db.get(Show, show_id) is None:
        raise HTTPException(404, "공연을 찾을 수 없어요.")
    return {**data.model_dump(), "show_id": show_id, "title": data.title or None}


@router.get("/events", response_model=list[ShowEventRead])
def list_club_events(db: Db):
    return db.scalars(select(ShowEvent).order_by(ShowEvent.starts_at, ShowEvent.id)).all()


@router.post("/events", response_model=ShowEventRead, status_code=201)
def add_club_event(data: ShowEventInput, db: Db, token: SessionCookie = None):
    return add_event(data.show_id, data, db, token)


@router.get("/shows/{show_id}/events", response_model=list[ShowEventRead])
def list_events(show_id: int, db: Db):
    if db.get(Show, show_id) is None:
        raise HTTPException(404, "공연을 찾을 수 없어요.")
    return db.scalars(select(ShowEvent).where(ShowEvent.show_id == show_id).order_by(ShowEvent.starts_at, ShowEvent.id)).all()


@router.post("/shows/{show_id}/events", response_model=ShowEventRead, status_code=201)
def add_show_event(show_id: int, data: ShowEventInput, db: Db, token: SessionCookie = None):
    return add_event(show_id, data, db, token)


def add_event(show_id: int | None, data: ShowEventInput, db: Db, token: SessionCookie):
    require_manager(db, token)
    event = ShowEvent(**event_values(db, data, show_id))
    db.add(event)
    db.commit()
    db.refresh(event)
    return event


@router.put("/events/{event_id}", response_model=ShowEventRead)
def update_event(event_id: int, data: ShowEventInput, db: Db, token: SessionCookie = None):
    require_manager(db, token)
    event = get_event(db, event_id)
    show_id = data.show_id if "show_id" in data.model_fields_set else event.show_id
    for key, value in event_values(db, data, show_id).items():
        setattr(event, key, value)
    db.commit()
    db.refresh(event)
    return event


@router.get("/events/{event_id}", response_model=ShowEventRead)
def read_event(event_id: int, db: Db):
    return get_event(db, event_id)


@router.get("/events/{event_id}/attendance", response_model=list[AttendanceRead])
def list_attendance(event_id: int, db: Db, token: SessionCookie = None):
    member = logged_in_member(db, token)
    get_event(db, event_id)
    query = select(ShowAttendance).where(ShowAttendance.event_id == event_id)
    if not member.can_view_gen_timepick:
        query = query.where(ShowAttendance.member_id == member.id)
    return db.scalars(query).all()


@router.put("/events/{event_id}/attendance", status_code=204)
def save_attendance(
    event_id: int, records: list[AttendanceRead] | AttendanceUpdate, db: Db, token: SessionCookie = None,
):
    require_manager(db, token)
    get_event(db, event_id)
    update = records if isinstance(records, AttendanceUpdate) else AttendanceUpdate(records=records)
    member_ids = {row.member_id for row in update.records}
    removed = set(update.remove_member_ids)
    if member_ids & removed or len(member_ids) != len(update.records):
        raise HTTPException(422, "같은 부원의 출석이 두 번 들어 있어요.")
    if removed:
        target = (ShowAttendance.event_id == event_id, ShowAttendance.member_id.in_(removed))
        db.execute(delete(ShowAttendance).where(*target, ShowAttendance.status == AttendanceStatus.PENDING))
        if db.scalar(select(ShowAttendance.member_id).where(*target).limit(1)) is not None:
            db.rollback()
            raise HTTPException(409, "출석 기록이 있는 부원은 미기록으로 저장한 뒤 대상에서 제외해 주세요.")
    if member_ids:
        found = set(db.scalars(select(Member.id).where(Member.id.in_(member_ids))))
        if found != member_ids:
            raise HTTPException(422, "부원 명단을 새로고침해 주세요.")
        statement = insert(ShowAttendance).values([
            {"event_id": event_id, "member_id": row.member_id, "status": row.status, "reason": row.reason}
            for row in update.records
        ])
        db.execute(statement.on_conflict_do_update(
            index_elements=["event_id", "member_id"],
            set_={"status": statement.excluded.status, "reason": statement.excluded.reason},
        ))
    db.commit()
