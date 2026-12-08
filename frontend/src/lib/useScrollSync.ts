import { useCallback, useRef } from 'react'

/** 스크롤 영역을 묶음에 넣는 함수. 돌려주는 함수를 부르면 묶음에서 빠져요. */
export type ScrollSync = (el: HTMLElement) => () => void

// 여러 스크롤 영역의 위아래 위치를 하나로 맞춰요.
// (타임픽 넓은 화면: 이 주 표를 스크롤하면 매주 표도 같은 시각으로 따라와요)
// 한쪽이 움직이면 나머지의 scrollTop 을 같은 값으로 바꿔요.
// 바뀐 쪽도 scroll 이벤트를 내지만, 이미 값이 같아서 더 바꾸지 않고 멈춰요.
export function useScrollSync(): ScrollSync {
  const group = useRef(new Set<HTMLElement>())

  return useCallback((el: HTMLElement) => {
    const others = group.current
    const onScroll = () => {
      for (const other of others) {
        // 소수점 차이로 서로 계속 바꾸지 않게 1px 미만 차이는 무시
        if (other !== el && Math.abs(other.scrollTop - el.scrollTop) >= 1) {
          other.scrollTop = el.scrollTop
        }
      }
    }
    others.add(el)
    el.addEventListener('scroll', onScroll)
    return () => {
      others.delete(el)
      el.removeEventListener('scroll', onScroll)
    }
  }, [])
}
