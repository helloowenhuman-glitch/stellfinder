import { CalendarPage } from '@/components/calendar/CalendarPage'
import { getKoreaDateKey } from '@/lib/calendar'
import { getCalendarVersion, listVerifiedEventsForMonth } from '@/lib/events'

export const revalidate = 300

async function loadInitialMonth() {
  const todayKey = getKoreaDateKey()
  try {
    const version = await getCalendarVersion()
    const events = await listVerifiedEventsForMonth(todayKey.slice(0, 7))
    return { todayKey, version, events }
  } catch (error) {
    // Keep client-side loading and retries available if the database is unavailable.
    console.error('Unable to pre-render calendar events', error)
  }
}

export default async function Home() {
  return <CalendarPage initialMonth={await loadInitialMonth()} />
}
