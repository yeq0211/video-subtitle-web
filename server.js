import 'dotenv/config';

import express from 'express';
import multer from 'multer';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { config, isAiConfigured, isLocalTranscriptionEnabled, loadedEnvFile } from './src/config.js';
import { getFfmpegStatus } from './src/lib/ffmpeg.js';
import { createJobDirectory, removeTarget, sanitizeFilename } from './src/lib/fs-utils.js';
import { getLocalAsrStatus } from './src/services/local-asr.js';
import { getRelayCapabilities } from './src/services/openai-compatible.js';
import { processVideoFile } from './src/services/subtitle-pipeline.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.join(__dirname, 'public');

export async function createApp() {
  const uploadRoot = path.join(config.tempRoot, 'uploads');

  await mkdir(config.tempRoot, { recursive: true });
  await mkdir(uploadRoot, { recursive: true });

  const storage = multer.diskStorage({
    destination: (_request, _file, callback) => {
      callback(null, uploadRoot);
    },
    filename: (_request, file, callback) => {
      const safeName = sanitizeFilename(file.originalname || 'video');
      callback(null, `${Date.now()}-${safeName}`);
    },
  });

  const upload = multer({
    storage,
    limits: {
      fileSize: config.maxUploadBytes,
    },
  });

  const app = express();

  app.use(express.json({ limit: '1mb' }));
  app.use(express.static(publicDir));

  app.get('/api/health', async (_request, response) => {
    let relay = null;
    let localAsr = null;
    let ffmpeg = null;

    try {
      ffmpeg = await getFfmpegStatus();
    } catch (error) {
      ffmpeg = {
        ready: false,
        ffmpeg: {
          ready: false,
          command: config.ffmpegPath || 'ffmpeg',
          version: null,
          error: error.message,
        },
        ffprobe: {
          ready: false,
          command: config.ffprobePath || 'ffprobe',
          version: null,
          error: error.message,
        },
      };
    }

    if (isLocalTranscriptionEnabled()) {
      try {
        localAsr = await getLocalAsrStatus();
      } catch (error) {
        localAsr = {
          ready: false,
          error: error.message,
        };
      }
    } else if (isAiConfigured()) {
      try {
        relay = await getRelayCapabilities({
          baseUrl: config.aiBaseUrl,
          apiKey: config.aiApiKey,
          timeoutMs: 12000,
        });
      } catch (error) {
        relay = {
          models: [],
          audioModels: [],
          hasAudioModels: false,
          error: error.message,
        };
      }
    }

    response.json({
      ok: true,
      aiConfigured: isAiConfigured(),
      transcriptionProvider: config.transcriptionProvider,
      envSource: loadedEnvFile,
      relayModelCount: relay?.models?.length ?? null,
      relaySupportsAudio: relay?.hasAudioModels ?? null,
      relayAudioModels: relay?.audioModels ?? null,
      relayError: relay?.error ?? null,
      localAsrReady: localAsr?.ready ?? null,
      localAsrError: localAsr?.error ?? null,
      localAsrPython: localAsr?.python ?? null,
      localAsrDevice: config.localAsrDevice,
      localAsrModel: config.localAsrModel,
      ffmpegReady: ffmpeg?.ready ?? null,
      ffmpegCommand: ffmpeg?.ffmpeg?.command ?? null,
      ffmpegVersion: ffmpeg?.ffmpeg?.version ?? null,
      ffmpegError: ffmpeg?.ffmpeg?.error ?? null,
      ffprobeReady: ffmpeg?.ffprobe?.ready ?? null,
      ffprobeCommand: ffmpeg?.ffprobe?.command ?? null,
      ffprobeVersion: ffmpeg?.ffprobe?.version ?? null,
      ffprobeError: ffmpeg?.ffprobe?.error ?? null,
      transcriptionModel: config.aiTranscriptionModel,
      postProcessModel: config.aiPostProcessModel,
      postProcessEnabled: isLocalTranscriptionEnabled() ? false : config.enablePostProcess,
      chunkSeconds: config.audioChunkSeconds,
      maxUploadMb: config.maxUploadMb,
    });
  });

  app.post('/api/extract', upload.single('video'), async (request, response) => {
    const uploadedFile = request.file;

    if (!uploadedFile) {
      response.status(400).json({ ok: false, error: '请先上传视频文件。' });
      return;
    }

    const language = typeof request.body.language === 'string' ? request.body.language.trim() : '';
    const jobDir = await createJobDirectory(config.tempRoot);

    try {
      const result = await processVideoFile({
        videoPath: uploadedFile.path,
        originalName: uploadedFile.originalname,
        jobDir,
        language: language || config.defaultLanguage,
      });

      response.json({
        ok: true,
        ...result,
      });
    } catch (error) {
      response.status(error.statusCode ?? 500).json({
        ok: false,
        error: error.message || '处理失败，请稍后重试。',
      });
    } finally {
      await removeTarget(jobDir);
      await removeTarget(uploadedFile.path);
    }
  });

  app.use((error, _request, response, _next) => {
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      response.status(413).json({
        ok: false,
        error: `视频过大，当前上限为 ${config.maxUploadMb} MB。`,
      });
      return;
    }

    response.status(500).json({
      ok: false,
      error: error.message || '服务异常。',
    });
  });

  app.get('/{*path}', (_request, response) => {
    response.sendFile(path.join(publicDir, 'index.html'));
  });

  return app;
}

export async function startServer(port = config.port) {
  const app = await createApp();

  return new Promise((resolve) => {
    const server = app.listen(port, () => {
      console.log(`Video subtitle web is running at http://localhost:${port}`);
      resolve(server);
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  await startServer();
}
