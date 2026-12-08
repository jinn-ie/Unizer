from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Member, Reservation, ShowSong, Song, SongMember, TimetableSlot
from app.routers.auth import SessionCookie, logged_in_member
from app.schemas import ImportSong, PreviewSong, SongImportText, SongMemberRead, SongRead, SongUsage
from app.services.activity import change_summary, log
from app.song_import import build_preview

# 곡 + 곡에 참여하는 부원
# /api/songs 와 /api/song-members 두 갈래라서 prefix 는 공통 부분인 /api 까지만
# 보기는 누구나, 등록 · 수정 · 삭제는 회장단 · 관리자만
router = APIRouter(prefix="/api", tags=["곡"])


def require_manager(db: Session, token: str | None) -> Member:
    """곡 등록 · 수정 · 삭제는 회장단과 관리자만 (로그인 안 했으면 401, 권한이 없으면 403)"""
    member = logged_in_member(db, token)
    if not member.can_view_gen_timepick:
        raise HTTPException(403, "곡 등록 · 수정 · 삭제는 회장단과 관리자만 할 수 있어요.")
    return member


def get_or_404(db: Session, song_id: int) -> Song:
    song = db.get(Song, song_id)
    if song is None:
        raise HTTPException(404, "해당하는 곡이 없어요.")
    return song


def check_members(db: Session, s: ImportSong) -> None:
    """같은 부원이 두 번 들어 있거나, 없는 부원 번호가 있으면 거절 (등록 · 수정에서 같이 써요)"""
    ids = [m.member_id for m in s.members]
    if len(set(ids)) != len(ids):
        raise HTTPException(400, f"'{s.title}'에 같은 부원이 두 번 들어 있어요.")
    for m in s.members:
        if db.get(Member, m.member_id) is None:
            raise HTTPException(404, f"'{s.title}'에 없는 부원 번호({m.member_id})가 있어요.")


def count_usage(db: Session, song_id: int) -> SongUsage:
    """이 곡을 쓰는 연습 · 시간표 블록 · 공연이 몇 개인지 세기"""
    def count(column) -> int:
        return db.scalar(select(func.count()).where(column == song_id))

    return SongUsage(
        reservations=count(Reservation.song_id),
        slots=count(TimetableSlot.song_id),
        shows=count(ShowSong.song_id),
    )


@router.get("/songs", response_model=list[SongRead])                     # → GET /api/songs
def list_songs(db: Annotated[Session, Depends(get_db)]):
    stmt = select(Song).order_by(Song.id)
    return db.scalars(stmt).all()


@router.get("/song-members", response_model=list[SongMemberRead])        # → GET /api/song-members
def list_song_members(db: Annotated[Session, Depends(get_db)]):
    return db.scalars(select(SongMember)).all()


@router.post("/songs/import/preview", response_model=list[PreviewSong])  # → POST /api/songs/import/preview
def preview_song_import(data: SongImportText, db: Annotated[Session, Depends(get_db)], token: SessionCookie = None):
    """붙여넣은 글자를 파싱해서 확인용으로 돌려줌 (DB 에 저장 안 함. 등록 과정이라 권한은 같이 확인)"""
    require_manager(db, token)
    return build_preview(db, data.text)


@router.post("/songs/import", response_model=list[SongRead], status_code=201)   # → POST /api/songs/import
def import_songs(songs: list[ImportSong], db: Annotated[Session, Depends(get_db)], token: SessionCookie = None):
    """확인이 끝난 곡들을 한꺼번에 저장. 하나라도 문제가 있으면 전부 저장 안 함"""
    member = require_manager(db, token)
    created = []
    for s in songs:
        check_members(db, s)

        song = Song(title=s.title)
        db.add(song)
        db.add_all(SongMember(song=song, member_id=m.member_id, leader=m.leader) for m in s.members)
        created.append(song)

    titles = ", ".join(s.title for s in songs)
    log(db, member, "곡", "등록", f"{len(songs)}곡 · {titles}")
    db.commit()                 # 여기까지 오면 전부 한 번에 저장
    for song in created:
        db.refresh(song)
    return created


@router.get("/songs/{song_id}/usage", response_model=SongUsage)          # → GET /api/songs/{id}/usage
def song_usage(song_id: int, db: Annotated[Session, Depends(get_db)]):
    """삭제 전에 '연습 N건 · 시간표 블록 N개도 같이 지워져요'를 보여주려고 개수만 돌려줌"""
    get_or_404(db, song_id)
    return count_usage(db, song_id)


@router.put("/songs/{song_id}", response_model=SongRead)                 # → PUT /api/songs/{id}
def update_song(song_id: int, data: ImportSong, db: Annotated[Session, Depends(get_db)], token: SessionCookie = None):
    """제목 + 멤버(리더 포함)를 통째로 바꾸기. 등록할 때와 같은 모양(ImportSong)으로 받아요"""
    member = require_manager(db, token)
    song = get_or_404(db, song_id)
    check_members(db, data)

    # 기록용: 고치기 전 제목 · 인원
    before_count = db.scalar(select(func.count()).where(SongMember.song_id == song_id))
    before = f"'{song.title}' · {before_count}명"
    song.title = data.title

    # 멤버는 하나씩 비교하지 않고, 기존 줄을 다 지운 뒤 새로 넣어요 (리더 표시까지 한 번에 바뀜)
    db.execute(delete(SongMember).where(SongMember.song_id == song_id))
    db.add_all(SongMember(song_id=song_id, member_id=m.member_id, leader=m.leader) for m in data.members)

    log(db, member, "곡", "수정", change_summary(before, f"'{data.title}' · {len(data.members)}명"))
    db.commit()
    db.refresh(song)
    return song


@router.delete("/songs/{song_id}", status_code=204)                      # → DELETE /api/songs/{id}
def delete_song(song_id: int, db: Annotated[Session, Depends(get_db)], token: SessionCookie = None):
    """곡 삭제. 이 곡의 연습 · 시간표 블록 · 공연 연결 · 멤버도 같이 지워요"""
    member = require_manager(db, token)
    song = get_or_404(db, song_id)
    usage = count_usage(db, song_id)

    # 곡을 가리키는 줄(외래 키)이 남아 있으면 곡을 지울 수 없어서, 가리키는 쪽부터 지워요
    # 1. 연습 (시간표로 만든 연습도 song_id 가 같아서 여기서 같이 지워짐. 함께하는 부원 줄은 DB 가 CASCADE 로 지움)
    db.execute(delete(Reservation).where(Reservation.song_id == song_id))
    # 2. 시간표 블록 (시간표 자체는 남아요)
    db.execute(delete(TimetableSlot).where(TimetableSlot.song_id == song_id))
    # 3. 공연 ↔ 곡 연결 (공연 자체는 남아요), 곡 ↔ 부원 연결
    db.execute(delete(ShowSong).where(ShowSong.song_id == song_id))
    db.execute(delete(SongMember).where(SongMember.song_id == song_id))
    # 4. 마지막으로 곡
    db.delete(song)

    log(db, member, "곡", "삭제", f"'{song.title}' · 연습 {usage.reservations}건 · 시간표 블록 {usage.slots}개")
    db.commit()
