import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { config, isAiConfigured, isLocalTranscriptionEnabled } from '../config.js';
import {
  chooseSubtitleStream,
  ensureFfmpegRuntime,
  extractAudioChunk,
  extractSubtitleAsFormat,
  getDurationSeconds,
  listSubtitleStreams,
  probeMedia,
} from '../lib/ffmpeg.js';
import {
  approximateSegmentsFromText,
  normalizeSegments,
  segmentsToSrt,
  segmentsToText,
  segmentsToVtt,
  subtitlePayloadToText,
} from '../lib/subtitle-format.js';
import { transcribeWithLocalAsr } from './local-asr.js';
import { getRelayCapabilities, postProcessSegments, transcribeAudioFile } from './openai-compatible.js';

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function splitIntoChunks(totalDuration, chunkSeconds) {
  if (!Number.isFinite(totalDuration) || totalDuration <= 0) {
    return [{ startSeconds: 0, durationSeconds: undefined }];
  }

  const chunks = [];

  for (let cursor = 0; cursor < totalDuration; cursor += chunkSeconds) {
    chunks.push({
      startSeconds: cursor,
      durationSeconds: Math.min(chunkSeconds, totalDuration - cursor),
    });
  }

  return chunks;
}

function normalizeTranscriptionSegments(transcription, chunk) {
  if (Array.isArray(transcription?.segments) && transcription.segments.length) {
    return transcription.segments.map((segment, index) => ({
      id: `${chunk.startSeconds}-${index}`,
      start: Number(segment.start) + chunk.startSeconds,
      end: Number(segment.end) + chunk.startSeconds,
      text: segment.text || '',
    }));
  }

  const chunkEnd =
    Number.isFinite(chunk.durationSeconds) && chunk.durationSeconds > 0
      ? chunk.startSeconds + chunk.durationSeconds
      : chunk.startSeconds + config.audioChunkSeconds;

  return approximateSegmentsFromText(transcription?.text || '', chunk.startSeconds, chunkEnd);
}

async function tryExtractEmbeddedSubtitles(videoPath, jobDir, language) {
  const probeResult = await probeMedia(videoPath);
  const subtitleStreams = listSubtitleStreams(probeResult);
  const selectedStream = chooseSubtitleStream(subtitleStreams, language);

  if (!selectedStream) {
    return {
      found: false,
      probeResult,
      subtitleStreams,
    };
  }

  const vttPath = path.join(jobDir, 'embedded.vtt');
  const srtPath = path.join(jobDir, 'embedded.srt');

  try {
    await extractSubtitleAsFormat(videoPath, selectedStream.index, vttPath, 'webvtt');
    await extractSubtitleAsFormat(videoPath, selectedStream.index, srtPath, 'srt');
  } catch (error) {
    return {
      found: false,
      probeResult,
      subtitleStreams,
      extractionError: error.message || '内嵌字幕转换失败',
    };
  }

  const [vtt, srt] = await Promise.all([readFile(vttPath, 'utf8'), readFile(srtPath, 'utf8')]);

  return {
    found: true,
    probeResult,
    subtitleStreams,
    selectedStream,
    subtitles: {
      vtt,
      srt,
      text: subtitlePayloadToText(srt),
    },
  };
}

async function transcribeFromAudio(videoPath, probeResult, jobDir, language) {
  if (!isAiConfigured()) {
    throw createHttpError(400, '视频里没有可提取的文本字幕，且尚未配置 AI_BASE_URL / AI_API_KEY。');
  }

  const relay = await getRelayCapabilities({
    baseUrl: config.aiBaseUrl,
    apiKey: config.aiApiKey,
  });

  if (!relay.hasAudioModels) {
    throw createHttpError(
      400,
      `当前中转不支持音频转写：/v1/models 仅返回 ${relay.models.length} 个文本模型，未发现 whisper / transcribe / audio 模型，所以无法从视频音频生成字幕。请更换支持转写的中转，或把 AI_TRANSCRIPTION_MODEL 改为该中转实际支持的音频模型。`
    );
  }

  if (!relay.models.includes(config.aiTranscriptionModel)) {
    throw createHttpError(
      400,
      `当前中转未提供配置的转写模型 \`${config.aiTranscriptionModel}\`。该中转可见的音频模型有：${relay.audioModels.join(', ')}`
    );
  }

  const durationSeconds = getDurationSeconds(probeResult);
  const chunks = splitIntoChunks(durationSeconds, config.audioChunkSeconds);
  const textParts = [];
  const rawSegments = [];

  for (let index = 0; index < chunks.length; index += 1) {
    const chunk = chunks[index];
    const audioPath = path.join(jobDir, `audio-${index}.wav`);

    await extractAudioChunk(videoPath, audioPath, chunk);

    const transcription = await transcribeAudioFile(audioPath, {
      baseUrl: config.aiBaseUrl,
      apiKey: config.aiApiKey,
      model: config.aiTranscriptionModel,
      language,
    });

    textParts.push(transcription?.text || '');
    rawSegments.push(...normalizeTranscriptionSegments(transcription, chunk));
  }

  const normalized = normalizeSegments(rawSegments);
  const fallbackSegments =
    normalized.length > 0
      ? normalized
      : approximateSegmentsFromText(textParts.join(' '), 0, durationSeconds || chunks.length * config.audioChunkSeconds);

  let postProcessed = {
    used: false,
    segments: fallbackSegments,
    error: null,
  };

  try {
    postProcessed = await postProcessSegments(fallbackSegments, {
      enabled: config.enablePostProcess,
      baseUrl: config.aiBaseUrl,
      apiKey: config.aiApiKey,
      model: config.aiPostProcessModel,
    });
  } catch (error) {
    postProcessed = {
      used: false,
      segments: fallbackSegments,
      error: error.message || 'GPT-5.4 润色失败',
    };
  }

  const finalSegments = normalizeSegments(postProcessed.segments);

  return {
    source: 'audio_transcription',
    transcriptionProvider: 'relay',
    subtitles: {
      vtt: segmentsToVtt(finalSegments),
      srt: segmentsToSrt(finalSegments),
      text: segmentsToText(finalSegments),
    },
    ai: {
      transcriptionModel: config.aiTranscriptionModel,
      postProcessModel: config.aiPostProcessModel,
      postProcessed: postProcessed.used,
      postProcessError: postProcessed.error,
    },
  };
}

async function transcribeWithLocalProvider(videoPath, jobDir, language) {
  const audioPath = path.join(jobDir, 'audio-full.wav');
  await extractAudioChunk(videoPath, audioPath, {});

  let transcription;
  try {
    transcription = await transcribeWithLocalAsr({
      audioPath,
      language,
    });
  } catch (error) {
    throw createHttpError(
      500,
      `本地 Whisper 转写失败：${error.message}。请先手动运行 \`安装本地Whisper环境.bat\` 安装 Python 依赖。`
    );
  }

  const finalSegments = normalizeSegments(transcription?.segments || []);

  if (!finalSegments.length) {
    throw createHttpError(500, '本地 Whisper 未返回有效字幕片段。');
  }

  return {
    source: 'local_asr',
    transcriptionProvider: 'local',
    subtitles: {
      vtt: segmentsToVtt(finalSegments),
      srt: segmentsToSrt(finalSegments),
      text: segmentsToText(finalSegments),
    },
    ai: {
      transcriptionModel: transcription?.model || config.localAsrModel,
      postProcessModel: null,
      postProcessed: false,
      postProcessError: null,
    },
    localAsr: {
      language: transcription?.language || language || null,
      computeType: transcription?.compute_type || null,
      device: transcription?.device || config.localAsrDevice,
    },
  };
}

export async function processVideoFile({ videoPath, originalName, jobDir, language }) {
  await ensureFfmpegRuntime();

  const embedded = await tryExtractEmbeddedSubtitles(videoPath, jobDir, language);
  const durationSeconds = getDurationSeconds(embedded.probeResult);

  if (embedded.found) {
    return {
      source: 'embedded_subtitles',
      originalName,
      durationSeconds,
      subtitles: embedded.subtitles,
      transcriptionProvider: 'embedded',
      embeddedStreams: embedded.subtitleStreams,
      selectedStream: embedded.selectedStream,
      ai: {
        transcriptionModel: null,
        postProcessModel: null,
        postProcessed: false,
        postProcessError: null,
      },
    };
  }

  const transcribed = isLocalTranscriptionEnabled()
    ? await transcribeWithLocalProvider(videoPath, jobDir, language)
    : await transcribeFromAudio(videoPath, embedded.probeResult, jobDir, language);

  return {
    ...transcribed,
    originalName,
    durationSeconds,
    embeddedStreams: embedded.subtitleStreams,
    selectedStream: null,
    embeddedExtractionError: embedded.extractionError || null,
  };
}
