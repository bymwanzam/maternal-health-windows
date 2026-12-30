// What differs between the website and the Windows app. On the website `platform` stays empty and
// everything works in the browser. The app (src/mobile/boot.js) fills it in before the pages start:
//   request(url, options)  answers the API calls (offline engine)     photo(url)   an account's picture
//   saveFile(blob, name)   saves an export on the device              unsent()     changes not sent yet
//   SyncBar, SyncPage      the synchronisation status                 device       'phone' or 'computer'

export const platform = {}

const listeners = { changed: new Set(), toast: new Set(), session: new Set() }
/** Events from the app: 'changed' (records were synchronised), 'toast' ({ message, tone }), 'session'. Never fired on the website. */
export function onPlatform(event, fn) {
  listeners[event].add(fn)
  return () => listeners[event].delete(fn)
}
export const firePlatform = (event, data) => listeners[event]?.forEach(fn => fn(data))

/** Downloads a file in the browser, or saves it on the phone. */
export async function saveBlob(blob, filename) {
  if (platform.saveFile) return platform.saveFile(blob, filename)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
