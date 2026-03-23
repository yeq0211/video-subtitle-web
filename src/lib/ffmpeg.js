import { spawn } from 'node:child_process';

import ffmpegPath from 'ffmpeg-static';
import ffprobe from 'ffprobe-static';

const ffprobePath = ffprobe.path;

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

export async function probeMedia(inputPath) {
  const { stdout } = await runProcess(ffprobePath, [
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
  await runProcess(ffmpegPath, [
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

  await runProcess(ffmpegPath, args);
}
