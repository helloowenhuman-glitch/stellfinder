import 'server-only'

import type { EventWriter } from '@/lib/ingestion/ingest'
import { createAdminSupabaseClient } from '@/lib/supabase/admin'

export function createSupabaseEventWriter(): EventWriter {
  const supabase = createAdminSupabaseClient()
  return {
    async upsert(events) {
      const { data, error } = await supabase.rpc('upsert_calendar_events', { candidates: events })

      if (error) {
        throw new Error(`Unable to save events: ${error.message}`)
      }

      return data
    },
  }
}
