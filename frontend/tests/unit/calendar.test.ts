import { describe, expect, it } from 'vitest';
import { dueReminder, movieNightIcs } from '../../src/lib/calendar';

describe('movieNightIcs', () => {
  const ics = movieNightIcs({
    id: 'room-1',
    title: 'Friday, our night',
    start: new Date('2026-12-25T20:00:00Z'),
    url: 'https://movies.test/#room=room-1',
    now: new Date('2026-12-20T10:00:00Z'),
  });

  it('builds a valid event with CRLF lines and a 15 minute alarm', () => {
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('DTSTART:20261225T200000Z');
    expect(ics).toContain('DTEND:20261225T223000Z');
    expect(ics).toContain('TRIGGER:-PT15M');
    expect(ics).toContain('END:VCALENDAR\r\n');
  });

  it('escapes commas and semicolons in text fields', () => {
    expect(ics).toContain('SUMMARY:MovieDate: Friday\\, our night');
  });
});

describe('dueReminder', () => {
  const start = Date.parse('2026-12-25T20:00:00Z') / 1000;
  it('is silent long before the movie night', () => {
    expect(dueReminder(start, Date.parse('2026-12-25T19:00:00Z'))).toBeUndefined();
  });
  it('reminds within 15 minutes', () => {
    expect(dueReminder(start, Date.parse('2026-12-25T19:50:00Z'))).toBe('soon');
  });
  it('announces the start and stops after half an hour', () => {
    expect(dueReminder(start, Date.parse('2026-12-25T20:05:00Z'))).toBe('now');
    expect(dueReminder(start, Date.parse('2026-12-25T20:40:00Z'))).toBeUndefined();
  });
});
