from sqlalchemy import String, case, cast, func, select

from app.models import (
    AttendanceReason, AttendanceStatus, Member, Reservation, Show, ShowAttendance,
    ShowEvent, ShowEventKind, ShowSong, Song, SongMember, Space, Timetable,
)

# 관리자 화면에 필요한 필드만 명시적으로 조회해요.
DATA_MODELS = {
    "members": Member,
    "songs": Song,
    "shows": Show,
    "events": ShowEvent,
    "attendance": ShowAttendance,
    "reservations": Reservation,
    "timetables": Timetable,
}


def enum_text(column, choices):
    return case({entry.name: entry.value for entry in choices}, value=cast(column, String))


def database_views():
    song_cast = (
        select(SongMember.song_id, func.count().label("size")).group_by(SongMember.song_id).subquery()
    )
    show_songs = (
        select(ShowSong.show_id, func.count().label("size")).group_by(ShowSong.show_id).subquery()
    )
    event_name = func.coalesce(ShowEvent.title, enum_text(ShowEvent.kind, ShowEventKind))
    return {
        "members": (
            ["번호", "기수", "이름"],
            select(Member.id, Member.gen, Member.name),
            (Member.gen, Member.name, Member.id),
        ),
        "songs": (
            ["번호", "곡 이름", "출연자 수"],
            select(Song.id, Song.title, func.coalesce(song_cast.c.size, 0)).outerjoin(song_cast, song_cast.c.song_id == Song.id),
            (Song.title, Song.id),
        ),
        "shows": (
            ["번호", "공연 이름", "곡 수"],
            select(Show.id, Show.name, func.coalesce(show_songs.c.size, 0)).outerjoin(show_songs, show_songs.c.show_id == Show.id),
            (Show.id.desc(),),
        ),
        "events": (
            ["번호", "일정 이름", "시작", "종료", "연결 공연"],
            select(ShowEvent.id, event_name, ShowEvent.starts_at, ShowEvent.ends_at, Show.name)
            .outerjoin(Show, Show.id == ShowEvent.show_id),
            (ShowEvent.starts_at.desc(), ShowEvent.id.desc()),
        ),
        "attendance": (
            ["일정 번호", "일정 이름", "기수", "부원 이름", "상태", "사유", "부원 번호"],
            select(ShowEvent.id, event_name, Member.gen, Member.name,
                   enum_text(ShowAttendance.status, AttendanceStatus), enum_text(ShowAttendance.reason, AttendanceReason), Member.id)
            .select_from(ShowAttendance).join(ShowEvent, ShowEvent.id == ShowAttendance.event_id)
            .join(Member, Member.id == ShowAttendance.member_id),
            (ShowEvent.starts_at.desc(), ShowEvent.id.desc(), Member.gen, Member.name, Member.id),
        ),
        "reservations": (
            ["번호", "연습 이름", "공간", "시작", "종료"],
            select(
                Reservation.id, func.coalesce(Song.title, Reservation.title),
                enum_text(Reservation.space, Space), Reservation.start_at, Reservation.end_at,
            ).outerjoin(Song, Song.id == Reservation.song_id),
            (Reservation.start_at.desc(), Reservation.id.desc()),
        ),
        "timetables": (
            ["번호", "시간표 이름", "시작일", "종료일"],
            select(Timetable.id, Timetable.name, Timetable.starts_on, Timetable.ends_on),
            (Timetable.starts_on.desc(), Timetable.id.desc()),
        ),
    }
