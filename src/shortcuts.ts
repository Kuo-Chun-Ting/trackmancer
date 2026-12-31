type Toggle = () => void

// Slider handles are focusable for arrow keys, but have no Space action of their own.
function ownsSpace(target: HTMLElement, pointer: boolean): boolean {
  if (target.isContentEditable || target.closest('textarea, [role="textbox"]')) return true
  if (target.closest('input[type="range"], [role="slider"], .timeline button.move')) return false
  if (target.closest('input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"])')) return true
  return !pointer && !!target.closest('button, input, select, summary, a[href], [role="button"]')
}

// Resolve at keydown so an open editor can never start the underlying mix.
export function bindPlaybackShortcuts(resolve: () => Toggle | null): () => void {
  const controller = new AbortController()
  const {signal} = controller
  let pointer = false
  document.addEventListener('pointerdown', event => {
    if (event.button === 0) pointer = true
  }, {capture: true, signal})

  document.addEventListener('keydown', event => {
    if (event.key === 'Tab') pointer = false
    if ((event.code !== 'Space' && event.key !== ' ') || event.defaultPrevented || event.isComposing ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const target = event.target
    if (target instanceof HTMLElement && ownsSpace(target, pointer)) return
    const toggle = resolve()
    if (!toggle) return
    event.preventDefault()
    if (event.repeat || document.querySelector('.timeline[data-drag], input[type="range"]:active')) return
    // Release residual button focus after a pointer action, including a cancelled press.
    if (pointer && target instanceof HTMLElement && target.matches('button, select') && !target.closest('.clip-editor')) {
      target.blur()
    }
    toggle()
  }, {signal})
  return () => controller.abort()
}
