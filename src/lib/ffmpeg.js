import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';

import { config } from '../config.js';

const WINDOWS_DEFAULT_FFMPEG_PATH = path.win32.join('C:\\', 'ffmpeg', 'bin', 'ffmpeg.exe');
const WINDOWS_DEFAULT_FFPROBE_PATH = path.win32.join('C:\\', 'ffmpeg', 'bin', 'ffprobe.exe');

const TEXT_SUBTITLE_CODECS = new Set([
  'ass',
  'mov_text',
  'srt',
  'ssa',
  'subrip',
  'text',
  'ttml',
  'webvtt',
]);

const BITMAP_SUBTITLE_CODECS = new Set([
  'dvb_subtitle',
  'dvd_subtitle',
  'hdmv_pgs_subtitle',
  'pgssub',
  'xsub',
]);

function resolveBinaryCommand(explicitPath, defaultWindowsPath, fallbackCommand) {
  if (explicitPath) {
    return explicitPath;
  }

  if (process.platform === 'win32' && existsSync(defaultWindowsPath)) {
    return defaultWindowsPath;
  }

  return fallbackCommand;
}

export const ffmpegCommand = resolveBinaryCommand(config.ffmpegPath, WINDOWS_DEFAULT_FFMPEG_PATH, 'ffmpeg');
export const ffprobeCommand = resolveBinaryCommand(config.ffprobePath, WINDOWS_DEFAULT_FFPROBE_PATH, 'ffprobe');

function runProcess(commandPath, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(commandPath, args, { windowsHide: true });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve({ stdout, stderr });
        return;
      }

      const error = new Error(stderr || `${commandPath} exited with code ${code}`);
      error.exitCode = code;
      reject(error);
    });
  });
}

function extractVersionLine(output) {
  return String(output || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
}

async function probeBinary(commandPath) {
  try {
    const { stdout, stderr } = await runProcess(commandPath, ['-version']);

    return {
      ready: true,
      command: commandPath,
      version: extractVersionLine(stdout) || extractVersionLine(stderr) || null,
      error: null,
    };
  } catch (error) {
    return {
      ready: false,
      command: commandPath,
      version: null,
      error: error.message || String(error),
    };
  }
}

function buildMissingBinaryMessage(status) {
  const missing = [];

  if (!status.ffmpeg.ready) {
    missing.push(`FFmpeg (${status.ffmpeg.command})`);
  }

  if (!status.ffprobe.ready) {
    missing.push(`FFprobe (${status.ffprobe.command})`);
  }

  return [
    `未找到 ${missing.join('、')}。`,
    '请先安装 FFmpeg，或在 .env / .env.local 中设置 FFMPEG_PATH 与 FFPROBE_PATH。',
    'Windows 常见路径：C:\\ffmpeg\\bin\\ffmpeg.exe 和 C:\\ffmpeg\\bin\\ffprobe.exe。',
    'Linux / macOS 可将 ffmpeg 与 ffprobe 加入 PATH，或设置对应环境变量。',
  ].join(' ');
}

export async function getFfmpegStatus() {
  const [ffmpeg, ffprobe] = await Promise.all([probeBinary(ffmpegCommand), probeBinary(ffprobeCommand)]);

  return {
    ready: ffmpeg.ready && ffprobe.ready,
    ffmpeg,
    ffprobe,
  };
}

export async function ensureFfmpegRuntime() {
  const status = await getFfmpegStatus();

  if (status.ready) {
    return status;
  }

  throw new Error(buildMissingBinaryMessage(status));
}

export async function probeMedia(inputPath) {
  const { stdout } = await runProcess(ffprobeCommand, [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_streams',
    '-show_format',
    inputPath,
  ]);

  return JSON.parse(stdout);
}

export function getDurationSeconds(probeResult) {
  const value = probeResult?.format?.duration;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function listSubtitleStreams(probeResult) {
  return (probeResult?.streams || [])
    .filter((stream) => stream.codec_type === 'subtitle')
    .map((stream) => ({
      index: stream.index,
      codecName: stream.codec_name || '',
      language: stream.tags?.language || '',
      title: stream.tags?.title || '',
      defaultDisposition: stream.disposition?.default === 1,
      isTextBased: TEXT_SUBTITLE_CODECS.has(stream.codec_name || ''),
      isBitmapBased: BITMAP_SUBTITLE_CODECS.has(stream.codec_name || ''),
    }));
}

export function chooseSubtitleStream(streams, preferredLanguage = '') {
  const textStreams = streams.filter((stream) => stream.isTextBased);

  if (!textStreams.length) {
    return null;
  }

  const normalizedLanguage = preferredLanguage.toLowerCase();

  return [...textStreams].sort((left, right) => {
    const leftLanguageMatch = normalizedLanguage && left.language.toLowerCase() === normalizedLanguage ? 1 : 0;
    const rightLanguageMatch = normalizedLanguage && right.language.toLowerCase() === normalizedLanguage ? 1 : 0;

    return (
      rightLanguageMatch - leftLanguageMatch ||
      Number(right.defaultDisposition) - Number(left.defaultDisposition) ||
      left.index - right.index
    );
  })[0];
}

export async function extractSubtitleAsFormat(inputPath, streamIndex, outputPath, format) {
  await runProcess(ffmpegCommand, [
    '-y',
    '-v',
    'error',
    '-i',
    inputPath,
    '-map',
    `0:${streamIndex}`,
    '-vn',
    '-an',
    '-f',
    format,
    outputPath,
  ]);
}

export async function extractAudioChunk(inputPath, outputPath, options = {}) {
  const args = ['-y', '-v', 'error'];

  if (Number.isFinite(options.startSeconds) && options.startSeconds > 0) {
    args.push('-ss', `${options.startSeconds}`);
  }

  args.push('-i', inputPath);

  if (Number.isFinite(options.durationSeconds) && options.durationSeconds > 0) {
    args.push('-t', `${options.durationSeconds}`);
  }

  args.push('-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', outputPath);

  await runProcess(ffmpegCommand, args);
}
