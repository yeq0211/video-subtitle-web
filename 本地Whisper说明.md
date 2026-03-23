# 本地 Whisper 转写说明

这个项目支持两种字幕来源：

- 视频内嵌文本字幕：直接提取
- 无字幕视频：调用本地 `faster-whisper` 做音频转写

## 先决条件

本地转写依赖 FFmpeg / FFprobe，因为项目需要先从视频里抽音频。

程序会按以下顺序查找：

1. `.env` / `.env.local` 中的 `FFMPEG_PATH` 和 `FFPROBE_PATH`
2. Windows 默认路径：
   - `C:\ffmpeg\bin\ffmpeg.exe`
   - `C:\ffmpeg\bin\ffprobe.exe`
3. 系统 `PATH`

如果没有找到，请先安装 FFmpeg。

## 当前推荐配置

```env
TRANSCRIPTION_PROVIDER=local
ENABLE_POST_PROCESS=false
LOCAL_ASR_MODEL=large-v3
LOCAL_ASR_DEVICE=cuda
LOCAL_ASR_COMPUTE_TYPES=float16,int8_float16
```

如果 `large-v3` 显存不够，可以改成：

```env
LOCAL_ASR_MODEL=medium
```

## 你需要手动执行的步骤

1. 运行 `安装本地Whisper环境.bat`
2. 确认 FFmpeg / FFprobe 可用
3. 启动 Web：运行 `一键启动.bat`
4. 首次处理无字幕视频时，Whisper 模型会自动下载到本地缓存

## 可选环境变量

| 变量 | 说明 |
| --- | --- |
| `FFMPEG_PATH` | FFmpeg 可执行文件路径 |
| `FFPROBE_PATH` | FFprobe 可执行文件路径 |
| `PYTHON_BIN` | Python 启动命令，默认 `py` |
| `PYTHON_ARGS` | 额外 Python 参数 |
| `LOCAL_ASR_MODEL` | Whisper 模型，默认 `large-v3` |
| `LOCAL_ASR_DEVICE` | 推理设备，默认 `cuda` |
| `LOCAL_ASR_COMPUTE_TYPES` | 计算精度回退链，默认 `float16,int8_float16` |
| `LOCAL_ASR_BEAM_SIZE` | 束搜索大小，默认 `5` |
| `LOCAL_ASR_DOWNLOAD_ROOT` | 模型缓存目录，可留空 |

## 说明

- 本地转写默认不会再调用 GPT 做润色
- 输出的 `SRT / VTT` 时间轴来自 Whisper 原始分段
- 如果系统提示缺少 Python 包，先运行 `安装本地Whisper环境.bat`
- 如果 CUDA 显存不足，优先把 `LOCAL_ASR_MODEL` 改成 `medium`
