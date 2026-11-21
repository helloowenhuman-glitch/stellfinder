import { expect, test, vi } from 'vitest'
import { ingestCandidates } from '@/lib/ingestion/ingest'
import { parseCandidate } from '@/lib/ingestion/schema'
import { assertMergeCounts, buildMergePreview, noticeRank } from '../../scripts/merge-duplicate-events.mjs'

test('stores valid candidates and reports whether they were created or updated', async () => {
  const candidate = parseCandidate({
    title: '히나 생일 이벤트',
    sourceTitle: '히나 생일 이벤트 예약 판매 오픈!',
    category: 'goods',
    startAt: '2026-08-12T00:00:00+09:00',
    participants: ['시라유키 히나'],
    sourceUrl: 'https://stellive.me/news/hina-birthday',
    sourceChannel: 'official-site',
    confidence: 0.95,
  })
  const writer = {
    upsert: vi.fn().mockResolvedValue({ created: 1, updated: 0, review: 0 }),
  }

  await expect(ingestCandidates([candidate], writer)).resolves.toEqual({
    created: 1,
    updated: 0,
    review: 0,
  })
  expect(writer.upsert).toHaveBeenCalledWith([expect.objectContaining({
    source_url: 'https://stellive.me/news/hina-birthday',
    source_title: '히나 생일 이벤트 예약 판매 오픈!',
    display_color: '#FF4A60',
    status: 'verified',
  })])
})

test('merges identical member sets and periods using the opening notice and category priority', () => {
  const event = {
    id: 'a', title: '생일 굿즈', participants: ['시라유키 히나', '아오쿠모 린'],
    category: 'goods', start_at: '2026-11-20T15:00:00Z', end_at: '2026-12-01T14:59:00Z',
    source_url: 'https://stellive.me/news/test-a', source_published_at: null,
    links: [], status: 'verified', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z',
  }
  const plan = buildMergePreview([
    event,
    { ...event, id: 'b', title: '다른 제목 예약 판매 오픈!', source_title: '다른 제목 예약 판매 오픈!',
      category: 'offline', participants: ['아오쿠모 린', '시라유키 히나', '시라유키 히나'],
      source_url: 'https://stellive.me/news/test-b', start_at: '2026-11-21T00:00:00+09:00' },
    { ...event, id: 'c', participants: ['강지'], source_url: 'https://stellive.me/news/test-c' },
  ])

  expect(plan).toHaveLength(1)
  expect(plan[0].rows).toHaveLength(2)
  expect(plan[0].merged).toMatchObject({
    title: '다른 제목 예약 판매 오픈!', category: 'offline',
    source_url: 'https://stellive.me/news/test-b',
    links: ['https://stellive.me/news/test-b', 'https://stellive.me/news/test-a'],
  })
  for (const title of ['선안내', '오픈!', '마감 임박 안내', '예약 방법 안내', '링크 안내']) {
    expect(noticeRank('행사 ' + title)).toBe(0)
  }
  expect(noticeRank('굿즈 예약 판매 오픈!')).toBe(2)
})

test('stops a merge when either expected count differs', () => {
  expect(() => assertMergeCounts(17, 10, 17, 10)).not.toThrow()
  expect(() => assertMergeCounts(18, 11, 17, 10)).toThrow('Merge count mismatch')
  expect(() => assertMergeCounts(17, 9, 17, 10)).toThrow('Merge count mismatch')
})
