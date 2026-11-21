import { createClient } from '@supabase/supabase-js'
import { pathToFileURL } from 'node:url'

export const APPROVED_MERGES = [
  {
    key: 'stella-mode-on-2026',
    sources: ['13865', '13905', '13962'].map((id) => 'https://stellive.me/news/' + id),
    source: 'https://stellive.me/news/13865',
    title: '2026 STELLIVE POP-UP STELLA MODE:ON',
    sourceTitle: '<2026 STELLIVE POP-UP STELLA MODE:ON> is on standby',
    category: 'offline',
    participants: ['스텔라이브 단체'],
  },
  {
    key: 'everys-anniversary-2026',
    sources: ['14786', '13796', '13805'].map((id) => 'https://stellive.me/news/' + id),
    source: 'https://stellive.me/news/13805',
    title: '<스텔라이브 에버리스 1주년> 아크릴 스탠드 예약 판매 오픈!',
    sourceTitle: '<스텔라이브 에버리스 1주년> 아크릴 스탠드 예약 판매 오픈!',
    category: 'goods',
    participants: ['아야츠노 유니', '사키하네 후야'],
  },
  {
    key: 'nana-birthday-2026',
    sources: ['13047', '13580'].map((id) => 'https://stellive.me/news/' + id),
    source: 'https://stellive.me/news/13047',
    title: '2026 하나코 나나 생일 한정 굿즈 예약 판매 오픈!',
    sourceTitle: '2026 하나코 나나 생일 한정 굿즈 예약 판매 오픈!',
    category: 'goods',
    participants: ['하나코 나나'],
  },
  {
    key: 'fuya-birthday-2026',
    sources: ['12566', '13043'].map((id) => 'https://stellive.me/news/' + id),
    source: 'https://stellive.me/news/12566',
    title: '2026 사키하네 후야 생일 한정 굿즈 예약 판매 오픈!',
    sourceTitle: '2026 사키하네 후야 생일 한정 굿즈 예약 판매 오픈!',
    category: 'goods',
    participants: ['사키하네 후야'],
  },
]

const CATEGORY_PRIORITY = { goods: 1, collaboration: 2, performance: 3, offline: 4 }

export function normalizeEventTitle(title) {
  return title.replace(/[<>「」[\](){}『』【】〈〉《》]/gu, '').trim().replace(/\s+/gu, ' ').toLowerCase()
}

export function noticeRank(title) {
  if (/예약\s*판매\s*오픈/u.test(title)) return 2
  if (/선\s*안내|오픈\s*!|마감\s*임박\s*안내|예약\s*방법\s*안내|링크\s*안내/u.test(title)) return 0
  return 1
}

function startDate(event) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date(event.start_at))
}

function members(event) {
  return JSON.stringify([...new Set(event.participants)].sort())
}

function urls(event) {
  return [...new Set([event.source_url, ...(event.links ?? [])].map((value) => {
    const url = new URL(value)
    url.hostname = url.hostname.replace(/^www\./u, '')
    url.pathname = url.pathname.replace(/\/+$/u, '')
    return `${url.origin}${url.pathname === '/' ? '' : url.pathname}${url.search}${url.hash}`
  }))]
}

function approvedGroup(event) {
  return APPROVED_MERGES.find((group) => group.sources.some((source) => urls(event).includes(source)))
}

function sameEvent(left, right) {
  const leftApproval = approvedGroup(left)
  const rightApproval = approvedGroup(right)
  if (leftApproval && leftApproval.key === rightApproval?.key) return true

  const samePeriod = Date.parse(left.start_at) === Date.parse(right.start_at)
    && (left.end_at === null ? right.end_at === null : Date.parse(left.end_at) === Date.parse(right.end_at))
  return (samePeriod && members(left) === members(right))
    || (members(left) === members(right) && normalizeEventTitle(left.title) === normalizeEventTitle(right.title)
      && startDate(left) === startDate(right) && left.category === right.category)
}

function mergeGroup(rows) {
  const approval = rows.map(approvedGroup).find(Boolean)
  const ranked = [...rows].sort((left, right) => {
    const preferred = (event) => Number(Boolean(approval && urls(event).includes(approval.source)))
    return preferred(right) - preferred(left)
      || noticeRank(right.source_title ?? right.title) - noticeRank(left.source_title ?? left.title)
      || Number(right.status === 'verified') - Number(left.status === 'verified')
      || (Date.parse(left.source_published_at ?? left.created_at) - Date.parse(right.source_published_at ?? right.created_at))
      || left.id.localeCompare(right.id)
  })
  const representative = ranked[0]
  const source = approval?.source ?? representative.source_url
  const category = [approval?.category, ...rows.map((row) => row.category)].filter(Boolean)
    .sort((left, right) => CATEGORY_PRIORITY[right] - CATEGORY_PRIORITY[left])[0]
  const links = [...new Set([source, ...ranked.flatMap(urls)])]
  const starts = rows.map((row) => row.start_at).sort((a, b) => Date.parse(a) - Date.parse(b))
  const ends = rows.map((row) => row.end_at).filter(Boolean).sort((a, b) => Date.parse(b) - Date.parse(a))
  const title = approval?.title ?? (noticeRank(representative.source_title ?? '') === 2
    ? representative.source_title : representative.title)
  return {
    rows: [...rows].sort((left, right) => left.id.localeCompare(right.id)),
    merged: {
      ...representative,
      title,
      normalized_title: normalizeEventTitle(title),
      start_date: startDate({ start_at: starts[0] }),
      source_title: approval?.sourceTitle ?? representative.source_title ?? null,
      category,
      participants: approval?.participants ?? [...new Set(representative.participants)].sort(),
      start_at: starts[0],
      end_at: ends[0] ?? null,
      source_url: source,
      links,
      status: rows.some((row) => row.status === 'verified') ? 'verified' : 'needs_review',
      purchase_url: ranked.find((row) => row.purchase_url)?.purchase_url ?? null,
      location: ranked.find((row) => row.location)?.location ?? null,
      summary: ranked.find((row) => row.summary)?.summary ?? '',
    },
  }
}

export function buildMergePreview(events) {
  const groups = events.map((event) => [event])
  for (let index = 0; index < groups.length; index++) {
    for (let other = index + 1; other < groups.length; other++) {
      if (groups[index].some((left) => groups[other].some((right) => sameEvent(left, right)))) {
        groups[index].push(...groups.splice(other, 1)[0])
        // A newly added row can connect groups already checked.
        other = index
      }
    }
  }
  return groups.filter((group) => group.length > 1).map(mergeGroup)
    .sort((left, right) => Date.parse(left.merged.start_at) - Date.parse(right.merged.start_at)
      || left.merged.title.localeCompare(right.merged.title))
}

export function assertMergeCounts(before, after, expectedBefore, expectedAfter) {
  if ((expectedBefore !== null && before !== expectedBefore)
    || (expectedAfter !== null && after !== expectedAfter)) {
    throw new Error(`Merge count mismatch: expected ${expectedBefore} -> ${expectedAfter}, got ${before} -> ${after}. No changes applied.`)
  }
}

async function main() {
  const args = process.argv.slice(2)
  const expectation = args.find((argument) => /^--expect-counts=\d+:\d+$/.test(argument))
  const modes = args.filter((argument) => argument !== expectation)
  if (modes.length > 1 || (modes.length === 1 && !['--apply', '--candidates'].includes(modes[0]))
    || new Set(args).size !== args.length) {
    throw new Error('Usage: node --env-file=.env.local scripts/merge-duplicate-events.mjs [--apply | --candidates] [--expect-counts=17:10]')
  }
  const [expectedBefore, expectedAfter] = expectation
    ? expectation.slice('--expect-counts='.length).split(':').map(Number) : [null, null]

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.')

  const supabase = createClient(url, key, { auth: { persistSession: false } })
  const events = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase.from('events').select('*').order('id').range(offset, offset + 999)
    if (error) throw new Error(error.message)
    events.push(...data)
    if (data.length < 1000) break
  }

  const plan = buildMergePreview(events)
  const afterCount = events.length - plan.reduce((count, group) => count + group.rows.length - 1, 0)
  assertMergeCounts(events.length, afterCount, expectedBefore, expectedAfter)
  console.log(JSON.stringify({ beforeCount: events.length, afterCount, mergeGroups: plan }, null, 2))
  if (modes[0] !== '--apply') return

  const { data, error } = await supabase.rpc('apply_calendar_merge_plan', {
    expected_groups: plan, expected_before_count: expectedBefore, expected_after_count: expectedAfter,
  })
  if (error) throw new Error(error.message)
  console.log(`Applied ${data.groups} groups (${data.before} -> ${data.after}), refreshed keys and invalidated calendar caches.`)
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
