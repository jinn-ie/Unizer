import { recommendSetlists } from './setlist'
import type { SetlistOptions, SetlistSong } from './setlist'

self.onmessage = (event: MessageEvent<{ songs: SetlistSong[]; options: SetlistOptions }>) => {
  self.postMessage(recommendSetlists(event.data.songs, event.data.options))
}
