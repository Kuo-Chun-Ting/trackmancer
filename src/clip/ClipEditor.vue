<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { useClipPreview } from './useClipPreview'
import { formatElapsedTime as time } from './elapsedTime'
import { canRecordClip } from './access'
import { createPlayer, type ClipPlayer } from './player'
import { recordClip } from './record'
import { clipAt, horizontalStep, parseVideo, videoRange, MAX_AUDIO_SECONDS, type ClipRange, type VideoSelection } from './selection'
import PlaybackIcon from './PlaybackIcon.vue'
import ClipTimeline from './ClipTimeline.vue'

const props = defineProps<{
  initialLink: string
  uploadsAudio: boolean
  previous?: VideoSelection
  separate: (audio: AudioBuffer, title: string, selection: VideoSelection, whole: boolean) => Promise<void>
}>()
const emit = defineEmits<{
  back: []
  local: [link: string, range?: ClipRange]
}>()
const link = ref(props.initialLink)
const acappella = ref(props.previous?.acappella ?? false)
let settingsVideo = props.previous?.videoId
const previousPart = shallowRef<ClipRange>()
const whole = computed(() => range.value.start === 0 && range.value.end === duration.value)
const container = ref<HTMLElement>()
const field = ref<HTMLInputElement>()
const host = ref<HTMLElement>()
const videoId = ref<string>()
const duration = ref(0)
const range = shallowRef<ClipRange>({ start: 0, end: 0 })
const recordingPosition = ref<number>()
const error = ref('')
const messages: Record<string, string> = {
  'invalid': '請貼上完整的 YouTube 影片連結或短連結。',
  'unsupported': '無法選取直播或這部影片的片段。',
  'unavailable': '無法播放影片，請重試或換一個連結。',
  'youtube2': 'YouTube 無法辨識影片代碼（錯誤 2）。請重新複製影片網址。',
  'youtube5': 'YouTube 播放器載入失敗（錯誤 5）。請重新載入。',
  'youtube100': 'YouTube 找不到影片，或影片已設為私人（錯誤 100）。',
  'youtube101': 'YouTube 不允許在此頁嵌入這部影片（錯誤 101）。',
  'youtube150': 'YouTube 不允許在此頁嵌入這部影片（錯誤 150）。',
  'youtube153': 'YouTube 無法辨識播放來源（錯誤 153）。請用電腦版 Chrome 直接開啟練習室。',
  'autoplay': '瀏覽器阻止了自動播放。請按播放鍵試聽。',
  'source': '請確認影片並以正常速度播放。',
  'sync': '播放時間與錄音不同步。若有廣告或影片正在載入，請等播放恢復後再錄一次。',
  'interrupted': '錄製中斷，請留在這個分頁重新錄製。',
  'focus': '請將這個 Chrome 視窗切到最前面，再按一次「錄製」。',
  'share': '請分享目前分頁並勾選音訊。',
  'silent': '沒有錄到聲音，請確認分頁正在播放聲音後重試。',
  'incomplete': '錄音不完整，請重新錄製。',
  'invalidTime': '連結的時間超出可錄製範圍。請調整連結或重新選段。'
}
const player = shallowRef<ClipPlayer>()
const { position, previewing, pause, scrub, finishScrub, framePending, listen, seek, change, updatePreview, resetPreview } =
  useClipPreview(player, range, error)
const playLabel = computed(() => previewing.value ? '暫停' : '播放')
const recording = ref(false)
const lastTake = shallowRef<{ audio: AudioBuffer; title: string; range: ClipRange; volume: number }>()
/** Everything but recording works in every browser, so this is only said once recording is asked for. */
const unrecordable = ref(false)
const volumeHint = ref<number>()
let volumeTimer: ReturnType<typeof setTimeout> | undefined
const ready = ref(false)
let loading: AbortController | undefined
let take: AbortController | undefined
let timer: ReturnType<typeof setInterval> | undefined

onMounted(() => {
  if (props.previous) void load(props.previous.videoId, props.previous.range, props.previous.volume)
  else if (props.initialLink) loadLink()
  else field.value?.focus()
})
onBeforeUnmount(release)

function chooseWhole(): void {
  if (whole.value || duration.value > MAX_AUDIO_SECONDS) return
  previousPart.value = range.value
  relocate({ start: 0, end: duration.value }, false)
}

function choosePart(): void {
  if (!whole.value) return
  const length = Math.min(60, Math.max(1, Math.floor(duration.value / 2)))
  relocate(previousPart.value ?? clipAt(position.value, duration.value, length), false)
}

function relocate(next: ClipRange, resume: boolean): void {
  range.value = next
  seek(next.start, resume)
}

function focusPlayback(): void {
  const target = container.value?.querySelector<HTMLButtonElement>('.clip-listen') ?? container.value
  target?.focus({ preventScroll: true })
}

function returnToStart(resume: boolean): void {
  if (!resume && document.activeElement === container.value?.querySelector('.clip-stop')) focusPlayback()
  seek(range.value.start, resume)
}

function clearVolumeHint(): void {
  clearTimeout(volumeTimer)
  volumeHint.value = undefined
}

function adjustVolume(delta: number): void {
  const current = player.value
  if (!current || framePending.value) return
  // The iframe may not have reported the last change yet during key repeat.
  const level = Math.max(0, Math.min(100, (volumeHint.value ?? current.volume) + delta))
  current.volume = level
  volumeHint.value = level
  clearTimeout(volumeTimer)
  volumeTimer = setTimeout(clearVolumeHint, 1200)
}

function shortcut(event: KeyboardEvent): void {
  if (recording.value || !duration.value || event.metaKey || event.altKey || event.ctrlKey) return
  if (container.value?.querySelector('[data-drag]')) return
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    event.preventDefault()
    return adjustVolume(event.key === 'ArrowUp' ? 5 : -5)
  }
  if (event.target instanceof HTMLInputElement) return
  const step = horizontalStep(event)
  if (event.key !== 'Home' && !step) return
  event.preventDefault()
  if (event.key === 'Home') returnToStart(previewing.value)
  else seek(position.value + step)
}

function cancel(): void {
  take?.abort()
  take = undefined
  recording.value = false
  recordingPosition.value = undefined
  pause()
  void nextTick(() => {
    const retry = container.value?.querySelector<HTMLButtonElement>('#retryTake')
    if (retry) retry.focus({ preventScroll: true })
    else focusPlayback()
  })
}

function release(): void {
  clearVolumeHint()
  clearInterval(timer)
  loading?.abort()
  if (recording.value) cancel()
  player.value?.destroy()
  player.value = undefined
  host.value?.replaceChildren()
  videoId.value = undefined
  duration.value = 0
  ready.value = false
  range.value = { start: 0, end: 0 }
  previousPart.value = undefined
  lastTake.value = undefined
  resetPreview()
}

function reset(message = ''): void {
  release()
  error.value = message
  void nextTick(() => field.value?.focus())
}

function loadLink(): void {
  const video = parseVideo(link.value.trim())
  if (!video) { error.value = 'invalid'; return }
  try {
    const requested = videoRange(link.value)
    if (requested && (requested.end - requested.start < 1 || requested.end - requested.start > MAX_AUDIO_SECONDS)) {
      error.value = 'invalidTime'
      return
    }
    void load(video, requested)
  } catch {
    error.value = 'invalidTime'
  }
}

function updateDuration(seconds: number, requested?: ClipRange): void {
  if (!Number.isFinite(seconds) || seconds <= 0) return
  if (!duration.value) {
    if (!player.value?.valid || seconds < 1) return reset('unsupported')
    duration.value = seconds
    if (requested && requested.start + 1 > seconds) error.value = 'invalidTime'
    range.value = requested && requested.start + 1 <= seconds
      ? { start: requested.start, end: Math.min(requested.end, seconds) }
      : clipAt(0, seconds, 60)
    position.value = range.value.start
    return
  }
  // The player may replace a rounded cue duration after playback begins.
  if (Math.abs(duration.value - seconds) >= 1 || seconds < 1 || seconds === duration.value) return
  const throughEnd = range.value.end === duration.value && seconds - range.value.start <= MAX_AUDIO_SECONDS
  duration.value = seconds
  if (throughEnd) range.value = { start: Math.min(range.value.start, seconds - 1), end: seconds }
  else if (range.value.end > seconds) change({ start: Math.min(range.value.start, seconds - 1), end: seconds })
  if (previousPart.value && previousPart.value.end > seconds) previousPart.value = undefined
}

async function load(video: string, requested?: ClipRange, volume?: number): Promise<void> {
  if (video !== settingsVideo) acappella.value = false
  settingsVideo = video
  reset()
  const controller = new AbortController()
  loading = controller
  videoId.value = video
  await nextTick()
  if (controller.signal.aborted || !host.value) return
  const failed = (reason: string) => {
    if (controller.signal.aborted) return
    const message = Object.hasOwn(messages, reason) ? reason : 'unavailable'
    if (!player.value || !duration.value) return reset(message)
    cancel()
    error.value = message
  }
  function update(event?: ClipPlayer['state']): void {
    const current = player.value
    if (!current || recording.value || controller.signal.aborted) return
    updateDuration(current.duration, requested)
    updatePreview(event)
    if ((event === 'playing' || event === 'paused') && document.activeElement instanceof HTMLIFrameElement &&
        host.value?.contains(document.activeElement)) focusPlayback()
  }
  try {
    const current = await createPlayer(host.value, video, controller.signal, failed, update)
    if (controller.signal.aborted) return current.destroy()
    if (volume !== undefined) current.volume = volume
    player.value = current
    ready.value = true
    timer = setInterval(update, 40)
    update()
    container.value?.focus({ preventScroll: true })
  } catch (cause) { failed(cause instanceof Error ? cause.message : 'unavailable') }
}

async function separateTake(): Promise<void> {
  const take = lastTake.value
  if (!take || !videoId.value || !player.value) return
  pause()
  await props.separate(take.audio, take.title, {
    videoId: videoId.value, range: take.range, volume: take.volume, acappella: acappella.value
  }, whole.value)
}

async function record(): Promise<void> {
  if (!player.value || !videoId.value || !duration.value || framePending.value || recording.value) return
  if (!canRecordClip()) return refuse()
  recordingPosition.value = undefined
  pause()
  error.value = ''
  const selected = range.value
  const title = player.value.title
  const volume = player.value.volume
  clearVolumeHint()
  const controller = new AbortController()
  take = controller
  recording.value = true
  lastTake.value = undefined
  try {
    const audio = await recordClip(player.value, selected, {
      signal: controller.signal,
      progress: elapsed => { if (!controller.signal.aborted) recordingPosition.value = selected.start + elapsed },
    })
    if (!controller.signal.aborted) {
      updateDuration(player.value.duration)
      lastTake.value = { audio, title, range: range.value, volume }
      await separateTake()
    }
  } catch (cause) {
    if (controller.signal.aborted) return
    const message = cause instanceof Error ? cause.message : ''
    if (cause instanceof DOMException && cause.name === 'NotAllowedError') error.value = 'share'
    else if (cause instanceof DOMException && cause.name === 'InvalidStateError' && recordingPosition.value === undefined) error.value = 'focus'
    else error.value = ['share', 'silent', 'source', 'incomplete', 'sync'].includes(message) ? message : 'interrupted'
  } finally {
    if (take === controller) cancel()
  }
}

/** The video, the range and the position stay as they are. */
async function refuse(): Promise<void> {
  unrecordable.value = true
  await nextTick()
  const notice = container.value?.querySelector<HTMLElement>('.clip-notice')
  notice?.querySelector('button')?.focus({ preventScroll: true })
  notice?.scrollIntoView({ block: 'nearest' })
}
async function dismissNotice(): Promise<void> {
  unrecordable.value = false
  await nextTick()
  container.value?.querySelector<HTMLElement>('.clip-record')?.focus({ preventScroll: true })
}

function back(): void {
  if (unrecordable.value) return void dismissNotice()
  if (recording.value) cancel()
  else emit('back')
}
</script>

<template>
  <section ref="container" tabindex="-1" class="clip-editor" :class="{ selecting: videoId }" @keydown="shortcut" :aria-label="'YouTube 影片'" @keydown.esc.stop.prevent="back">
    <header>
      <button v-if="!recording" type="button" class="clip-back" @click="back">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>返回
      </button>
      <h2>{{ recording ? '錄製中' : videoId ? '選取片段' : 'YouTube 影片' }}</h2>
      <button v-if="videoId && !recording" type="button" @click="reset()">換連結</button>
    </header>
    <template v-if="!videoId">
      <form class="clip-link" novalidate @submit.prevent="loadLink">
        <input ref="field" v-model="link" type="url" :aria-label="'貼上 YouTube 連結'" :placeholder="'貼上 YouTube 連結'" autocomplete="off" @input="error = ''">
        <button class="primary" :disabled="!link.trim()">載入</button>
      </form>
    </template>
    <template v-else>
      <div class="clip-screen"><div ref="host" class="player-host" :inert="recording" /></div>
      <div class="clip-desk">
      <p v-if="!ready" role="status">正在載入影片…</p>
      <div v-else-if="!duration" class="clip-buttons">
        <button type="button" class="clip-listen" aria-keyshortcuts="Space" :aria-label="playLabel" @click="listen">
          <PlaybackIcon :playing="previewing" />
        </button>
        <span role="status">{{ previewing ? '正在載入影片…' : '請播放影片以取得片長。' }}</span>
      </div>
      <ClipTimeline v-else v-slot="{ length, dragging, head }" :range="range" :duration="duration" :disabled="recording" :playing="previewing"
        :position="recording ? recordingPosition ?? range.start : position"
        @scrub="scrub" @finish-scrub="finishScrub" @change="change" @seek="seek" @relocate="relocate">
        <div class="clip-buttons">
          <template v-if="recording">
            <span v-if="recordingPosition === undefined" role="status">請分享這個分頁和音訊，並留在本頁。</span>
            <strong v-else role="timer">{{ time(recordingPosition - range.start) }} / {{ time(length) }}</strong>
            <button type="button" class="clip-cancel" :aria-label="'取消錄製'" @click="cancel">取消錄製</button>
          </template>
          <template v-else>
            <button type="button" class="clip-listen" aria-keyshortcuts="Space" :disabled="dragging" :aria-label="playLabel" @click="listen">
              <PlaybackIcon :playing="previewing" />
            </button>
            <button type="button" class="clip-stop" :disabled="dragging || (!previewing && position === range.start)"
              :aria-label="'停止'" :aria-description="'停止並回到選段起點'" @click="returnToStart(false)">
              <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3" fill="currentColor" /></svg>
            </button>
            <span><time>{{ time(head) }}</time> / {{ time(duration) }}</span>
            <output>{{ volumeHint === undefined ? Math.round(length * 10) / 10 + ' 秒' : '音量 ' + volumeHint + '%' }}</output>
          </template>
          <!-- It stays down while recording. Disabling it would drop the focus, and Escape would no longer cancel. -->
          <button type="button" class="clip-record" :disabled="!recording && (dragging || framePending)" :aria-pressed="recording" :aria-disabled="recording"
            aria-label="錄製" aria-describedby="recordTip" @click="record">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="11" fill="none" stroke="currentColor" stroke-width="1.5" />
              <circle cx="12" cy="12" r="7.5" fill="currentColor" />
            </svg>
            <span v-if="!recording">錄製</span>
          </button>
        </div>
      </ClipTimeline>
      <div v-if="unrecordable" class="clip-notice" role="alertdialog" aria-label="錄製">
        <p>請用電腦版 Chrome 開啟練習室，分享這個分頁並勾選音訊。</p>
        <button type="button" :aria-label="'關閉'" @click="dismissNotice"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M6 18 18 6" /></svg></button>
      </div>
      </div>
    </template>
    <div class="clip-options" :inert="recording">
      <div v-if="videoId && duration" class="clip-settings">
        <div role="group" aria-label="錄製範圍">
          <button id="videoWhole" type="button" :aria-pressed="whole" :disabled="duration > MAX_AUDIO_SECONDS" @click="chooseWhole">整首</button>
          <button id="videoPart" type="button" :aria-pressed="!whole" @click="choosePart">選一段</button>
        </div>
        <details id="videoOptions">
          <summary>進階設定</summary>
          <label><input v-model="acappella" type="checkbox">清唱，沒有伴奏</label>
        </details>
      </div>
      <p v-if="videoId && duration > MAX_AUDIO_SECONDS">影片超過 10 分鐘，請拖曳選取要練的片段。</p>
      <p v-if="videoId" id="recordTip" class="clip-tip">請分享目前分頁和音訊。<template v-if="uploadsAudio">錄完會上傳選段音訊以分離聲部。</template>僅限獲准錄製及分離的內容。</p>
      <button v-if="!recording && lastTake?.range === range" id="retryTake" type="button"
        aria-description="沿用剛才的錄音" @click="separateTake">重試</button>
      <button type="button" id="youtubeLocal" @click="emit('local', link, duration && !whole ? range : undefined)">改用本機錄音</button>
    </div>
    <p v-if="error" class="clip-error" role="alert">{{ messages[error] }}</p>
  </section>
</template>

<style scoped>
.clip-editor { padding: 10px var(--gutter) 16px; outline: none; }
.selecting { padding-block: 6px 12px; }
.selecting header button { color: var(--label-2); font-weight: 400; }
.selecting header button:hover { color: var(--label); }
header { padding: 0; height: auto; gap: 4px; border: 0; display: grid; min-height: 44px; grid-template-columns: 1fr auto 1fr; align-items: center; margin-bottom: 9px; }
h2 { grid-column: 2; font-size: 17px; margin: 0; letter-spacing: -.02em; }
button, input { color: var(--label); font: inherit; background: var(--fill); border: none; border-radius: 7px; min-height: 44px; font-size: 15px; }
button { width: auto; height: auto; padding: 0 16px; cursor: pointer; font-weight: 550; }
header button { color: var(--accent); background: transparent; padding: 0; font-size: 14px; }
header button { justify-self: end; }
header .clip-back { justify-self: start; margin-left: -4px; display: flex; align-items: center; }
.clip-back svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; }
.clip-link, .clip-buttons { display: flex; gap: 10px; }
.clip-link input { padding: 0 12px; flex: 1; min-width: 0; border-radius: 12px; }
.clip-link button { border-radius: 12px; }
.player-host { width: 100%; min-height: 200px; aspect-ratio: 16/9; background: var(--fill); border-radius: 12px; overflow: hidden; }
.player-host :deep(iframe) { border: none; display: block; width: 100%; height: 100%; min-height: 200px; }
.clip-buttons { margin-top: 18px; align-items: center; font-size: 13px; color: var(--label-2); font-variant-numeric: tabular-nums; }
.clip-buttons button { background: transparent; min-height: 36px; height: 36px; padding: 0; }
.clip-buttons :is(.clip-listen,.clip-record) { width: 36px; display: grid; place-items: center; }
.clip-buttons .clip-listen { background: var(--fill); margin-left: 0; }
.clip-buttons .clip-stop { width: 32px; height: 32px; min-height: 32px; margin-left: -4px; display: grid; place-items: center; background: var(--fill); }
.clip-stop svg { width: 14px; height: 14px; }
.clip-buttons .clip-stop:disabled { color: var(--label-3); opacity: 1; }
.clip-buttons .clip-record { color: #ff826c; }
.clip-buttons .clip-record[aria-pressed=false] {
  flex: none; width: auto; padding-inline: 12px; display: flex; gap: 7px;
  background: #ee785e; color: #190e0c; font-size: 14px;
}
.clip-buttons .clip-record[aria-pressed=false]:enabled:hover { background: #ff8c71; }
.clip-buttons .clip-record[aria-pressed=false] svg { width: 18px; height: 18px; }
.clip-listen svg { width: 20px; height: 20px; }
.clip-record svg { width: 24px; height: 24px; }
.clip-listen:enabled:hover, .clip-stop:enabled:hover, .clip-record:enabled:hover { background: var(--fill-2); }
output { width: auto; font-size: 13px; font-weight: 400; }
output, .clip-cancel { margin-left: auto; }
.clip-cancel { color: var(--label-2); font-size: 14px; }
.clip-cancel:hover { color: var(--label); }
time, strong { color: var(--label); font-size: 14px; font-weight: 550; }
.clip-buttons .clip-record[aria-pressed=true] { background-color: var(--fill-2); cursor: default; }
.clip-record[aria-pressed=true] svg { animation: glow 2.4s ease-in-out infinite; }
@keyframes glow { 50% { opacity: .45; } }
@media (prefers-reduced-motion: reduce) { .clip-record[aria-pressed=true] svg { animation: none; } }
.primary { background: var(--accent-fill); color: #19191b; }
.primary:enabled:hover { background: var(--accent-fill-hover); }
button:disabled { opacity: .5; cursor: default; }
button:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
p { text-align: center; font-size: 13px; line-height: 1.5; color: var(--label-2); margin: 12px 0 0; }
.clip-error { color: var(--danger); }
.clip-notice { display: flex; margin-top: 14px; align-items: center; gap: 12px; border-radius: 12px; background: var(--fill); }
.clip-notice p { flex: 1; margin: 0; padding: 10px 0 10px 16px; color: var(--label); font-size: 14px; text-align: left; }
.clip-notice button { display: grid; width: 44px; flex: none; padding: 0; place-items: center; background: transparent; }
.clip-notice svg { width: 18px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; }
@media(max-width: 390px) { .clip-editor { padding-inline: 14px; } }
.clip-options[inert] { visibility:hidden }
.clip-settings, .clip-settings label { display:flex; align-items:center; gap:6px; }
.clip-settings { margin-top:14px; justify-content:space-between; flex-wrap:wrap; }
.clip-settings div { display:flex; gap:3px; padding:3px; border-radius:10px; background:var(--fill); }
.clip-settings button { font-size:14px; min-height:34px; border-radius:8px; padding:0 15px; }
.clip-settings [aria-pressed=true] { color:#201e1d; background:#eee6d7; box-shadow:0 1px 3px #0002; }
.clip-settings label { font-size:14px; }
.clip-settings input { appearance: auto; accent-color:var(--accent); margin:0; width:18px; height:18px; min-height:0; }
#videoOptions { text-align: right; color: var(--label-2); font-size: 13px; }
#videoOptions summary { cursor: pointer; padding-block: 10px; }
#videoOptions label { color: var(--label); padding-block: 6px; }
.clip-settings:has(details[open]) { align-items: flex-start; }
#retryTake { display: block; margin: 10px auto 0; min-height: 36px; font-size: 14px; }
#youtubeLocal { display:block; margin:6px auto 0; background:none; color:var(--accent); font-size:13px; min-height:32px; }
@media(max-width:415px) {
  .clip-buttons { gap:5px; }
  .clip-buttons .clip-record[aria-pressed=false] { gap: 4px; padding-inline: 8px; font-size: 13px; }
  .clip-buttons > span:not([role=status]), .clip-buttons output { flex: none; white-space: nowrap; }
  .clip-buttons:has(.clip-record[aria-pressed=false]) { flex-wrap: wrap; }
  .clip-settings details[open] { margin-left: auto; }
  .clip-settings button { padding:0 9px; }
  .clip-buttons time, .clip-buttons strong, .clip-buttons output { font-size:12px; }
}
@media(max-width:365px) {
  .clip-buttons .clip-record[aria-pressed=false] svg { display:none; }
}
</style>
