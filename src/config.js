import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';

function loadEnvFiles() {
  const envPath = path.resolve(process.cwd(), '.env');
  const envLocalPath = path.resolve(process.cwd(), '.env.local');
  const envExamplePath = path.resolve(process.cwd(), '.env.example');

  if (existsSync(envPath)) {
    dotenv.config({ path: envPath, quiet: true });
    if (existsSync(envLocalPath)) {
      dotenv.config({ path: envLocalPath, override: true, quiet: true });
      return '.env.local';
    }

    return '.env';
  }

  if (existsSync(envLocalPath)) {
    dotenv.config({ path: envLocalPath, quiet: true });
    return '.env.local';
  }

  if (existsSync(envExamplePath)) {
    dotenv.config({ path: envExamplePath, quiet: true });
    return '.env.example';
  }

  return null;
}

function stripWrappingQuotes(value) {
  return String(value || '')
    .trim()
    .replace(/^['"]|['"]$/g, '');
}

function toPositiveInteger(value, fallback, minimum = 1, maximum = Number.MAX_SAFE_INTEGER) {
  const parsed = Number.parseInt(value, 10);

  if (!Number.isFinite(parsed)) {
    return fallback;
  }

  return Math.min(Math.max(parsed, minimum), maximum);
}

function toBoolean(value, fallback) {
  if (typeof value !== 'string' || value.length === 0) {
    return fallback;
  }

  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

function trimTrailingSlash(value) {
  return stripWrappingQuotes(value).replace(/\/+$/, '');
}

export const loadedEnvFile = loadEnvFiles();

export const config = {
  port: toPositiveInteger(process.env.PORT, 3000, 1, 65535),
  tempRoot: process.env.TEMP_ROOT || path.join(os.tmpdir(), 'video-subtitle-web'),
  transcriptionProvider: (process.env.TRANSCRIPTION_PROVIDER || 'local').toLowerCase(),
  ffmpegPath: stripWrappingQuotes(process.env.FFMPEG_PATH || process.env.FFMPEG_BIN),
  ffprobePath: stripWrappingQuotes(process.env.FFPROBE_PATH),
  aiBaseUrl: trimTrailingSlash(process.env.AI_BASE_URL),
  aiApiKey: stripWrappingQuotes(process.env.AI_API_KEY),
  aiTranscriptionModel: process.env.AI_TRANSCRIPTION_MODEL || 'gpt-4o-mini-transcribe',
  aiPostProcessModel: process.env.AI_POSTPROCESS_MODEL || 'gpt-5.4',
  enablePostProcess: toBoolean(process.env.ENABLE_POST_PROCESS, false),
  defaultLanguage: process.env.DEFAULT_LANGUAGE || '',
  audioChunkSeconds: toPositiveInteger(process.env.AUDIO_CHUNK_SECONDS, 180, 30, 900),
  maxUploadMb: toPositiveInteger(process.env.MAX_UPLOAD_MB, 800, 50, 4096),
  pythonBin: stripWrappingQuotes(process.env.PYTHON_BIN) || 'py',
  pythonArgs: stripWrappingQuotes(process.env.PYTHON_ARGS),
  localAsrModel: stripWrappingQuotes(process.env.LOCAL_ASR_MODEL) || 'large-v3',
  localAsrDevice: stripWrappingQuotes(process.env.LOCAL_ASR_DEVICE) || 'cuda',
  localAsrComputeTypes: stripWrappingQuotes(process.env.LOCAL_ASR_COMPUTE_TYPES) || 'float16,int8_float16',
  localAsrBeamSize: toPositiveInteger(process.env.LOCAL_ASR_BEAM_SIZE, 5, 1, 10),
  localAsrDownloadRoot: stripWrappingQuotes(process.env.LOCAL_ASR_DOWNLOAD_ROOT),
};

config.maxUploadBytes = config.maxUploadMb * 1024 * 1024;

export function isAiConfigured() {
  return Boolean(config.aiBaseUrl && config.aiApiKey);
}

export function isLocalTranscriptionEnabled() {
  return config.transcriptionProvider === 'local';
}
