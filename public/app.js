const serviceStatus = document.querySelector('#serviceStatus');
const extractForm = document.querySelector('#extractForm');
const videoInput = document.querySelector('#videoInput');
const languageInput = document.querySelector('#languageInput');
const submitButton = document.querySelector('#submitButton');
const previewPanel = document.querySelector('#previewPanel');
const resultPanel = document.querySelector('#resultPanel');
const messagePanel = document.querySelector('#messagePanel');
const messageText = document.querySelector('#messageText');
const sourceBadge = document.querySelector('#sourceBadge');
const durationText = document.querySelector('#durationText');
const metaInfo = document.querySelector('#metaInfo');
const videoPreview = document.querySelector('#videoPreview');
const vttOutput = document.querySelector('#vttOutput');
const srtOutput = document.querySelector('#srtOutput');
const textOutput = document.querySelector('#textOutput');
const downloadVtt = document.querySelector('#downloadVtt');
const downloadSrt = document.querySelector('#downloadSrt');
const copyText = document.querySelector('#copyText');
const tabs = Array.from(document.querySelectorAll('.tab'));

let currentResult = null;
let videoObjectUrl = '';
let trackObjectUrl = '';

function showMessage(message, isError = false) {
  messagePanel.classList.remove('hidden');
  messageText.textContent = message;
  messageText.style.color = isError ? '#fecaca' : '#e2e8f0';
}

function clearMessage() {
  messagePanel.classList.add('hidden');
  messageText.textContent = '';
}

function setStatus(text, kind = 'muted') {
  serviceStatus.textContent = text;
  serviceStatus.className = 'badge';

  if (kind === 'success') {
    return;
  }

  if (kind === 'warning') {
    serviceStatus.classList.add('badge-warning');
    return;
  }

  if (kind === 'danger') {
    serviceStatus.classList.add('badge-danger');
    return;
  }

  serviceStatus.classList.add('badge-muted');
}

function buildFfmpegErrorMessage(data) {
  const missing = [];

  if (data.ffmpegReady === false) {
    missing.push(`FFmpeg (${data.ffmpegCommand || 'ffmpeg'})`);
  }

  if (data.ffprobeReady === false) {
    missing.push(`FFprobe (${data.ffprobeCommand || 'ffprobe'})`);
  }

  const details = [data.ffmpegError, data.ffprobeError].filter(Boolean).join('；');

  return `${missing.join(' / ')} 未就绪。请先安装 FFmpeg，或在 .env / .env.local 中设置 FFMPEG_PATH 与 FFPROBE_PATH。Windows 常见路径：C:\\ffmpeg\\bin\\ffmpeg.exe 与 C:\\ffmpeg\\bin\\ffprobe.exe。${details ? ` 详细信息：${details}` : ''}`;
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return '时长未知';
  }

  const totalSeconds = Math.round(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const remainder = totalSeconds % 60;

  if (hours > 0) {
    return `时长 ${hours}小时 ${minutes}分 ${remainder}秒`;
  }

  return `时长 ${minutes}分 ${remainder}秒`;
}

function resolveSourceLabel(result) {
  if (result.source === 'embedded_subtitles') {
    return '内嵌字幕提取';
  }

  if (result.transcriptionProvider === 'local' || result.source === 'local_asr') {
    return '本地 Whisper 转写';
  }

  return '音频转写生成';
}

function renderMeta(result) {
  const cards = [
    {
      title: '字幕来源',
      value: resolveSourceLabel(result),
    },
    {
      title: '转写模型',
      value: result.ai?.transcriptionModel || '未使用',
    },
    {
      title: '计算设备',
      value: result.localAsr?.device
        ? `${result.localAsr.device}${result.localAsr.computeType ? ` / ${result.localAsr.computeType}` : ''}`
        : '未使用',
    },
    {
      title: '润色状态',
      value: result.ai?.postProcessError ? `已跳过：${result.ai.postProcessError}` : result.ai?.postProcessed ? '已完成' : '未使用',
    },
    {
      title: '字幕流信息',
      value: result.selectedStream
        ? `#${result.selectedStream.index} / ${result.selectedStream.codecName}${result.selectedStream.language ? ` / ${result.selectedStream.language}` : ''}`
        : result.embeddedStreams?.length
          ? result.embeddedExtractionError || '存在但不可直接转文本，已回退到转写'
          : '未发现',
    },
  ];

  metaInfo.innerHTML = cards
    .map(
      (card) => `
        <article class="meta-card">
          <strong>${card.title}</strong>
          <span>${card.value}</span>
        </article>
      `
    )
    .join('');
}

function downloadText(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function attachTrack(vttContent) {
  if (trackObjectUrl) {
    URL.revokeObjectURL(trackObjectUrl);
    trackObjectUrl = '';
  }

  const track = videoPreview.querySelector('track');
  if (track) {
    track.remove();
  }

  if (!vttContent) {
    return;
  }

  trackObjectUrl = URL.createObjectURL(new Blob([vttContent], { type: 'text/vtt' }));
  const trackElement = document.createElement('track');
  trackElement.kind = 'subtitles';
  trackElement.label = '提取字幕';
  trackElement.srclang = languageInput.value.trim() || 'zh';
  trackElement.src = trackObjectUrl;
  trackElement.default = true;
  videoPreview.appendChild(trackElement);
}

function renderResult(result) {
  currentResult = result;
  clearMessage();
  resultPanel.classList.remove('hidden');
  sourceBadge.textContent = result.source === 'embedded_subtitles' ? '内嵌字幕' : result.transcriptionProvider === 'local' ? '本地转写' : 'AI 转写';
  durationText.textContent = formatDuration(result.durationSeconds);
  renderMeta(result);
  vttOutput.textContent = result.subtitles.vtt || '';
  srtOutput.textContent = result.subtitles.srt || '';
  textOutput.textContent = result.subtitles.text || '';
  attachTrack(result.subtitles.vtt);
}

async function fetchHealth() {
  try {
    const response = await fetch('/api/health');
    const data = await response.json();

    if (!data.ok) {
      throw new Error('health failed');
    }

    if (data.ffmpegReady === false || data.ffprobeReady === false) {
      setStatus('FFmpeg 未就绪', 'danger');
      showMessage(buildFfmpegErrorMessage(data), true);
      return;
    }

    if (data.transcriptionProvider === 'local') {
      if (data.localAsrReady) {
        setStatus(`本地转写已就绪 · ${data.localAsrModel} / ${data.localAsrDevice}${data.envSource ? ` · ${data.envSource}` : ''}`, 'success');
      } else {
        setStatus(`本地转写未就绪 · ${data.envSource || 'env'}`, 'warning');
        if (data.localAsrError) {
          showMessage(`本地 Whisper 尚未就绪：${data.localAsrError}`, true);
        }
      }
      return;
    }

    if (data.aiConfigured && data.relaySupportsAudio === false) {
      setStatus(
        data.relayError
          ? `AI 已连接，但中转异常 · ${data.envSource || 'env'}`
          : `AI 已连接，但当前中转不支持音频转写 · ${data.envSource || 'env'}`,
        'warning'
      );
      return;
    }

    setStatus(
      data.aiConfigured
        ? `可转写 · ${data.transcriptionModel} / ${data.postProcessModel}${data.envSource ? ` · ${data.envSource}` : ''}`
        : `仅内嵌字幕提取（未配置 AI${data.envSource ? `，已读取 ${data.envSource}` : ''}）`,
      data.aiConfigured ? 'success' : 'warning'
    );
  } catch (error) {
    setStatus('服务状态异常', 'danger');
  }
}

videoInput.addEventListener('change', () => {
  const file = videoInput.files?.[0];

  if (!file) {
    return;
  }

  previewPanel.classList.remove('hidden');

  if (videoObjectUrl) {
    URL.revokeObjectURL(videoObjectUrl);
  }

  videoObjectUrl = URL.createObjectURL(file);
  videoPreview.src = videoObjectUrl;
  videoPreview.load();
});

extractForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  const file = videoInput.files?.[0];
  if (!file) {
    showMessage('请先选择一个视频文件。', true);
    return;
  }

  clearMessage();
  submitButton.disabled = true;
  submitButton.textContent = '处理中...';

  try {
    const formData = new FormData();
    formData.append('video', file);
    formData.append('language', languageInput.value.trim());

    const response = await fetch('/api/extract', {
      method: 'POST',
      body: formData,
    });

    const data = await response.json();

    if (!response.ok || !data.ok) {
      throw new Error(data.error || '处理失败。');
    }

    renderResult(data);
    showMessage('字幕处理完成，可以直接预览、下载或复制。');
  } catch (error) {
    showMessage(error.message || '处理失败。', true);
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = '开始提取字幕';
  }
});

tabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    tabs.forEach((item) => item.classList.remove('active'));
    tab.classList.add('active');
    [vttOutput, srtOutput, textOutput].forEach((panel) => panel.classList.add('hidden'));
    document.querySelector(`#${tab.dataset.target}`).classList.remove('hidden');
  });
});

downloadVtt.addEventListener('click', () => {
  if (!currentResult) {
    return;
  }

  downloadText(currentResult.subtitles.vtt || '', 'subtitle.vtt', 'text/vtt;charset=utf-8');
});

downloadSrt.addEventListener('click', () => {
  if (!currentResult) {
    return;
  }

  downloadText(currentResult.subtitles.srt || '', 'subtitle.srt', 'application/x-subrip;charset=utf-8');
});

copyText.addEventListener('click', async () => {
  if (!currentResult) {
    return;
  }

  try {
    await navigator.clipboard.writeText(currentResult.subtitles.text || '');
    showMessage('纯文本已复制到剪贴板。');
  } catch (error) {
    showMessage('复制失败，请手动复制。', true);
  }
});

fetchHealth();
