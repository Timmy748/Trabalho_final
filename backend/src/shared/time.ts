const SAO_PAULO_TIMEZONE = 'America/Sao_Paulo';

const saoPauloFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: SAO_PAULO_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
  timeZoneName: 'longOffset',
});

const extractPart = (
  parts: readonly Intl.DateTimeFormatPart[],
  type: Intl.DateTimeFormatPartTypes,
): string => {
  const found = parts.find((part) => part.type === type);
  return found?.value ?? '';
};

const normalizeOffset = (rawOffset: string): string => {
  // Intl returns "GMT-03:00" or "GMT-3" depending on ICU data
  const stripped = rawOffset.replace(/^GMT/, '');
  if (stripped === '' || stripped === 'Z') {
    return '+00:00';
  }
  const match = /^([+-])(\d{1,2})(?::?(\d{2}))?$/.exec(stripped);
  if (!match) {
    return '-03:00';
  }
  const sign = match[1] ?? '-';
  const hours = (match[2] ?? '03').padStart(2, '0');
  const minutes = (match[3] ?? '00').padStart(2, '0');
  return `${sign}${hours}:${minutes}`;
};

/**
 * Formats a Date into an ISO-8601 string in the America/Sao_Paulo timezone,
 * preserving millisecond precision and lexicographical sortability in SQLite.
 */
export const toSaoPauloIso = (date: Date): string => {
  const parts = saoPauloFormatter.formatToParts(date);
  const year = extractPart(parts, 'year');
  const month = extractPart(parts, 'month');
  const day = extractPart(parts, 'day');
  const rawHour = extractPart(parts, 'hour');
  const hour = rawHour === '24' ? '00' : rawHour;
  const minute = extractPart(parts, 'minute');
  const second = extractPart(parts, 'second');
  const millis = String(date.getUTCMilliseconds()).padStart(3, '0');
  const offset = normalizeOffset(extractPart(parts, 'timeZoneName'));

  return `${year}-${month}-${day}T${hour}:${minute}:${second}.${millis}${offset}`;
};

export const nowSaoPauloIso = (now: Date = new Date()): string => toSaoPauloIso(now);

export const addSecondsSaoPauloIso = (baseDate: Date, seconds: number): string =>
  toSaoPauloIso(new Date(baseDate.getTime() + seconds * 1000));

export const isTimestampAfter = (targetIso: string, referenceIso: string): boolean =>
  Date.parse(targetIso) > Date.parse(referenceIso);
