/**
 * 把 src/entry.ts 打成 lib/client.js（IIFE，独立页面直接 <script> 加载）。
 *
 * 与 dsh 版差异：无 React external（entry 不用 React）、无 __ModuleLoader__
 * 包装（不是 DSH 模块，是普通浏览器脚本）。adapter/bridge/upstream 零修改。
 */
import { build } from 'esbuild'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')

const result = await build({
  entryPoints: [resolve(root, 'src/entry.ts')],
  outfile: resolve(root, 'lib/client.js'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  minify: false,
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'warning',
  metafile: true,
})
mkdirSync(resolve(root, 'lib'), { recursive: true })
const size = readFileSync(resolve(root, 'lib/client.js')).length
console.log(`[build-client] lib/client.js ${size} bytes, ${Object.keys(result.metafile.inputs).length} modules`)
