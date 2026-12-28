import { get } from '../ui'

const button = get<HTMLButtonElement>('#rememberClip')
const status = get('#savedStatus')

export function clearSaveOption(): void {
  button.hidden = true
  button.onclick = null
  status.textContent = ''
}

export function offerSave(id: string, source: File, saved: boolean): void {
  const render = (): void => {
    button.disabled = false
    button.hidden = false
    button.textContent = saved ? '移除此瀏覽器的副本' : '在此瀏覽器記住整份檔案'
    status.textContent = saved ? '下次貼上相同影片的連結時會自動載入。' : ''
  }
  const toggle = async (): Promise<void> => {
    button.disabled = true
    try {
      await access(id, saved ? null : source)
      if (button.onclick !== toggle) return
      saved = !saved
      render()
      if (!saved) status.textContent = '已移除副本，仍可使用目前的檔案。'
    } catch {
      if (button.onclick !== toggle) return
      button.disabled = false
      status.textContent = saved ? '無法移除副本，請檢查網站儲存權限。' : '無法儲存副本，仍可使用目前的檔案。'
    }
  }
  button.onclick = toggle
  render()
}

export async function readSaved(id: string): Promise<File | undefined> {
  return access(id).catch(() => undefined)
}

function access(id: string, file?: File | null): Promise<File | undefined> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('trackmancer', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('recordings')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      try {
        const tx = db.transaction('recordings', file === undefined ? 'readonly' : 'readwrite')
        const store = tx.objectStore('recordings')
        const action = file === undefined ? store.get(id) : file ? store.put(file, id) : store.delete(id)
        tx.onabort = () => reject(tx.error)
        tx.oncomplete = () => resolve(action.result instanceof File ? action.result : undefined)
      } catch (error) {
        reject(error)
      } finally {
        db.close()
      }
    }
  })
}
