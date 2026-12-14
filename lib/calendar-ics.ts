import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { getKoreaDateKey } from '@/lib/calendar'
import type { EventCategory, EventRecord } from '@/lib/domain'

const CATEGORY_NAMES: Record<EventCategory, string> = {
  performance: '공연',
  goods: '굿즈',
  collaboration: '콜라보',
  offline: '오프라인',
}

type FeedEvent = Pick<EventRecord, 'title' | 'category' | 'startAt' | 'endAt' | 'allDay' | 'participants' | 'sourceUrl' | 'links'> & {
  id?: string | null
}

function shiftDateKey(dateKey: string, days: number) {
  const date = new Date(`${dateKey}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export function getCalendarFeedRange(now: Date) {
  const today = getKoreaDateKey(now)
  return {
    start: new Date(`${shiftDateKey(today, -30)}T00:00:00+09:00`).toISOString(),
    endExclusive: new Date(`${shiftDateKey(today, 181)}T00:00:00+09:00`).toISOString(),
  }
}

function escapeText(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n')
}

function foldLine(line: string) {
  let result = ''
  let bytes = 0
  // Treat an escaped pair as one token so folding cannot separate it.
  for (const [token] of line.matchAll(/\\[\s\S]|[\s\S]/gu)) {
    const width = Buffer.byteLength(token, 'utf8')
    if (bytes + width > 75) {
      result += '\r\n '
      bytes = 1
    }
    result += token
    bytes += width
  }
  return result
}

function formatUtc(date: Date) {
  return date.toISOString().slice(0, 19).replace(/[-:]/g, '') + 'Z'
}

function getNoticeUrl(event: FeedEvent) {
  for (const value of [event.sourceUrl, ...(event.links ?? [])]) {
    try {
      const url = new URL(value)
      if (url.protocol === 'https:' || url.protocol === 'http:') return url.href
    } catch {
      // A missing or invalid notice URL can be left out of the feed.
    }
  }
}

function eventLines(event: FeedEvent, stamp: string): string[] {
  const startDay = getKoreaDateKey(event.startAt)
  const uid = event.id || createHash('sha256').update(JSON.stringify([event.title, startDay])).digest('hex')
  const lines = ['BEGIN:VEVENT', `UID:${escapeText(uid)}@stellfinder.vercel.app`, `DTSTAMP:${stamp}`]

  if (event.allDay) {
    const lastDay = getKoreaDateKey(event.endAt ?? event.startAt)
    lines.push(`DTSTART;VALUE=DATE:${startDay.replace(/-/g, '')}`)
    lines.push(`DTEND;VALUE=DATE:${shiftDateKey(lastDay, 1).replace(/-/g, '')}`)
  } else {
    const startTime = new Date(event.startAt)
    const start = formatUtc(startTime)
    const endTime = event.endAt ? new Date(event.endAt) : new Date(startTime.getTime() + 2 * 60 * 60 * 1000)
    const end = formatUtc(endTime)
    lines.push(`DTSTART:${start}`)
    if (end > start) lines.push(`DTEND:${end}`)
  }

  const category = CATEGORY_NAMES[event.category]
  const noticeUrl = getNoticeUrl(event)
  const description = [`관련 멤버: ${event.participants.join(', ')}`, `카테고리: ${category}`]
  if (noticeUrl) description.push(`공식 공지: ${noticeUrl}`)
  lines.push(`SUMMARY:${escapeText(`[${category}] ${event.title}`)}`)
  lines.push(`DESCRIPTION:${escapeText(description.join('\n'))}`)
  if (noticeUrl) lines.push(`URL:${noticeUrl}`)
  lines.push(`CATEGORIES:${escapeText(category)}`, 'END:VEVENT')
  return lines
}

export function createCalendarIcs(events: readonly FeedEvent[], now: Date) {
  const stamp = formatUtc(now)
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//StellFinder//KO',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:StellFinder',
    'X-WR-TIMEZONE:Asia/Seoul',
    // A time zone component keeps a feed with no matching events well formed.
    'BEGIN:VTIMEZONE',
    'TZID:Asia/Seoul',
    'BEGIN:STANDARD',
    'DTSTART:20000101T000000',
    'TZOFFSETFROM:+0900',
    'TZOFFSETTO:+0900',
    'TZNAME:KST',
    'END:STANDARD',
    'END:VTIMEZONE',
    ...events.flatMap(event => eventLines(event, stamp)),
    'END:VCALENDAR',
  ]
  return lines.map(foldLine).join('\r\n') + '\r\n'
}
