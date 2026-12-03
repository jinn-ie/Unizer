import { useSyncExternalStore } from 'react'

// 같은 너비 기준을 데스크톱 레이아웃 CSS에서도 써요.
const desktopMedia = window.matchMedia('(min-width: 1024px)')

function subscribe(onChange: () => void) {
  desktopMedia.addEventListener('change', onChange)
  return () => desktopMedia.removeEventListener('change', onChange)
}

function getSnapshot() {
  return desktopMedia.matches
}

export function useDesktopLayout() {
  return useSyncExternalStore(subscribe, getSnapshot)
}
