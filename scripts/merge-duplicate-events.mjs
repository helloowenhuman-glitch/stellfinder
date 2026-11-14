import { createClient } from '@supabase/supabase-js'

async function main() {
  const args = process.argv.slice(2)
  if (args.length > 1 || (args.length === 1 && args[0] !== '--apply')) {
    throw new Error('Usage: node --env-file=.env.local scripts/merge-duplicate-events.mjs [--apply]')
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.')
  }

  const supabase = createClient(url, key, { auth: { persistSession: false } })
  const { data: plan, error } = await supabase.rpc('merge_duplicate_calendar_events')
  if (error) throw new Error(error.message)

  console.log(JSON.stringify(plan, null, 2))
  if (args[0] !== '--apply' || plan.length === 0) return

  const { error: applyError } = await supabase.rpc('merge_duplicate_calendar_events', { expected_plan: plan })
  if (applyError) throw new Error(applyError.message)
  console.log(`Merged ${plan.length} duplicate group(s) and invalidated calendar caches.`)
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
