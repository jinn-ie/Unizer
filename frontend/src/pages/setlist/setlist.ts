export interface SetlistSong {
  id: number
  memberIds: number[]
}

export interface SetlistOptions {
  fixedPositions: Record<number, number>
  breakCount: number
  maxConsecutive?: number
  maxPong?: number
}

export interface SetlistOrder {
  songIds: number[]
  breaksAfter: number[]
}

export type SetlistResult =
  | ({ status: 'ready' } & SetlistOrder)
  | { status: 'impossible' }
  | { status: 'limit' }

export type SetlistRecommendations =
  | { status: 'ready'; orders: SetlistOrder[] }
  | Exclude<SetlistResult, { status: 'ready' }>

// 곡이 많으면 가능한 순서가 급격히 늘어나요. 한도에 걸리면 불가능으로 표시하지 않아요.
const MAX_SEARCH_STEPS = 150_000
const MAX_GROUP_SEARCH_STEPS = 10_000

function hasTooManyConflictingSongs(canFollow: number[][], maxBreaks: number): boolean {
  // 서로 붙일 수 없는 곡들의 사이마다 다른 곡이나 쉬는 시간이 하나씩 필요해요.
  const minimumGroupSize = Math.floor((canFollow.length + maxBreaks + 1) / 2) + 1
  const neighbors = canFollow.map((indexes) => new Set(indexes))
  let steps = 0

  function search(candidates: number[], groupSize: number): boolean {
    if (groupSize === minimumGroupSize) return true
    const needed = minimumGroupSize - groupSize

    for (let index = 0; index <= candidates.length - needed; index++) {
      if (steps === MAX_GROUP_SEARCH_STEPS) return false
      steps += 1
      const current = candidates[index]
      const conflicts = candidates.slice(index + 1).filter((next) => !neighbors[current].has(next))
      if (search(conflicts, groupSize + 1)) return true
    }
    return false
  }

  return search(canFollow.map((_, index) => index), 0)
}

export function makeRegularSetlist(
  songs: SetlistSong[],
  options: SetlistOptions = { fixedPositions: {}, breakCount: 0 },
): SetlistResult {
  const result = recommendSetlists(songs, options, 1)
  return result.status === 'ready' ? { status: 'ready', ...result.orders[0] } : result
}

export function recommendSetlists(
  songs: SetlistSong[],
  { fixedPositions, breakCount, maxConsecutive = 1, maxPong = 3 }: SetlistOptions,
  count = 10,
): SetlistRecommendations {
  const indexes = new Map(songs.map((song, index) => [song.id, index]))
  const fixedSlots = new Map<number, number>()
  for (const [songId, position] of Object.entries(fixedPositions)) {
    const index = indexes.get(Number(songId))
    if (index === undefined || !Number.isInteger(position) || position < 1 || position > songs.length ||
        fixedSlots.has(position - 1)) return { status: 'impossible' }
    fixedSlots.set(position - 1, index)
  }
  if (!Number.isInteger(breakCount) || breakCount < 0 || breakCount > Math.max(0, songs.length - 1)) {
    return { status: 'impossible' }
  }
  if (songs.length < 2) {
    return { status: 'ready', orders: [{ songIds: songs.map((song) => song.id), breaksAfter: [] }] }
  }

  const movable = songs.flatMap((song, index) => fixedPositions[song.id] === undefined ? [index] : [])
  const members = songs.map((song) => new Set(song.memberIds))
  const canFollow = members.map((cast, index) =>
    songs.flatMap((other, next) =>
      index !== next && !other.memberIds.some((member) => cast.has(member)) ? [next] : [],
    ),
  )

  // 이웃이 하나뿐인 곡은 첫 곡이나 마지막 곡이어야 해요.
  const endpoints = canFollow.flatMap((neighbors, index) => (neighbors.length === 1 ? [index] : []))
  const noBreakPathPossible = endpoints.length <= 2 && canFollow.every((neighbors) => neighbors.length > 0)
  if (maxConsecutive === 1 && !noBreakPathPossible && breakCount === 0) {
    return { status: 'impossible' }
  }
  if (maxConsecutive === 1 && hasTooManyConflictingSongs(canFollow, breakCount)) return { status: 'impossible' }

  // 다음에 놓을 수 있는 곡이 적은 후보부터 확인해요.
  const allowed = canFollow.map((neighbors) => new Set(neighbors))
  const choices = allowed.map((neighbors, current) => {
    const candidates = movable.filter((next) => next !== current).map((next) => ({
      next, cost: neighbors.has(next) ? 0 : 1,
    }))
    return candidates.sort((a, b) => a.cost - b.cost || canFollow[a.next].length - canFollow[b.next].length)
  })

  const bits = songs.map((_, index) => 1n << BigInt(index))
  const allSongs = (1n << BigInt(songs.length)) - 1n
  const neighborBits = canFollow.map((neighbors) => neighbors.reduce((mask, next) => mask | bits[next], 0n))
  const deadEnds = new Map<string, number>()
  const order: number[] = []
  const breaksAfter: number[] = []
  const recommendations = new Map<string, { order: SetlistOrder; score: number }>()
  let validPaths = 0
  let steps = 0

  function search(current: number, used: bigint, breaksLeft: number, tail: number[]): boolean {
    if (order.length === songs.length) {
      validPaths += 1
      const allBreaks = [...breaksAfter]
      // 연곡을 막고 남은 휴식은 아직 비어 있는 곡 사이에 고르게 넣어요.
      const openGaps = order.slice(1).map((_, index) => index + 1).filter((gap) => !allBreaks.includes(gap))
      const candidate = { songIds: order.map((index) => songs[index].id), breaksAfter: allBreaks }
      const useful = new Map<number, number>()
      for (const issue of inspectSetlist(candidate, songs)) {
        for (let gap = issue.from; gap < issue.to; gap++) {
          useful.set(gap, (useful.get(gap) ?? 0) + transitionScore(issue))
        }
      }
      const preferred = openGaps.filter((gap) => useful.has(gap))
        .sort((a, b) => (useful.get(b) ?? 0) - (useful.get(a) ?? 0)).slice(0, breaksLeft)
      allBreaks.push(...preferred)
      const remaining = openGaps.filter((gap) => !preferred.includes(gap))
      const extra = breaksLeft - preferred.length
      for (let index = 0; index < extra; index++) {
        const gapIndex = Math.floor((index + 0.5) * remaining.length / extra)
        allBreaks.push(remaining[gapIndex])
      }
      allBreaks.sort((a, b) => a - b)
      const score = inspectSetlist(candidate, songs).reduce((total, issue) => total + transitionScore(issue), 0)
      const key = candidate.songIds.join(',')
      if (score < (recommendations.get(key)?.score ?? Infinity)) recommendations.set(key, { order: candidate, score })
      return recommendations.size >= count * 3 || (count === 1 && score === 0)
    }
    const state = `${used}:${tail.join(',')}`
    if ((deadEnds.get(state) ?? -1) >= breaksLeft) return false
    if (steps === MAX_SEARCH_STEPS || validPaths >= count * 30) return true
    steps += 1

    // 쉴 수 없는 구간은 현재 곡에서 시작하는 연곡 없는 경로로 이어져야 해요.
    const remainingSongs = allSongs & ~used
    if (maxConsecutive === 1 && breaksLeft === 0) {
      const pathSongs = remainingSongs | bits[current]
      let endpointsLeft = 0
      for (let index = 0; index < songs.length; index++) {
        if ((remainingSongs & bits[index]) === 0n) continue
        const neighbors = neighborBits[index] & pathSongs
        if (neighbors === 0n || ((neighbors & (neighbors - 1n)) === 0n && ++endpointsLeft > 1)) {
          deadEnds.set(state, 0)
          return false
        }
      }
    }

    const previousCount = validPaths
    const fixed = fixedSlots.get(order.length)
    const candidates = fixed === undefined
      ? choices[current]
      : [{ next: fixed, cost: allowed[current].has(fixed) ? 0 : 1 }]
    const casts = tail.map((index) => members[index])
    const moves: { next: number; rest: boolean; score: number; exits: number }[] = []
    for (const { next } of candidates) {
      if ((used & bits[next]) !== 0n) continue
      let score = 0
      let valid = true
      for (const member of members[next]) {
        const issue = findTransition(casts, member, order.length + 1)
        if (!issue) continue
        if (issue.length > (issue.kind === '연곡' ? maxConsecutive : maxPong)) {
          valid = false
          break
        }
        score += transitionScore(issue)
      }
      let exits = 0
      for (let mask = neighborBits[next] & remainingSongs; mask; mask &= mask - 1n) exits += 1
      if (valid) moves.push({ next, rest: false, score, exits })
      if (breaksLeft) moves.push({ next, rest: true, score: 1, exits })
    }
    moves.sort((a, b) => {
      if (maxConsecutive === 1) return a.exits - b.exits || a.score - b.score
      return a.score - b.score || a.exits - b.exits
    })
    for (const { next, rest } of moves) {
      if (rest) breaksAfter.push(order.length)
      order.push(next)
      const nextTail = rest ? [next] : [...tail.slice(-5), next]
      if (search(next, used | bits[next], breaksLeft - Number(rest), nextTail)) return true
      order.pop()
      if (rest) breaksAfter.pop()
    }

    // 같은 상태에서 이만큼 쉬어도 실패했다면 더 적게 쉬어서 성공할 수 없어요.
    if (validPaths === previousCount) deadEnds.set(state, breaksLeft)
    return false
  }

  const fixedStart = fixedSlots.get(0)
  let starts = fixedStart === undefined ? movable : [fixedStart]
  // 고정 순서와 쉬는 시간이 없으면 끝 곡에서 시작해도 순서를 놓치지 않아요.
  if (maxConsecutive === 1 && breakCount === 0 && fixedSlots.size === 0 && endpoints.length > 0) {
    starts = count === 1 ? [endpoints[0]] : endpoints
  }
  for (const start of starts) {
    order.push(start)
    if (search(start, bits[start], breakCount, [start])) break
    order.pop()
  }
  if (recommendations.size) {
    const orders = [...recommendations.values()].sort((a, b) => a.score - b.score)
      .slice(0, count).map((entry) => entry.order)
    return { status: 'ready', orders }
  }
  return { status: steps === MAX_SEARCH_STEPS ? 'limit' : 'impossible' }
}
import { findTransition, inspectSetlist, transitionScore } from './transitions'
