import type { EventRecord } from '@/lib/domain'

const pad = (value: number) => String(value).padStart(2, '0')
const koreaDateFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
})
const koreaTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

export function toDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function getMonthGrid(year: number, monthIndex: number): Date[] {
  const firstDay = new Date(year, monthIndex, 1)
  const lastDay = new Date(year, monthIndex + 1, 0)
  const gridStart = new Date(year, monthIndex, 1 - firstDay.getDay())
  const weekCount = Math.ceil((firstDay.getDay() + lastDay.getDate()) / 7)

  return Array.from({ length: weekCount * 7 }, (_, index) => {
    const date = new Date(gridStart)
    date.setDate(gridStart.getDate() + index)
    return date
  })
}

export function getKoreaDateKey(date: Date | string = new Date()): string {
  const parts = koreaDateFormatter.formatToParts(new Date(date))
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value

  return `${value('year')}-${value('month')}-${value('day')}`
}

export function formatKoreaDateTime(timestamp: string): string {
  const parts = koreaTimeFormatter.formatToParts(new Date(timestamp))
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value

  return `${getKoreaDateKey(timestamp)} ${value('hour')}:${value('minute')}`
}

function daysBetween(start: string, end: string): number {
  const [startYear, startMonth, startDay] = start.split('-').map(Number)
  const [endYear, endMonth, endDay] = end.split('-').map(Number)

  return Math.round((Date.UTC(endYear, endMonth - 1, endDay) - Date.UTC(startYear, startMonth - 1, startDay)) / 86_400_000)
}

function upcomingTargetDate(event: EventRecord): string {
  return getKoreaDateKey(event.category === 'goods' && event.endAt ? event.endAt : event.startAt)
}

export function getDdayLabel(event: EventRecord, today = getKoreaDateKey()): string | null {
  if (event.category !== 'goods' || !event.endAt) {
    return null
  }

  const daysRemaining = daysBetween(today, getKoreaDateKey(event.endAt))

  if (daysRemaining < 0) {
    return null
  }

  return daysRemaining === 0 ? 'D-DAY' : `D-${daysRemaining}`
}

export function isUpcomingWithinFifteenDays(event: EventRecord, today = getKoreaDateKey()): boolean {
  const daysRemaining = daysBetween(today, upcomingTargetDate(event))

  return daysRemaining >= 0 && daysRemaining <= 15
}

export function getCalendarEventTitle(event: EventRecord, today = getKoreaDateKey()): string {
  const dday = getDdayLabel(event, today)

  return dday ? `${event.title} ${dday}` : event.title
}
