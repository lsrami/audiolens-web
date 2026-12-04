# AudioLens Web

[English](README.en.md) | 中文

独立的音频检查服务：波形、频谱、多通道分轨、播放、文件浏览与文本预览——
浏览器里完成，不依赖任何 AI 宿主。

移植脉络：[SimZhou/vscode-audiolens](https://github.com/SimZhou/vscode-audiolens)
（Apache-2.0）→ dsh-audiolens → AudioLens Web。上游渲染层（`src/upstream/`）
与 adapter/bridge 层零修改复用；本移植新增 HTTP 服务、单页 shell、文件树与文本预览。

## 快速开始

```bash
./install.sh                                  # 构建客户端 bundle（一次即可，幂等）
node lib/serve.mjs --free --host <本机IP> --port 8765 --no-open
```

打开打印出的 URL 即可。完整用法见 `skill/USAGE.md`
（该文档同时可作为任意 AI 助手的 skill 使用）。

## 启动模式

| 命令 | 首页 | 可访问范围 |
|---|---|---|
| `serve.mjs a.wav` | 直达 a.wav 查看器 | 其所在目录 |
| `serve.mjs a.wav --root DIR` | 直达 a.wav 查看器 | DIR |
| `serve.mjs --root DIR`（或位置参数给目录） | 目录浏览 | DIR |
| `serve.mjs --free [--root DIR]` | DIR 或 cwd | 全机只读 |

`--root` 决定默认落点目录，`--free` 决定访问范围，两者正交可叠加。
不给任何参数时默认 root = 启动时的工作目录。

常驻服务：`setsid nohup node lib/serve.mjs … > /tmp/audiolens-web.log 2>&1 < /dev/null &`
停止：`./install.sh --stop` 或 `pkill -f serve.mjs`。

## 功能

- **单页应用**：左侧文件树常驻 + 右侧内容区（目录 ↔ 查看器原地切换），
  hash 路由（`#file=` / `#text=` / `#dir=`），浏览器前进后退可用，URL 可分享
- **音频查看**：波形 + 频谱、多通道 mute/solo/增益/声像、选区分析、循环播放、
  raw PCM 参数面板、17 种界面语言
- **文本预览**：可拖动、八方向调整大小的悬浮窗（标注/manifest 对照音频看）
- **右键菜单**：复制路径 / 复制分享链接 / 下载 / 预览
- **面包屑导航**：长路径中间折叠、分段点击跳转、✎ 展开编辑（音频/文本/目录三态识别）
- 大文件（>32MB）自动 1MB 分块读取；路径白名单 + 符号链接逃逸校验

## 分享链接

- `http://<host>:<port>/#file=<绝对路径>` — 打开音频
- `http://<host>:<port>/#text=<绝对路径>` — 打开文本预览
- `http://<host>:<port>/#dir=<绝对路径>` — 打开目录

同网段可达 + 路径在白名单内即可直接点开。

## API

- `GET /list?dir=` → `{dirs, files, others}`
- `GET /stat?file=` → `{size}`
- `GET /bytes?file=&offset=&length=` → 原始字节
- `GET /text?file=` → 文本预览（5MB 截断）
- `GET /download?file=` → 附件下载

## 边界

wav/mp3/flac/ogg/opus + raw PCM；不支持 m4a/aac；只读服务；无鉴权——仅绑可信网络。
不做：编辑、多标签管理、Kaldi wav-ark、ffmpeg 转码（需要这些请用专门工具）。

## 开发

```bash
npm install
node scripts/build-client.mjs    # 重建 lib/client.js
npm test                         # 协议单元测试（14 个）
node scripts/browser-smoke.mjs   # 浏览器冒烟（需服务在 8765）
```

## 发布

打 `v*` tag 推送即触发 GitHub Actions（`.github/workflows/release.yml`）：
装依赖 → 构建 bundle → 跑测试 → `npm pack` 出 `audiolens-web-X.Y.Z.tgz`
挂到 Release（也可网页手动触发 workflow_dispatch）。

```bash
git tag v0.2.0 && git push origin v0.2.0
```

用户安装预构建包：
```bash
curl -L https://github.com/<owner>/audiolens-web/releases/download/v0.2.0/audiolens-web-0.2.0.tgz | tar xz
cd package && node lib/serve.mjs --free --host 0.0.0.0 --port 8765
```

## 许可证

Apache-2.0（上游 SimZhou/vscode-audiolens）。
