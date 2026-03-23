function clampEnd(start, end) {
  if (!Number.isFinite(end) || end <= start) {
    return start + 2;
  }

  return end;
}

function normalizeText(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.!?，。！？；：])/g, '$1')
    .trim();
}

function formatTimestamp(totalSeconds, separator) {
  const safeSeconds = Math.max(totalSeconds, 0);
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = Math.floor(safeSeconds % 60);
  const milliseconds = Math.round((safeSeconds - Math.floor(safeSeconds)) * 1000);

  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}${separator}${String(milliseconds).padStart(3, '0')}`;
}

export function normalizeSegments(segments) {
  return (segments || [])
    .map((segment, index) => {
      const start = Number(segment.start);
      const end = clampEnd(start, Number(segment.end));

      return {
        id: segment.id ?? index + 1,
        start: Number.isFinite(start) ? Math.max(start, 0) : index * 2,
        end,
        text: normalizeText(segment.text),
      };
    })
    .filter((segment) => segment.text.length > 0)
    .sort((left, right) => left.start - right.start)
    .map((segment, index, list) => {
      const nextSegment = list[index + 1];

      if (nextSegment && segment.end > nextSegment.start) {
        return {
          ...segment,
          end: Math.max(segment.start + 0.4, nextSegment.start - 0.05),
        };
      }

      return segment;
    });
}

export function segmentsToVtt(segments) {
  const lines = ['WEBVTT', ''];

  normalizeSegments(segments).forEach((segment) => {
    lines.push(`${formatTimestamp(segment.start, '.')} --> ${formatTimestamp(segment.end, '.')}`);
    lines.push(segment.text);
    lines.push('');
  });

  return lines.join('\n');
}

export function segmentsToSrt(segments) {
  const lines = [];

  normalizeSegments(segments).forEach((segment, index) => {
    lines.push(String(index + 1));
    lines.push(`${formatTimestamp(segment.start, ',')} --> ${formatTimestamp(segment.end, ',')}`);
    lines.push(segment.text);
    lines.push('');
  });

  return lines.join('\n');
}

export function segmentsToText(segments) {
  return normalizeSegments(segments)
    .map((segment) => segment.text)
    .join('\n');
}

export function subtitlePayloadToText(payload) {
  return String(payload || '')
    .replace(/^WEBVTT\s*/i, '')
    .split(/\r?\n/)
    .filter((line) => {
      const trimmed = line.trim();
      return trimmed.length > 0 && !/^\d+$/.test(trimmed) && !/^\d{2}:\d{2}:\d{2}[,\.]\d{3}\s-->\s\d{2}:\d{2}:\d{2}[,\.]\d{3}/.test(trimmed);
    })
    .join('\n');
}

export function approximateSegmentsFromText(text, startSeconds, endSeconds) {
  const cleanedText = normalizeText(text);

  if (!cleanedText) {
    return [];
  }

  const sentences = cleanedText
    .split(/(?<=[。！？!?\.])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
  const units = sentences.length ? sentences : [cleanedText];
  const totalDuration = Math.max(endSeconds - startSeconds, units.length * 2);
  const totalCharacters = units.reduce((sum, sentence) => sum + sentence.length, 0);

  let cursor = startSeconds;

  return units.map((sentence, index) => {
    const isLast = index === units.length - 1;
    const ratio = totalCharacters > 0 ? sentence.length / totalCharacters : 1 / units.length;
    const duration = Math.max(1.5, totalDuration * ratio);
    const segment = {
      id: index + 1,
      start: cursor,
      end: isLast ? Math.max(endSeconds, cursor + 1.5) : cursor + duration,
      text: sentence,
    };

    cursor = segment.end;
    return segment;
  });
}
