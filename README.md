# 视频提取字幕 Web

一个本地可运行的 Web 工具：

- 上传视频后，优先读取视频内嵌字幕；
- 如果没有可直接提取的文本字幕，则从音频转写生成字幕；
- 转写走 OpenAI 兼容三方中转；
- 可选再用 `gpt-5.4` 对字幕做断句、标点和轻度纠错。

## 设计说明

截至 `2026-03-17`，OpenAI 官方模型页标注 `GPT-5.4` 的 `Audio` 能力为 `Not supported`，所以本项目采用两段式方案：

1. 音频转写：默认使用 `gpt-4o-mini-transcribe`（也可改成你的中转支持的转写模型）；
2. 字幕润色：默认使用 `gpt-5.4`，仅修正文案，不改时间轴。

如果你的三方中转只支持别的转写模型，把 `.env` 里的 `AI_TRANSCRIPTION_MODEL` 改掉即可。

## 启动

1. 安装依赖

```bash
npm install
```

2. 配置环境变量

复制 `.env.example` 为 `.env`，并填入：

- `AI_BASE_URL`
- `AI_API_KEY`
- `AI_TRANSCRIPTION_MODEL`
- `AI_POSTPROCESS_MODEL`

3. 启动服务

```bash
npm run dev
```

4. 打开浏览器

```text
http://localhost:3000
```

## 功能

- 自动探测内嵌字幕流；
- 优先提取文本字幕流为 `VTT/SRT`；
- 无文本字幕时切音频分段转写；
- 自动生成：
  - 网页预览字幕 `VTT`
  - 下载字幕 `SRT`
  - 纯文本稿

## 环境变量

| 变量 | 说明 | 默认值 |
| --- | --- | --- |
| `PORT` | Web 端口 | `3000` |
| `AI_BASE_URL` | 三方中转根地址，建议带 `/v1` | - |
| `AI_API_KEY` | 中转 API Key | - |
| `AI_TRANSCRIPTION_MODEL` | 语音转写模型 | `gpt-4o-mini-transcribe` |
| `AI_POSTPROCESS_MODEL` | 字幕润色模型 | `gpt-5.4` |
| `ENABLE_POST_PROCESS` | 是否启用 GPT-5.4 润色 | `true` |
| `DEFAULT_LANGUAGE` | 固定语言，如 `zh`、`en` | 空 |
| `AUDIO_CHUNK_SECONDS` | 音频切片秒数 | `180` |
| `MAX_UPLOAD_MB` | 最大上传体积 | `800` |

## 注意

- 已内置 `ffmpeg-static` / `ffprobe-static`，无需系统额外安装 FFmpeg；
- 图片字幕（如 `hdmv_pgs_subtitle`）无法直接转成网页文本字幕时，会回退到音频转写；
- 这是本地服务，API Key 仅保存在服务端环境变量中，不会写进前端静态文件。
