/** Id of an extension kit as a scene stores it: `x:<extension id>:<kit id>`. A scene keeps working when the extension is gone. */
export const KIT_KEY_RE = /^x:[a-z0-9][a-z0-9.-]{2,70}:[a-z0-9][a-z0-9-]{1,40}$/
export const kitKey = (extId: string, kitId: string) => `x:${extId}:${kitId}`
export function parseKitKey(key: string): { ext: string; id: string } | null {
  if (!KIT_KEY_RE.test(key)) return null
  const i = key.lastIndexOf(':')
  return { ext: key.slice(2, i), id: key.slice(i + 1) }
}
