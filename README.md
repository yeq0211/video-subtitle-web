# 视频提取字幕 Web

一个本地运行的 Web 工具：

- 上传视频后，优先提取视频内嵌的文本字幕
- 如果没有可直接提取的文本字幕，则从音频转写生成字幕
- 支持本地 `faster-whisper`
- 也支持 OpenAI 兼容中转的音频转写与字幕润色

## 当前行为

截至 `2026-03-23`，项目默认优先使用你本机已经安装好的 FFmpeg / FFprobe，不再依赖 `node_modules` 内置二进制。

程序会按这个顺序查找：

1. `.env` / `.env.local` 中的 `FFMPEG_PATH` 和 `FFPROBE_PATH`
2. Windows 默认路径：
   - `C:\ffmpeg\bin\ffmpeg.exe`
   - `C:\ffmpeg\bin\ffprobe.exe`
3. 系统 `PATH` 中的 `ffmpeg` / `ffprobe`

如果都找不到，页面健康检查和启动脚本都会明确报错。

## 别人下载后如果没有 FFmpeg，怎么做

### Windows

任选一种方式：

1. 把 `ffmpeg.exe` 和 `ffprobe.exe` 放到：
   - `C:\ffmpeg\bin\`
2. 或者把 FFmpeg 加到系统 `PATH`
3. 或者在 `.env` / `.env.local` 中手动指定：

```env
FFMPEG_PATH=D:\tools\ffmpeg\bin\ffmpeg.exe
FFPROBE_PATH=D:\tools\ffmpeg\bin\ffprobe.exe
```

### macOS / Linux

任选一种方式：

1. 用系统包管理器安装 FFmpeg，并确保 `ffmpeg` / `ffprobe` 在 `PATH` 中
2. 或者在 `.env` / `.env.local` 中指定实际路径

示例：

```env
FFMPEG_PATH=/usr/local/bin/ffmpeg
FFPROBE_PATH=/usr/local/bin/ffprobe
```

## 启动

1. 安装 Node.js 18+
2. 安装依赖

```bash
npm install
```

3. 复制环境变量文件

```bash
copy .env.example .env
```

4. 按需修改 `.env`
5. 启动服务

```bash
npm run dev
```

6. 打开浏览器

```text
http://localhost:3000
```

## 转写模式

### 方案一：本地 Whisper

默认配置就是本地转写：

```env
TRANSCRIPTION_PROVIDER=local
ENABLE_POST_PROCESS=false
LOCAL_ASR_MODEL=large-v3
LOCAL_ASR_DEVICE=cuda
LOCAL_ASR_COMPUTE_TYPES=float16,int8_float16
```

还需要先安装 Python 依赖：

```bash
安装本地Whisper环境.bat
```

### 方案二：OpenAI 兼容中转

如果你想走中转 API，把这些变量填好：

```env
TRANSCRIPTION_PROVIDER=relay
AI_BASE_URL=
AI_API_KEY=
AI_TRANSCRIPTION_MODEL=gpt-4o-mini-transcribe
AI_POSTPROCESS_MODEL=gpt-5.4
ENABLE_POST_PROCESS=true
```

## 功能

- 自动探测内嵌字幕流
- 优先提取文本字幕流为 `VTT / SRT`
- 无文本字幕时抽取音频并转写
- 自动生成：
  - 网页预览字幕 `VTT`
  - 下载字幕 `SRT`
  - 纯文本稿

## 环境变量

| 变量 | 说明 | 默认值 |
| --- | --- | --- |
| `PORT` | Web 端口 | `3000` |
| `TRANSCRIPTION_PROVIDER` | `local` 或 `relay` | `local` |
| `FFMPEG_PATH` | FFmpeg 可执行文件路径 | 自动探测 |
| `FFPROBE_PATH` | FFprobe 可执行文件路径 | 自动探测 |
| `AI_BASE_URL` | 兼容中转根地址，建议带 `/v1` | - |
| `AI_API_KEY` | 中转 API Key | - |
| `AI_TRANSCRIPTION_MODEL` | 语音转写模型 | `gpt-4o-mini-transcribe` |
| `AI_POSTPROCESS_MODEL` | 字幕润色模型 | `gpt-5.4` |
| `ENABLE_POST_PROCESS` | 是否启用字幕润色 | `false` |
| `DEFAULT_LANGUAGE` | 固定语言，如 `zh` / `en` | 空 |
| `AUDIO_CHUNK_SECONDS` | 音频切片秒数 | `180` |
| `MAX_UPLOAD_MB` | 最大上传体积 | `800` |
| `PYTHON_BIN` | Python 启动命令 | `py` |
| `PYTHON_ARGS` | 额外 Python 参数 | 空 |
| `LOCAL_ASR_MODEL` | Whisper 模型名 | `large-v3` |
| `LOCAL_ASR_DEVICE` | 推理设备 | `cuda` |
| `LOCAL_ASR_COMPUTE_TYPES` | 计算精度回退链 | `float16,int8_float16` |
| `LOCAL_ASR_BEAM_SIZE` | 束搜索大小 | `5` |
| `LOCAL_ASR_DOWNLOAD_ROOT` | 模型缓存目录 | 空 |

## 启动脚本

- `一键启动.bat`
  - 自动安装 Node 依赖
  - 检查 FFmpeg / FFprobe 是否可用
  - 启动服务并打开浏览器
- `安装本地Whisper环境.bat`
  - 安装 `faster-whisper`
- `检查本地Whisper环境.bat`
  - 检查本地 Whisper 运行状态
- `预下载Whisper模型.bat`
  - 手动预下载模型

## 注意

- 这个仓库不会把 FFmpeg 二进制提交到 GitHub
- 图形字幕如 `hdmv_pgs_subtitle` 无法直接转成文本字幕时，会回退到音频转写
- API Key 只保存在服务端环境变量，不会写入前端静态文件
