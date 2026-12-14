import { createCalendarIcs, getCalendarFeedRange } from '@/lib/calendar-ics'
import { EVENT_CATEGORIES } from '@/lib/domain'
import { listVerifiedEventsInRange } from '@/lib/events'
import { MEMBER_COLORS, type Participant } from '@/lib/member-colors'

const members = Object.keys(MEMBER_COLORS) as Participant[]

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const category = EVENT_CATEGORIES.find(key => key === params.get('category'))
  const member = members.find(key => key === params.get('member'))
  const now = new Date()
  const { start, endExclusive } = getCalendarFeedRange(now)

  try {
    const events = await listVerifiedEventsInRange(start, endExclusive)
    const filtered = events.filter(event => (
      (!category || event.category === category) && (!member || event.participants.includes(member))
    ))

    return new Response(createCalendarIcs(filtered, now), {
      headers: {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
      },
    })
  } catch (error) {
    console.error('Unable to generate the StellFinder calendar feed:', error)
    return Response.json({ error: 'Unable to load calendar feed' }, {
      status: 500,
      headers: { 'Cache-Control': 'no-store' },
    })
  }
}
