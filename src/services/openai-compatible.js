import { createReadStream } from 'node:fs';

import axios from 'axios';
import FormData from 'form-data';

function buildBaseUrl(baseUrl) {
  return baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
}

function buildEndpoint(baseUrl, relativePath) {
  return new URL(relativePath.replace(/^\//, ''), buildBaseUrl(baseUrl)).toString();
}

function shouldDisableProxy(baseUrl) {
  const hostname = new URL(buildBaseUrl(baseUrl)).hostname.toLowerCase();
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
}

function ensureV1BaseUrl(baseUrl) {
  const url = new URL(buildBaseUrl(baseUrl));
  const pathname = url.pathname.replace(/\/+$/, '');

  if (/\/v1$/i.test(pathname)) {
    return url.toString();
  }

  url.pathname = pathname ? `${pathname}/v1/` : '/v1/';
  return url.toString();
}

function extractUpstreamMessage(error) {
  const data = error?.response?.data;

  if (typeof data?.error?.message === 'string' && data.error.message.trim()) {
    return data.error.message.trim();
  }

  if (typeof data?.message === 'string' && data.message.trim()) {
    return data.message.trim();
  }

  return error?.message || 'Unknown upstream error';
}

function extractCloudflareTitle(html) {
  const matched = String(html || '').match(/<title>([^<]+)<\/title>/i);
  return matched?.[1]?.trim() || '';
}

function isCloudflare502(error) {
  const statusCode = error?.response?.status;
  const data = error?.response?.data;
  return statusCode === 502 && typeof data === 'string' && /cloudflare/i.test(data);
}

function toFriendlyApiError(error, attemptedUrls) {
  const statusCode = error?.response?.status;
  const attempted = attemptedUrls.join(' , ');
  const upstreamMessage = extractUpstreamMessage(error);

  if (isCloudflare502(error)) {
    const htmlTitle = extractCloudflareTitle(error.response?.data);
    return new Error(`AI 中转服务异常（502）。这是中转站上游主机错误，不是本地代码错误。${htmlTitle ? `页面标题：${htmlTitle}。` : ''}请稍后重试，或更换可用的中转。`);
  }

  if (statusCode === 401 || statusCode === 403) {
    return new Error(`AI 接口鉴权失败，请检查 AI_API_KEY。上游返回：${upstreamMessage}`);
  }

  if (statusCode === 404) {
    return new Error(`AI 接口地址不可用，请检查 AI_BASE_URL；很多中转需要以 /v1 结尾。已尝试：${attempted}`);
  }

  if (statusCode === 400) {
    return new Error(`AI 请求参数异常，请检查模型名或接口兼容性。上游返回：${upstreamMessage}`);
  }

  if (statusCode >= 500) {
    return new Error(`AI 中转服务异常（${statusCode}）。上游返回：${upstreamMessage}`);
  }

  if (axios.isAxiosError(error) && !error.response) {
    return new Error(`无法连接 AI 接口，请检查 AI_BASE_URL 或网络。已尝试：${attempted}`);
  }

  return new Error(`AI 调用失败：${upstreamMessage}`);
}

function modelLooksLikeAudio(modelId) {
  return /transcribe|whisper|audio/i.test(String(modelId || ''));
}

export async function listRelayModels(options) {
  const attemptedUrls = [];
  const candidateBaseUrls = [options.baseUrl];
  const v1BaseUrl = ensureV1BaseUrl(options.baseUrl);

  if (v1BaseUrl !== buildBaseUrl(options.baseUrl)) {
    candidateBaseUrls.push(v1BaseUrl);
  }

  let lastError = null;

  for (let index = 0; index < candidateBaseUrls.length; index += 1) {
    const candidateBaseUrl = candidateBaseUrls[index];
    const endpoint = buildEndpoint(candidateBaseUrl, '/models');
    attemptedUrls.push(endpoint);

    try {
      const response = await axios.get(endpoint, {
        headers: {
          Authorization: `Bearer ${options.apiKey}`,
        },
        proxy: shouldDisableProxy(options.baseUrl) ? false : undefined,
        timeout: options.timeoutMs ?? 20000,
      });

      if (Array.isArray(response.data?.data)) {
        return response.data.data;
      }

      const shouldRetry = index < candidateBaseUrls.length - 1;
      if (!shouldRetry) {
        throw new Error('模型列表接口返回的不是标准 JSON。');
      }
    } catch (error) {
      lastError = error;
      const shouldRetry =
        index < candidateBaseUrls.length - 1 &&
        (axios.isAxiosError(error) ? error.response?.status === 404 : true);

      if (!shouldRetry) {
        throw toFriendlyApiError(error, attemptedUrls);
      }
    }
  }

  throw toFriendlyApiError(lastError, attemptedUrls);
}

export async function getRelayCapabilities(options) {
  const models = await listRelayModels(options);
  const modelIds = models.map((model) => model.id).filter(Boolean);
  const audioModels = modelIds.filter(modelLooksLikeAudio);

  return {
    models: modelIds,
    audioModels,
    hasAudioModels: audioModels.length > 0,
  };
}

async function postWithBaseUrlFallback(requestFactory, baseUrl, relativePath) {
  const attemptedUrls = [];
  const candidateBaseUrls = [baseUrl];
  const v1BaseUrl = ensureV1BaseUrl(baseUrl);

  if (v1BaseUrl !== buildBaseUrl(baseUrl)) {
    candidateBaseUrls.push(v1BaseUrl);
  }

  let lastError = null;

  for (let index = 0; index < candidateBaseUrls.length; index += 1) {
    const candidateBaseUrl = candidateBaseUrls[index];
    const endpoint = buildEndpoint(candidateBaseUrl, relativePath);
    attemptedUrls.push(endpoint);

    try {
      return await requestFactory(endpoint);
    } catch (error) {
      lastError = error;

      const shouldRetry =
        index < candidateBaseUrls.length - 1 &&
        axios.isAxiosError(error) &&
        error.response?.status === 404;

      if (!shouldRetry) {
        throw toFriendlyApiError(error, attemptedUrls);
      }
    }
  }

  throw toFriendlyApiError(lastError, attemptedUrls);
}

function extractChatText(data) {
  const content = data?.choices?.[0]?.message?.content;

  if (typeof content === 'string') {
    return content;
  }

  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (typeof item === 'string') {
          return item;
        }

        if (item?.type === 'text') {
          return item.text || '';
        }

        return '';
      })
      .join('');
  }

  return '';
}

function parseJsonArray(value) {
  const cleaned = String(value || '')
    .trim()
    .replace(/^```json/i, '')
    .replace(/^```/, '')
    .replace(/```$/, '')
    .trim();

  return JSON.parse(cleaned);
}

export async function transcribeAudioFile(audioPath, options) {
  const form = new FormData();
  form.append('file', createReadStream(audioPath));
  form.append('model', options.model);
  form.append('response_format', 'verbose_json');
  form.append('temperature', '0');
  form.append('timestamp_granularities[]', 'segment');

  if (options.language) {
    form.append('language', options.language);
  }

  const response = await postWithBaseUrlFallback(
    (endpoint) =>
      axios.post(endpoint, form, {
        headers: {
          Authorization: `Bearer ${options.apiKey}`,
          ...form.getHeaders(),
        },
        proxy: shouldDisableProxy(options.baseUrl) ? false : undefined,
        maxBodyLength: Infinity,
        maxContentLength: Infinity,
        timeout: options.timeoutMs ?? 10 * 60 * 1000,
      }),
    options.baseUrl,
    '/audio/transcriptions'
  );

  return response.data;
}

export async function postProcessSegments(segments, options) {
  if (!options.enabled || !segments.length) {
    return {
      used: false,
      segments,
    };
  }

  const batchSize = options.batchSize ?? 60;
  const processed = [];

  for (let index = 0; index < segments.length; index += batchSize) {
    const batch = segments.slice(index, index + batchSize);
    const payload = batch.map((segment, itemIndex) => ({
      id: itemIndex,
      text: segment.text,
    }));

    const response = await postWithBaseUrlFallback(
      (endpoint) =>
        axios.post(
          endpoint,
          {
            model: options.model,
            temperature: 0.2,
            messages: [
              {
                role: 'system',
                content:
                  '你是字幕润色助手。只修正错别字、断句、标点和明显口语冗余；不要翻译，不要扩写，不要删除信息。输出必须是 JSON 数组，每项包含 id 和 text。',
              },
              {
                role: 'user',
                content: JSON.stringify(payload),
              },
            ],
          },
          {
            headers: {
              Authorization: `Bearer ${options.apiKey}`,
              'Content-Type': 'application/json',
            },
            proxy: shouldDisableProxy(options.baseUrl) ? false : undefined,
            timeout: options.timeoutMs ?? 5 * 60 * 1000,
          }
        ),
      options.baseUrl,
      '/chat/completions'
    );

    const parsed = parseJsonArray(extractChatText(response.data));

    if (!Array.isArray(parsed) || parsed.length !== batch.length) {
      throw new Error('GPT-5.4 润色结果格式异常。');
    }

    parsed.forEach((item, itemIndex) => {
      processed.push({
        ...batch[itemIndex],
        text: typeof item?.text === 'string' && item.text.trim() ? item.text.trim() : batch[itemIndex].text,
      });
    });
  }

  return {
    used: true,
    segments: processed,
  };
}
