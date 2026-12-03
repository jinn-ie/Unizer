import type { SetlistOrder, SetlistSong } from './setlist'

export interface SetlistTransition {
  memberId: number
  from: number
  to: number
  kind: '연곡' | '퐁당'
  length: number
}

// 곡 번호는 1부터 세고, 쉬는 시간 뒤에는 연속 기록을 새로 시작해요.
export function findTransition(
  tail: ReadonlySet<number>[], memberId: number, to: number,
): SetlistTransition | undefined {
  const last = tail.length - 1
  const gap = tail[last]?.has(memberId) ? 1 : tail[last - 1]?.has(memberId) ? 2 : 0
  if (!gap) return
  let length = 2
  for (let index = tail.length - 2 * gap; index >= 0; index -= gap) {
    if (!tail[index].has(memberId)) break
    if (gap === 2 && tail[index + 1].has(memberId)) break
    length += 1
  }
  return { memberId, from: to - gap, to, kind: gap === 1 ? '연곡' : '퐁당', length }
}

export function inspectSetlist(order: SetlistOrder, songs: SetlistSong[]): SetlistTransition[] {
  const casts = new Map(songs.map((song) => [song.id, new Set(song.memberIds)]))
  const breaks = new Set(order.breaksAfter)
  const found: SetlistTransition[] = []
  let tail: Set<number>[] = []
  order.songIds.forEach((id, index) => {
    if (breaks.has(index)) tail = []
    const cast = casts.get(id) ?? new Set<number>()
    for (const memberId of cast) {
      const transition = findTransition(tail, memberId, index + 1)
      if (transition) found.push(transition)
    }
    tail.push(cast)
  })
  return found
}

export function transitionScore(transition: SetlistTransition): number {
  if (transition.kind === '연곡') return [0, 0, 8, 30, 100][Math.min(transition.length, 4)]
  return transition.length >= 3 ? 15 : 2
}
