import type { EventRecord } from '@/lib/domain'
import type { Participant } from '@/lib/member-colors'
import { createServerSupabaseClient } from '@/lib/supabase/server'

export type EventRow = {
  id: string
  title: string
  category: EventRecord['category']
  start_at: string
  end_at: string | null
  all_day: boolean
  participants: Participant[]
  display_color: string
  location: string | null
  summary: string
  source_url: string
  links?: string[]
  purchase_url: string | null
  source_channel: EventRecord['sourceChannel']
  source_published_at: string | null
  status: EventRecord['status']
}

function toKoreaTimestamp(timestamp: string) {
  return new Date(Date.parse(timestamp) + 9 * 3_600_000).toISOString().replace(/(?:\.000)?Z$/, '+09:00')
}

export function mapEventRow(row: EventRow): EventRecord {
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    startAt: toKoreaTimestamp(row.start_at),
    endAt: row.end_at ? toKoreaTimestamp(row.end_at) : null,
    allDay: row.all_day,
    participants: row.participants,
    displayColor: row.display_color,
    location: row.location,
    summary: row.summary,
    sourceUrl: row.source_url,
    links: row.links?.length ? row.links : [row.source_url],
    purchaseUrl: row.purchase_url,
    sourceChannel: row.source_channel,
    sourcePublishedAt: row.source_published_at,
    status: row.status,
  }
}

export async function listVerifiedEventsInRange(start: string, endExclusive: string): Promise<EventRecord[]> {
  const supabase = createServerSupabaseClient()
  const pageSize = 500
  const events: EventRecord[] = []

  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from('events')
      .select('id,title,category,start_at,end_at,all_day,participants,display_color,location,summary,source_url,links,purchase_url,source_channel,source_published_at,status')
      .eq('status', 'verified')
      .lt('start_at', endExclusive)
      .or(`and(end_at.is.null,start_at.gte.${start}),end_at.gte.${start}`)
      .order('start_at', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + pageSize - 1)

    if (error) {
      throw new Error(`Unable to load events: ${error.message}`)
    }

    events.push(...(data as EventRow[]).map(mapEventRow))
    if (data.length < pageSize) return events
  }
}

export async function listVerifiedEventsForMonth(month: string): Promise<EventRecord[]> {
  const [year, monthNumber] = month.split('-').map(Number)
  const start = new Date(`${month}-01T00:00:00+09:00`).toISOString()
  const nextMonth = new Date(Date.UTC(year, monthNumber, 1) - 9 * 3_600_000).toISOString()
  return listVerifiedEventsInRange(start, nextMonth)
}

export async function getCalendarVersion(): Promise<number> {
  const { data, error } = await createServerSupabaseClient()
    .from('calendar_cache')
    .select('version')
    .eq('id', 1)
    .single()

  if (error) {
    throw new Error(`Unable to load calendar version: ${error.message}`)
  }

  return data.version
}
