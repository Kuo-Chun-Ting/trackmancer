const apiOrigin = import.meta.env.VITE_API_ORIGIN || ''

type Deployment = Readonly<{ local: boolean; canSeparate: boolean; sharing: boolean }>
export let deployment: Deployment = { local: false, canSeparate: false, sharing: false }

export async function initDeployment(embedded: boolean): Promise<void> {
  // An exported exercise must stay offline even when served by a web server.
  if (embedded || location.protocol === 'file:') return
  if (apiOrigin) {
    deployment = { local: false, canSeparate: true, sharing: false }
    return
  }
  if (!['localhost', '127.0.0.1'].includes(location.hostname)) return
  try {
    const res = await fetch('/api/config', { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(4000) })
    if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) return
    const config = await res.json()
    if (typeof config?.sharing === 'boolean') {
      deployment = { local: true, canSeparate: true, sharing: config.sharing }
    }
  } catch {
    // Static previews have no local API. Playback and offline editing still work.
  }
}

export async function postAudio(path: string, body: BodyInit, signal?: AbortSignal): Promise<Response> {
  if (!deployment.canSeparate) throw new Error('此版本無法使用分離服務。')
  return fetch(apiOrigin + '/api/' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/octet-stream' },
    body, signal, redirect: 'error'
  })
}
