// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { CalendarPage } from '@/components/calendar/CalendarPage'

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json({
    month: new URL(url, 'https://example.com').searchParams.get('month'), version: 1, events: [],
  })))
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

test('keeps late month responses out of the current grid and retries a failed load', async () => {
  let resolveSeptember!: (response: Response) => void
  const september = new Promise<Response>((resolve) => { resolveSeptember = resolve })
  const augustEvent = {
    id: 'august', title: '8월 공지', category: 'goods', startAt: '2026-08-30T12:00:00+09:00',
    endAt: null, participants: ['하나코 나나'], displayColor: '#FF87CE',
  }
  let version = 1
  const august = vi.fn(() => Response.json({
    month: '2026-08', version, events: version === 1 ? [augustEvent] : [],
  }))
  const october = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 500 }))
    .mockImplementation(() => Response.json({ month: '2026-10', version: 1, events: [{
      ...augustEvent, id: 'october', title: '10월 공지', startAt: '2026-10-04T12:00:00+09:00',
    }] }))
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('version=1')) return Response.json({ version })
    if (url.endsWith('2026-08')) return august()
    if (url.endsWith('2026-09')) return september
    if (url.endsWith('2026-10')) return october()
    return new Response(null, { status: 404 })
  }))

  render(<CalendarPage todayKey="2026-08-07" />)
  const navigation = within(screen.getByText('STELLFINDER').closest('header')!)
  const next = navigation.getByRole('button', { name: '다음 달' })
  const previous = navigation.getByRole('button', { name: '이전 달' })
  expect(await screen.findByText('8월 공지')).toBeVisible()
  expect(fetch).toHaveBeenCalledWith('/api/events?month=2026-09', { cache: 'no-store' })
  fireEvent.click(next)
  expect(screen.getByText('캘린더 로드중')).toBeVisible()
  expect(screen.queryByText('8월 공지')).not.toBeInTheDocument()
  fireEvent.click(next)

  expect(await screen.findByText('캘린더를 불러오지 못했습니다.')).toBeVisible()
  expect(screen.queryByText('캘린더 로드중')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '다시 시도' }))
  expect(await screen.findByText('10월 공지')).toBeVisible()

  await act(async () => resolveSeptember(Response.json({ month: '2026-09', version: 1, events: [] })))
  expect(screen.getByText('10월 공지')).toBeVisible()
  fireEvent.click(previous)
  fireEvent.click(previous)
  expect(screen.getByText('8월 공지')).toBeVisible()
  expect(august).toHaveBeenCalledTimes(1)

  version = 2
  await act(async () => window.dispatchEvent(new Event('focus')))
  expect(screen.queryByText('8월 공지')).not.toBeInTheDocument()
  expect(screen.queryByText('캘린더 로드중')).not.toBeInTheDocument()
  expect(august).toHaveBeenCalledTimes(2)
}, 10_000)

test('centers the calendar and upcoming view switch below the month heading', () => {
  render(<CalendarPage todayKey="2026-08-07" />)

  expect(screen.getByRole('navigation', { name: '보기 전환' })).toHaveClass('justify-center')
})

test('keeps the month selector centered in the mobile header', () => {
  render(<CalendarPage todayKey="2026-08-07" />)

  const header = screen.getByText('STELLFINDER').closest('header')

  expect(header).toHaveClass('grid-cols-[1fr_auto_1fr]')
  expect(screen.getByRole('button', { name: '월 선택 열기' })).toBeVisible()
})

test('selects a future month from the month picker', () => {
  render(<CalendarPage todayKey="2026-08-07" />)

  fireEvent.click(screen.getByRole('button', { name: '월 선택 열기' }))
  fireEvent.change(screen.getByRole('spinbutton', { name: '연도 선택' }), { target: { value: '2027' } })
  fireEvent.click(screen.getByRole('button', { name: '월 목록 열기' }))
  fireEvent.click(screen.getByRole('option', { name: '2월' }))
  fireEvent.click(screen.getByRole('button', { name: '완료' }))

  expect(screen.getByRole('button', { name: '월 선택 열기' })).toHaveTextContent('2027.02')
})

test('opens at the current Korean month and does not allow months before August 2026', () => {
  render(<CalendarPage todayKey="2026-09-01" />)

  expect(screen.getByRole('button', { name: '월 선택 열기' })).toHaveTextContent('2026.09')
  expect(screen.getByRole('button', { name: '이전 달' })).not.toBeDisabled()

  fireEvent.click(screen.getByRole('button', { name: '이전 달' }))
  expect(screen.getByRole('button', { name: '이전 달' })).toBeDisabled()

  fireEvent.click(screen.getByRole('button', { name: '월 선택 열기' }))
  fireEvent.click(screen.getByRole('button', { name: '월 목록 열기' }))

  expect(screen.getByRole('option', { name: '1월' })).toBeDisabled()
  expect(screen.getByRole('option', { name: '8월' })).not.toBeDisabled()
})

test('renders only the supplied Korean current date as the today marker', () => {
  const { container } = render(<CalendarPage todayKey="2026-08-22" />)
  const todayMarkers = Array.from(container.querySelectorAll('time')).filter((element) => element.classList.contains('bg-[#102B52]'))

  expect(todayMarkers).toHaveLength(1)
  expect(todayMarkers[0]).toHaveTextContent('22')
})

test('uses a compact year field and a rounded month option list', () => {
  render(<CalendarPage todayKey="2026-08-07" />)

  fireEvent.click(screen.getByRole('button', { name: '월 선택 열기' }))

  expect(screen.getByRole('spinbutton', { name: '연도 선택' })).toHaveClass('w-40')

  fireEvent.click(screen.getByRole('button', { name: '월 목록 열기' }))

  expect(screen.getByRole('listbox', { name: '월 선택지' })).toHaveClass('rounded-xl')
})

test('shows the month picker opener without a trailing arrow glyph', () => {
  render(<CalendarPage todayKey="2026-08-07" />)

  fireEvent.click(screen.getByRole('button', { name: '월 선택 열기' }))

  expect(screen.getByRole('button', { name: '월 목록 열기' })).not.toHaveTextContent('⌄')
})

test('shows a loading message instead of sample events while the calendar API is pending', () => {
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => {
    setTimeout(() => resolve({ ok: true, json: async () => ({ month: '2026-08', version: 1, events: [] }) } as Response), 1_000)
  })))

  render(<CalendarPage todayKey="2026-08-07" />)

  expect(screen.getByText('캘린더 로드중')).toBeVisible()
  expect(screen.queryByText('강지 팬미팅')).not.toBeInTheDocument()
})

test('loads events from the public events API', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ month: '2026-08', version: 1, events: [{
      id: 'real-1', title: '실제 히나 일정', category: 'goods',
      startAt: '2026-08-12T00:00:00+09:00', endAt: null, allDay: true,
      participants: ['시라유키 히나'], displayColor: '#FF4A60', location: null,
      summary: '실제 데이터', sourceUrl: 'https://stellive.me/news/real-1',
      sourceChannel: 'official-site', sourcePublishedAt: null, status: 'verified',
    }] }),
  }))

  render(<CalendarPage todayKey="2026-08-07" />)

  expect(await screen.findByText('실제 히나 일정')).toBeVisible()
})

test('filters events by the member selected from the single member menu', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ month: '2026-08', version: 1, events: [
      {
        id: 'fuya-1', title: '후야 굿즈', category: 'goods',
        startAt: '2026-08-07T00:00:00+09:00', endAt: null, allDay: true,
        participants: ['사키하네 후야'], displayColor: '#6847B3', location: null,
        summary: '후야 행사', sourceUrl: 'https://stellive.me/news/fuya-1',
        sourceChannel: 'official-site', sourcePublishedAt: null, status: 'verified',
      },
      {
        id: 'nana-1', title: '나나 굿즈', category: 'goods',
        startAt: '2026-08-08T00:00:00+09:00', endAt: null, allDay: true,
        participants: ['하나코 나나'], displayColor: '#FF87CE', location: null,
        summary: '나나 행사', sourceUrl: 'https://stellive.me/news/nana-1',
        sourceChannel: 'official-site', sourcePublishedAt: null, status: 'verified',
      },
    ] }),
  }))

  render(<CalendarPage todayKey="2026-08-07" />)

  expect(await screen.findByText('후야 굿즈')).toBeVisible()
  expect(screen.queryByText('월간')).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: '멤버: 전체' }))
  fireEvent.click(screen.getByRole('button', { name: '사키하네 후야' }))

  expect(screen.getByRole('button', { name: '멤버: 사키하네 후야' })).toBeVisible()
  expect(screen.getByText('후야 굿즈')).toBeVisible()
  expect(screen.queryByText('나나 굿즈')).not.toBeInTheDocument()
})

test('renders the member menu above calendar event bars', () => {
  render(<CalendarPage todayKey="2026-08-07" />)

  fireEvent.click(screen.getByRole('button', { name: '멤버: 전체' }))

  expect(screen.getAllByRole('button', { name: '전체' })[1].parentElement).toHaveClass('z-20')
})

test('shows only D-15 events in the upcoming view', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ month: '2026-08', version: 1, events: [
      {
        id: 'soon-sale', title: '마감 임박 굿즈', category: 'goods',
        startAt: '2026-08-07T00:00:00+09:00', endAt: '2026-08-22T23:59:59+09:00', allDay: true,
        participants: ['사키하네 후야'], displayColor: '#6847B3', location: null,
        summary: '마감 임박 행사', sourceUrl: 'https://stellive.me/news/soon-sale',
        purchaseUrl: 'https://shop.example.jp/soon-sale', sourceChannel: 'official-site', sourcePublishedAt: null, status: 'verified',
      },
      {
        id: 'later-sale', title: '나중 굿즈', category: 'goods',
        startAt: '2026-08-07T00:00:00+09:00', endAt: '2026-09-07T23:59:59+09:00', allDay: true,
        participants: ['하나코 나나'], displayColor: '#FF87CE', location: null,
        summary: '아직 먼 행사', sourceUrl: 'https://stellive.me/news/later-sale',
        purchaseUrl: null, sourceChannel: 'official-site', sourcePublishedAt: null, status: 'verified',
      },
    ] }),
  }))

  render(<CalendarPage todayKey="2026-08-07" />)

  await screen.findAllByText('마감 임박 굿즈 D-15')
  fireEvent.click(screen.getByRole('button', { name: '다가오는 일정 보기' }))

  expect(screen.getByText('마감 임박 굿즈 D-15')).toBeVisible()
  expect(screen.queryByText('나중 굿즈 D-31')).not.toBeInTheDocument()
})

test('opens a date agenda before the event detail actions', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ month: '2026-08', version: 1, events: [{
      id: 'soon-sale', title: '마감 임박 굿즈', category: 'goods',
      startAt: '2026-08-07T00:00:00+09:00', endAt: '2026-08-22T23:59:59+09:00', allDay: true,
      participants: ['사키하네 후야'], displayColor: '#6847B3', location: null,
      summary: '마감 임박 행사', sourceUrl: 'https://stellive.me/news/soon-sale',
      purchaseUrl: 'https://shop.example.jp/soon-sale', sourceChannel: 'official-site', sourcePublishedAt: null, status: 'verified',
      links: ['https://stellive.me/news/soon-sale', 'https://x.com/stellive/status/1'],
    }] }),
  }))

  render(<CalendarPage todayKey="2026-08-07" />)

  await screen.findAllByText('마감 임박 굿즈 D-15')
  fireEvent.click(screen.getByRole('button', { name: '2026-08-07 일정 열기' }))
  fireEvent.click(within(screen.getByRole('dialog', { name: '2026-08-07 일정' })).getByRole('button', { name: '마감 임박 굿즈 D-15' }))

  expect(screen.getByRole('link', { name: '구매하기' })).toHaveAttribute('href', 'https://shop.example.jp/soon-sale')
  expect(screen.getByRole('link', { name: '공식 공지 보기' })).toHaveAttribute('href', 'https://stellive.me/news/soon-sale')
  expect(screen.getByRole('link', { name: '관련 공지' })).toHaveAttribute('href', 'https://x.com/stellive/status/1')
})

test('keeps birthday badges visible across category filters and limits them to the chosen member', async () => {
  render(<CalendarPage todayKey="2026-08-07" />)

  fireEvent.click(screen.getByRole('button', { name: '굿즈' }))
  expect(await screen.findByRole('button', { name: '하나코 나나 생일' })).toBeVisible()

  fireEvent.click(screen.getByRole('button', { name: '멤버: 전체' }))
  fireEvent.click(screen.getByRole('button', { name: '하나코 나나' }))

  expect(screen.getByRole('button', { name: '하나코 나나 생일' })).toBeVisible()
})

test('opens the official profile from a birthday badge', async () => {
  render(<CalendarPage todayKey="2026-08-07" />)

  fireEvent.click(await screen.findByRole('button', { name: '하나코 나나 생일' }))

  expect(screen.getByRole('dialog', { name: '하나코 나나 생일 상세' })).toBeVisible()
  expect(screen.getByText('하나코 나나의 생일입니다.')).toBeVisible()
  expect(screen.getByRole('link', { name: '나무위키에서 보기' })).toHaveAttribute('href', 'https://namu.wiki/w/%ED%95%98%EB%82%98%EC%BD%94%20%EB%82%98%EB%82%98')
})

test('shows birthdays alongside events in a date agenda', async () => {
  render(<CalendarPage todayKey="2026-08-07" />)

  await screen.findByRole('button', { name: '하나코 나나 생일' })
  fireEvent.click(screen.getByRole('button', { name: '2026-08-07 일정 열기' }))

  expect(within(screen.getByRole('dialog', { name: '2026-08-07 일정' })).getByRole('button', { name: '하나코 나나 생일' })).toBeVisible()
})

test('opens a date agenda instead of event detail when selecting a calendar bar', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ month: '2026-08', version: 1, events: [{
      id: 'agenda-bar', title: '일정 바', category: 'goods',
      startAt: '2026-08-07T00:00:00+09:00', endAt: null, allDay: true,
      participants: ['사키하네 후야'], displayColor: '#6847B3', location: null,
      summary: null, sourceUrl: 'https://stellive.me/news/agenda-bar',
      sourceChannel: 'official-site', sourcePublishedAt: null, status: 'verified',
    }] }),
  }))

  render(<CalendarPage todayKey="2026-08-07" />)

  fireEvent.click(await screen.findByText('일정 바'))

  expect(screen.getByRole('dialog', { name: '2026-08-07 일정' })).toBeVisible()
  expect(screen.queryByRole('dialog', { name: '일정 바 상세' })).not.toBeInTheDocument()
})
