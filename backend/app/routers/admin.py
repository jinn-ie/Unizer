from datetime import date, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import String, cast, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import ADMINS, EXECUTIVES, ActivityLog, Member, Show, Song
from app.routers.auth import SessionCookie, require_admin
from app.schemas import ActivityRead
from app.services.activity import change_summary, log
from app.services.admin_database import DATA_MODELS, database_views

# 관리자 페이지: 모든 활동 기록 보기 (관리자만. 아니면 403, 로그인 안 했으면 401)
router = APIRouter(prefix="/api/admin", tags=["관리자"])


@router.get("/activity", response_model=list[ActivityRead])             # → GET /api/admin/activity
def list_activity(
    db: Annotated[Session, Depends(get_db)],
    token: SessionCookie = None,
    kind: str | None = None,              # 분류로 거르기 (예: "연습"). 없으면 전체
    member_id: int | None = None,         # 한 사람만 보기. 없으면 전체
    before_id: int | None = None,         # '더 보기': 이 번호보다 오래된 것만 (처음엔 비워 둬요)
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
):
    """최근 것부터 limit 개. 다음 쪽은 받은 것 중 마지막 id 를 before_id 로 보내면 돼요."""
    require_admin(db, token)
    stmt = select(ActivityLog).order_by(ActivityLog.id.desc()).limit(limit)
    if kind:
        stmt = stmt.where(ActivityLog.kind == kind)
    if member_id is not None:
        stmt = stmt.where(ActivityLog.member_id == member_id)
    if before_id is not None:
        stmt = stmt.where(ActivityLog.id < before_id)
    return db.scalars(stmt).all()


DatabaseCategory = Literal["members", "songs", "shows", "events", "attendance", "reservations", "timetables"]


class DatabasePage(BaseModel):
    columns: list[str]
    rows: list[list[str | int | None]]
    total: int


@router.get("/database", response_model=dict[str, int])
def database_totals(db: Annotated[Session, Depends(get_db)], token: SessionCookie = None):
    require_admin(db, token)
    counts = [select(func.count()).select_from(model).scalar_subquery().label(name) for name, model in DATA_MODELS.items()]
    return dict(db.execute(select(*counts)).mappings().one())


@router.get("/database/{category}", response_model=DatabasePage)
def database_rows(
    category: DatabaseCategory,
    db: Annotated[Session, Depends(get_db)],
    token: SessionCookie = None,
    q: Annotated[str, Query(max_length=100)] = "",
    offset: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 30,
):
    require_admin(db, token)
    columns, statement, ordering = database_views()[category]
    # 공백으로 나눈 검색어가 각각 하나 이상의 열에 포함되면 보여줘요.
    for term in q.split():
        statement = statement.where(or_(*(cast(column, String).contains(term, autoescape=True)
                                          for column in statement.selected_columns)))
    total = db.scalar(select(func.count()).select_from(statement.subquery())) or 0
    rows = db.execute(statement.order_by(*ordering).offset(offset).limit(limit))
    return DatabasePage(
        columns=columns,
        rows=[[value.isoformat(sep=" ", timespec="minutes") if isinstance(value, datetime)
               else value.isoformat() if isinstance(value, date) else value for value in row] for row in rows],
        total=total,
    )


class DatabaseNameEdit(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    name: str = Field(min_length=1, max_length=100)


class DatabaseMemberEdit(DatabaseNameEdit):
    name: str = Field(min_length=1, max_length=30)
    gen: int = Field(ge=0, le=999)


@router.patch("/database/members/{member_id}", status_code=204)
def edit_database_member(
    member_id: int, data: DatabaseMemberEdit, db: Annotated[Session, Depends(get_db)], token: SessionCookie = None,
):
    actor = require_admin(db, token)
    member = db.get(Member, member_id)
    if member is None:
        raise HTTPException(404, "부원을 찾을 수 없어요.")
    old_identity = (member.gen, member.name)
    new_identity = (data.gen, data.name)
    if old_identity == new_identity:
        return
    if {old_identity, new_identity} & (ADMINS | EXECUTIVES):
        raise HTTPException(409, "관리자·회장단 계정의 기수와 이름은 권한 목록과 함께 변경해야 해요.")
    log(db, actor, "부원", "수정", change_summary(f"{old_identity[0]}기 {old_identity[1]}", f"{data.gen}기 {data.name}"))
    member.gen, member.name = new_identity
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "같은 기수에 같은 이름이 이미 있어요.") from exc


@router.patch("/database/songs/{song_id}", status_code=204)
def edit_database_song(
    song_id: int, data: DatabaseNameEdit, db: Annotated[Session, Depends(get_db)], token: SessionCookie = None,
):
    actor = require_admin(db, token)
    song = db.get(Song, song_id)
    if song is None:
        raise HTTPException(404, "곡을 찾을 수 없어요.")
    log(db, actor, "곡", "수정", change_summary(song.title, data.name))
    song.title = data.name
    db.commit()


@router.patch("/database/shows/{show_id}", status_code=204)
def edit_database_show(
    show_id: int, data: DatabaseNameEdit, db: Annotated[Session, Depends(get_db)], token: SessionCookie = None,
):
    actor = require_admin(db, token)
    show = db.get(Show, show_id)
    if show is None:
        raise HTTPException(404, "공연을 찾을 수 없어요.")
    log(db, actor, "공연", "수정", change_summary(show.name, data.name))
    show.name = data.name
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "같은 이름의 공연이 이미 있어요.") from exc
