import type { ParsedCandidate } from '@/lib/ingestion/schema'

export type EventInsert = {
  title: string
  source_title: string | null
  category: ParsedCandidate['category']
  start_at: string
  end_at: string | null
  all_day: boolean
  participants: ParsedCandidate['participants']
  display_color: string
  location: string | null
  summary: string
  source_url: string
  purchase_url: string | null
  source_channel: ParsedCandidate['sourceChannel']
  source_published_at: string | null
  status: ParsedCandidate['status']
}

type IngestionResult = { created: number; updated: number; review: number }

export type EventWriter = {
  upsert(events: EventInsert[]): Promise<IngestionResult>
}

function toEventInsert(candidate: ParsedCandidate): EventInsert {
  return {
    title: candidate.title,
    source_title: candidate.sourceTitle,
    category: candidate.category,
    start_at: candidate.startAt,
    end_at: candidate.endAt,
    all_day: candidate.allDay,
    participants: candidate.participants,
    display_color: candidate.displayColor,
    location: candidate.location,
    summary: candidate.summary,
    source_url: candidate.sourceUrl,
    purchase_url: candidate.purchaseUrl,
    source_channel: candidate.sourceChannel,
    source_published_at: candidate.sourcePublishedAt,
    status: candidate.status,
  }
}

export async function ingestCandidates(candidates: ParsedCandidate[], writer: EventWriter) {
  if (candidates.length === 0) return { created: 0, updated: 0, review: 0 }
  return writer.upsert(candidates.map(toEventInsert))
}
