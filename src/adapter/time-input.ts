/**
 * 时间输入桥：点击 #clock 变成可编辑输入，支持 `1.5` / `0:01.500` / `1:02.3`，
 * 以及 `start - end` 起止范围（设置选区 + 播放头跳到 start）。
 *
 * 上游零修改：通过 app 实例的私有成员访问（TS private 仅编译期），
 * 复用 setPlaybackPosition / selection / updateClock / updateSelectionAnalysis /
 * redrawVisuals，与 setSelectionFromPointer 的语义一致。
 */

interface AppLike {
  audioDuration(): number
  setPlaybackPosition(t: number): void
  updateClock(): void
  updateSelectionAnalysis(): void
  redrawVisuals(): void
  selection?: { start: number; end: number }
  playheadTime?: number
  dragPlayheadTime?: number
  selectionPlaybackEnd?: number
  isPlaybackPaused(): boolean
}

/** 解析 `90` / `1.5` / `0:01.5` / `1:02.300` / `1:02:03.4` 为秒。非法返回 null。 */
export function parseTime(s: string): number | null {
  const t = s.trim()
  if (!t) return null
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t)
  const m = t.match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/) || t.match(/^(\d+):(\d{1,2}(?:\.\d+)?)$/)
  if (!m) return null
  const parts = m.slice(1).filter(x => x !== undefined).map(Number)
  if (parts.some(n => Number.isNaN(n))) return null
  let sec = 0
  for (const p of parts) sec = sec * 60 + p
  return sec
}

export function installTimeInput(root: HTMLElement, app: AppLike): () => void {
  const clock = root.querySelector('#clock') as HTMLElement | null
  if (!clock) return () => {}
  clock.style.cursor = 'text'
  clock.title = 'Click to enter time (e.g. 1.5, 0:01.500, or 1.0 - 2.5 for a range)'

  let input: HTMLInputElement | null = null

  const close = () => {
    if (input) { const el = input; input = null; if (el.parentElement) el.remove() }
    clock.style.display = ''
  }

  const apply = (raw: string) => {
    const dur = app.audioDuration()
    if (!dur) return
    const range = raw.split(/\s*[-–~]\s*/)
    const clamp = (t: number) => Math.max(0, Math.min(t, dur))
    if (range.length === 2) {
      const a = parseTime(range[0]); const b = parseTime(range[1])
      if (a === null || b === null) return
      const start = clamp(Math.min(a, b)); const end = clamp(Math.max(a, b))
      if (end - start < 0.001) return
      // 与上游 setSelectionFromPointer 相同语义
      app.selection = { start, end }
      app.playheadTime = start
      app.dragPlayheadTime = undefined
      app.selectionPlaybackEnd = app.isPlaybackPaused() ? undefined : end
      app.setPlaybackPosition(start)
      app.updateClock()
      app.updateSelectionAnalysis()
      app.redrawVisuals()
    } else {
      const t = parseTime(raw)
      if (t === null) return
      app.setPlaybackPosition(clamp(t))
      app.updateClock()
    }
  }

  const onClick = () => {
    if (input) return
    clock.style.display = 'none'
    input = document.createElement('input')
    input.type = 'text'
    input.placeholder = '1.5 or 0:01.5 or 1.0 - 2.5'
    input.style.cssText = 'background:#1a1a1a;border:1px solid #3a5a7a;color:#fff;font:13px monospace;padding:2px 8px;border-radius:4px;width:200px'
    clock.parentElement!.insertBefore(input, clock)
    input.focus()
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { apply(input!.value); close() }
      else if (e.key === 'Escape') close()
      e.stopPropagation()
    })
    input.addEventListener('blur', () => close())
    e_stop()
  }
  // 阻止上游全局键盘快捷键在输入时触发
  const e_stop = () => {}
  clock.addEventListener('click', onClick)
  return () => { clock.removeEventListener('click', onClick); close() }
}
