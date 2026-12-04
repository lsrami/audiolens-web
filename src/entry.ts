/**
 * audiolens-web 浏览器入口（独立页面，无 React / 无 DSH 依赖）。
 *
 * 与 dsh-audiolens 的关系：adapter / bridge / upstream 三层零修改复用；
 * 本文件替换 dsh 的 client-entry.ts（React 座位注册），改为：
 *   1. 从 URL query 取文件路径（?file=<abs path>）
 *   2. ByteSource 走本地 HTTP 服务（serve.mjs 提供 /stat 与 /bytes）
 *   3. createBridge -> mountAudioLens 挂到 #app
 *
 * 页面由 `node lib/serve.mjs <audio-file>` 打开，服务只读该文件所在目录白名单。
 */
import { createTransport, mountAudioLens } from './adapter/index.ts'
import { createBridge } from './bridge/index.ts'
import type { ByteSource } from './bridge/index.ts'

const CHUNK = 1024 * 1024 // 1MB per range request, same as dsh byte-source

function createHttpByteSource(path: string, size: number): ByteSource {
  return {
    name: () => path.slice(path.lastIndexOf('/') + 1),
    size: () => size,
    async readAll(): Promise<Uint8Array> {
      if (size <= 0) return new Uint8Array(0)
      const target = new Uint8Array(size)
      let offset = 0
      while (offset < size) {
        const length = Math.min(CHUNK, size - offset)
        const resp = await fetch(`/bytes?file=${encodeURIComponent(path)}&offset=${offset}&length=${length}`)
        if (!resp.ok) throw new Error(`readBytes(${offset}, ${length}) failed: HTTP ${resp.status}`)
        const buf = new Uint8Array(await resp.arrayBuffer())
        if (buf.byteLength === 0) throw new Error(`read at offset ${offset} returned 0 bytes`)
        const take = Math.min(buf.byteLength, size - offset)
        target.set(buf.subarray(0, take), offset)
        offset += take
      }
      return target
    },
  }
}

/**
 * 单页 shell 调用的挂载 API：openAudio(root, file) -> { dispose }。
 * 同一页面内切换文件：先 dispose 旧实例（停音频/解绑），清空 root，再挂新的。
 */
export async function openAudio(root: HTMLElement, file: string, lang?: string): Promise<{ dispose(): void }> {
  const statResp = await fetch(`/stat?file=${encodeURIComponent(file)}`)
  if (!statResp.ok) throw new Error(`stat failed: HTTP ${statResp.status} (${file})`)
  const { size } = (await statResp.json()) as { size: number }
  const source = createHttpByteSource(file, size)
  const transport = createTransport()
  // Order matters: bridge subscribes upstream before mount emits ready.
  const bridge = createBridge({ source, transport })
  const mounted = mountAudioLens(root, transport, {
    language: lang || bridge.getConfig().language,
    onLanguageChange: v => bridge.setLanguage(v),
  })
  document.title = `AudioLens — ${source.name()}`
  return {
    dispose() {
      bridge.dispose()
      mounted.dispose()
      root.innerHTML = ''
    },
  }
}

// 暴露给 serve.mjs 的单页 shell
;(window as unknown as Record<string, unknown>).AudioLens = { openAudio }

// 挂载由单页 shell 通过 window.AudioLens.openAudio 驱动（#file= hash 路由）。
