import { spawn } from 'node:child_process';
import path from 'node:path';

import { config } from '../config.js';

const scriptPath = path.join(process.cwd(), 'python', 'local_asr.py');

function splitArgs(value) {
  if (!value) {
    return [];
  }

  return String(value)
    .split(/\s+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function buildPythonInvocation() {
  return {
    command: config.pythonBin,
    args: [...splitArgs(config.pythonArgs), scriptPath],
  };
}

function runLocalAsr(mode, payload = {}, timeoutMs = 30 * 60 * 1000) {
  return new Promise((resolve, reject) => {
    const { command, args } = buildPythonInvocation();
    const child = spawn(command, [...args, '--mode', mode], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PYTHONUTF8: '1',
      },
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        child.kill();
        settled = true;
        reject(new Error('本地 Whisper 执行超时。'));
      }
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    child.on('error', (error) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        reject(error);
      }
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (settled) {
        return;
      }

      const trimmedStdout = stdout.trim();
      let parsed = null;

      if (trimmedStdout) {
        try {
          parsed = JSON.parse(trimmedStdout);
        } catch (error) {
          parsed = null;
        }
      }

      if (code === 0 && parsed) {
        settled = true;
        resolve(parsed);
        return;
      }

      const errorMessage =
        parsed?.error ||
        stderr.trim() ||
        stdout.trim() ||
        `本地 Whisper 执行失败，退出码 ${code ?? 'unknown'}。`;

      settled = true;
      reject(new Error(errorMessage));
    });

    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

export async function getLocalAsrStatus() {
  return runLocalAsr('health', {}, 30000);
}

export async function prefetchLocalAsrModel() {
  return runLocalAsr(
    'prefetch',
    {
      model: config.localAsrModel,
      device: config.localAsrDevice,
      compute_types: config.localAsrComputeTypes,
      download_root: config.localAsrDownloadRoot,
    },
    60 * 60 * 1000
  );
}

export async function transcribeWithLocalAsr({ audioPath, language }) {
  return runLocalAsr(
    'transcribe',
    {
      audio_path: audioPath,
      language,
      model: config.localAsrModel,
      device: config.localAsrDevice,
      compute_types: config.localAsrComputeTypes,
      beam_size: config.localAsrBeamSize,
      download_root: config.localAsrDownloadRoot,
    },
    60 * 60 * 1000
  );
}
