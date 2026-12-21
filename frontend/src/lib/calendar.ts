const stamp = (date: Date) =>
  date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
const escapeText = (value: string) =>
  value
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/([,;])/g, '\\$1');

/** Build an iCalendar event with a reminder alarm 15 minutes before. */
export function movieNightIcs(options: {
  id: string;
  title: string;
  start: Date;
  url: string;
  durationMinutes?: number;
  now?: Date;
}) {
  const end = new Date(options.start.getTime() + (options.durationMinutes ?? 150) * 60000);
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MovieDate//Movie night//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${options.id}-${stamp(options.start)}@moviedate`,
    `DTSTAMP:${stamp(options.now ?? new Date())}`,
    `DTSTART:${stamp(options.start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${escapeText(`MovieDate: ${options.title}`)}`,
    `DESCRIPTION:${escapeText(`Join your movie date: ${options.url}`)}`,
    `URL:${options.url}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeText(`${options.title} starts in 15 minutes`)}`,
    'TRIGGER:-PT15M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

export function downloadIcs(filename: string, contents: string) {
  const url = URL.createObjectURL(new Blob([contents], { type: 'text/calendar;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export type ReminderStage = 'soon' | 'now';
/** Which reminder is due for a scheduled time, if any. */
export function dueReminder(scheduledAt: number, now: number): ReminderStage | undefined {
  const diff = scheduledAt * 1000 - now;
  if (diff <= 0 && diff > -30 * 60000) return 'now';
  if (diff > 0 && diff <= 15 * 60000) return 'soon';
  return undefined;
}
