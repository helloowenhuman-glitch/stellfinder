import { getCalendarVersion, listVerifiedEventsForMonth } from '@/lib/events'

const NO_CACHE = { headers: { 'Cache-Control': 'no-store' } }

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  try {
    if (params.get('version') === '1') {
      return Response.json({ version: await getCalendarVersion() }, NO_CACHE)
    }

    const month = params.get('month')
    if (!month || !MONTH_PATTERN.test(month)) {
      return Response.json({ error: 'month must use YYYY-MM format' }, { status: 400 })
    }

    const version = await getCalendarVersion()
    return Response.json({ month, version, events: await listVerifiedEventsForMonth(month) }, NO_CACHE)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to load events'
    return Response.json({ error: message }, { status: 500 })
  }
}
