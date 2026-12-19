'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type TouchEvent } from 'react'
import { MonthGrid } from '@/components/calendar/MonthGrid'
import { useMonthEvents, type InitialMonth } from '@/components/calendar/useMonthEvents'
import { formatKoreaDateTime, getCalendarEventTitle, getDdayLabel, getKoreaDateKey, isUpcomingWithinFifteenDays, toDateKey } from '@/lib/calendar'
import type { EventCategory, EventRecord } from '@/lib/domain'
import { MEMBER_BIRTHDAYS, type MemberBirthday } from '@/lib/member-birthdays'
import { MEMBER_COLORS, type Participant } from '@/lib/member-colors'

const CATEGORY_LABELS: Record<'all' | EventCategory, string> = {
  all: '전체', performance: '공연', goods: '굿즈', collaboration: '콜라보', offline: '오프라인',
}

const MEMBERS = Object.keys(MEMBER_COLORS).filter((member) => member !== '스텔라이브 단체') as Participant[]

type CalendarView = 'calendar' | 'upcoming'

const FIRST_CALENDAR_MONTH = new Date(2026, 7, 1)
const subscribeToToday = () => () => {}

type CalendarPageProps = {
  todayKey?: string
  initialMonth?: InitialMonth
}

function getInitialCalendarMonth(todayKey?: string) {
  if (!todayKey) {
    return FIRST_CALENDAR_MONTH
  }

  const [year, month] = todayKey.slice(0, 7).split('-').map(Number)
  const currentMonth = new Date(year, month - 1, 1)

  return currentMonth < FIRST_CALENDAR_MONTH ? FIRST_CALENDAR_MONTH : currentMonth
}

function occursOn(event: EventRecord, dateKey: string) {
  const start = getKoreaDateKey(event.startAt)
  const end = event.endAt ? getKoreaDateKey(event.endAt) : start

  return start <= dateKey && dateKey <= end
}

function upcomingDateKey(event: EventRecord) {
  return getKoreaDateKey(event.category === 'goods' && event.endAt ? event.endAt : event.startAt)
}

function formatPeriod(event: EventRecord) {
  const end = event.endAt ? ` ~ ${formatKoreaDateTime(event.endAt)}` : ''

  return `${formatKoreaDateTime(event.startAt)}${end} (KST)`
}

function isEditing(target: EventTarget | null) {
  return target instanceof HTMLElement
    && Boolean(target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])'))
}

function EventButton({ event, onSelect, todayKey }: { event: EventRecord; onSelect: (event: EventRecord) => void; todayKey: string }) {
  return (
    <button
      className="w-full truncate rounded-md border px-3 py-2 text-center text-sm font-semibold"
      onClick={() => onSelect(event)}
      style={{ backgroundColor: `${event.displayColor}20`, borderColor: `${event.displayColor}55`, color: event.displayColor }}
      type="button"
    >
      {getCalendarEventTitle(event, todayKey)}
    </button>
  )
}

function ScheduleDialog({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  return (
    <div aria-label={label} aria-modal="true" className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/40 p-4" role="dialog">
      <div aria-hidden="true" className="absolute inset-0 touch-none" onClick={onClose} />
      <section className="relative max-h-full w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl bg-white p-6 shadow-xl">
        <button aria-label="닫기" className="float-right text-slate-500" onClick={onClose} type="button">×</button>
        {children}
      </section>
    </div>
  )
}

function AgendaBackButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      aria-label="날짜별 일정 목록으로 돌아가기"
      className="-my-1 -ml-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100"
      onClick={onClick}
      type="button"
    >
      <svg aria-hidden="true" className="h-4 w-4" fill="none" viewBox="0 0 24 24">
        <path d="m15 5-7 7 7 7" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" />
      </svg>
    </button>
  )
}

function EventDetailDialog({ event, onClose, onBack, todayKey }: { event: EventRecord; onClose: () => void; onBack?: () => void; todayKey: string }) {
  const dday = getDdayLabel(event, todayKey)
  const sourceLabel = event.sourceChannel === 'official-x' ? '공식 X 보기' : '공식 공지 보기'

  return (
    <ScheduleDialog label={`${event.title} 상세`} onClose={onClose}>
      <div className="flex items-center gap-1">
        {onBack && <AgendaBackButton onClick={onBack} />}
        <p className="text-sm font-semibold" style={{ color: event.displayColor }}>{CATEGORY_LABELS[event.category]}{dday ? ` · ${dday}` : ''}</p>
      </div>
      <h2 className="mt-2 text-xl font-bold">{event.title}</h2>
      <p className="mt-3 text-sm text-slate-600">{formatPeriod(event)}</p>
      <p className="mt-2 text-sm text-slate-600">참여 멤버: {event.participants.join(', ')}</p>
      {event.location && <p className="mt-2 text-sm text-slate-600">장소: {event.location}</p>}
      {event.summary && <p className="mt-3 text-sm text-slate-600">{event.summary}</p>}
      <div className="mt-5 flex flex-wrap gap-2">
        {event.purchaseUrl && <a className="rounded-lg bg-[#6847B3] px-4 py-2 text-sm font-semibold text-white" href={event.purchaseUrl} rel="noreferrer" target="_blank">구매하기</a>}
        <a className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-[#6847B3]" href={event.sourceUrl} rel="noreferrer" target="_blank">{sourceLabel}</a>
        {event.links?.filter((link) => link !== event.sourceUrl).map((link) => (
          <a className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-[#6847B3]" href={link} key={link} rel="noreferrer" target="_blank">관련 공지</a>
        ))}
      </div>
    </ScheduleDialog>
  )
}

function BirthdayDetailDialog({ birthday, onClose, onBack }: { birthday: MemberBirthday; onClose: () => void; onBack?: () => void }) {
  const color = MEMBER_COLORS[birthday.member]
  const namuWikiUrl = `https://namu.wiki/w/${encodeURIComponent(birthday.member)}`

  return (
    <ScheduleDialog label={`${birthday.member} 생일 상세`} onClose={onClose}>
      <div className="flex items-center gap-1">
        {onBack && <AgendaBackButton onClick={onBack} />}
        <p className="text-sm font-semibold" style={{ color }}>생일</p>
      </div>
      <h2 className="mt-2 text-xl font-bold">{birthday.member}의 생일입니다.</h2>
      <p className="mt-3 text-sm text-slate-600">{birthday.month}월 {birthday.day}일</p>
      <a className="mt-5 inline-flex rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold" href={namuWikiUrl} rel="noreferrer" style={{ color }} target="_blank">나무위키에서 보기</a>
    </ScheduleDialog>
  )
}

export function CalendarPage({ todayKey, initialMonth }: CalendarPageProps) {
  const clientTodayKey = useSyncExternalStore(subscribeToToday, getKoreaDateKey, () => initialMonth?.todayKey ?? '')
  const resolvedTodayKey = todayKey ?? clientTodayKey
  const initialCalendarMonth = getInitialCalendarMonth(resolvedTodayKey)
  const [chosenMonth, setMonth] = useState<Date | null>(null)
  const month = chosenMonth ?? initialCalendarMonth
  const [isMonthPickerOpen, setIsMonthPickerOpen] = useState(false)
  const [isMonthListOpen, setIsMonthListOpen] = useState(false)
  const [draftYear, setDraftYear] = useState(initialCalendarMonth.getFullYear())
  const [draftMonth, setDraftMonth] = useState(initialCalendarMonth.getMonth() + 1)
  const [view, setView] = useState<CalendarView>('calendar')
  const [category, setCategory] = useState<'all' | EventCategory>('all')
  const [member, setMember] = useState<'all' | Participant>('all')
  const [isMemberMenuOpen, setIsMemberMenuOpen] = useState(false)
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [selectedEvent, setSelectedEvent] = useState<EventRecord | null>(null)
  const [selectedBirthday, setSelectedBirthday] = useState<MemberBirthday | null>(null)
  const swipeStart = useRef<{ x: number; y: number; id: number } | null>(null)
  const suppressClickUntil = useRef(0)
  const monthKey = toDateKey(month).slice(0, 7)
  const { events, isLoading, hasError, retry } = useMonthEvents(monthKey, FIRST_CALENDAR_MONTH, Boolean(resolvedTodayKey), initialMonth)

  const filteredEvents = useMemo(() => events.filter((event) => (
    (category === 'all' || event.category === category)
    && (member === 'all' || event.participants.includes(member))
  )), [category, events, member])
  const visibleBirthdays = useMemo(() => MEMBER_BIRTHDAYS.filter((birthday) => (
    member === 'all' || birthday.member === member
  )), [member])
  const upcomingEvents = useMemo(() => filteredEvents
    .filter((event) => isUpcomingWithinFifteenDays(event, resolvedTodayKey))
    .sort((left, right) => upcomingDateKey(left).localeCompare(upcomingDateKey(right))), [filteredEvents, resolvedTodayKey])
  const selectedDateEvents = selectedDate ? filteredEvents.filter((event) => occursOn(event, selectedDate)) : []
  const selectedDateBirthdays = selectedDate ? visibleBirthdays.filter((birthday) => (
    `${String(birthday.month).padStart(2, '0')}-${String(birthday.day).padStart(2, '0')}` === selectedDate.slice(5)
  )) : []
  const activeEvent = selectedEvent && events.find((event) => event.id === selectedEvent.id)
  const activeBirthday = isLoading ? null : selectedBirthday
  const activeDate = !isLoading && !activeEvent && !activeBirthday ? selectedDate : null
  const isDetailDialogOpen = Boolean(activeDate || activeEvent || activeBirthday)
  const isDialogOpen = isMonthPickerOpen || isDetailDialogOpen

  const closeSchedule = useCallback(() => {
    setSelectedDate(null)
    setSelectedEvent(null)
    setSelectedBirthday(null)
  }, [])
  const backToDate = selectedDate ? () => {
    setSelectedEvent(null)
    setSelectedBirthday(null)
  } : undefined

  const isFirstCalendarMonth = month.getFullYear() === FIRST_CALENDAR_MONTH.getFullYear()
    && month.getMonth() === FIRST_CALENDAR_MONTH.getMonth()
  const selectMonth = (next: Date) => {
    closeSchedule()
    setMonth(next)
  }
  const changeMonth = (offset: number) => {
    const next = new Date(month.getFullYear(), month.getMonth() + offset, 1)
    if (next >= FIRST_CALENDAR_MONTH) selectMonth(next)
  }
  useEffect(() => {
    if (!isDetailDialogOpen) return

    const rootStyle = document.documentElement.style
    const bodyStyle = document.body.style
    const rootOverflow = rootStyle.overflowY
    const bodyOverflow = bodyStyle.overflowY
    const rootOverscroll = rootStyle.overscrollBehavior
    rootStyle.overflowY = 'hidden'
    bodyStyle.overflowY = 'hidden'
    rootStyle.overscrollBehavior = 'none'

    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing) {
        event.preventDefault()
        closeSchedule()
      }
    }
    window.addEventListener('keydown', onEscape)
    return () => {
      window.removeEventListener('keydown', onEscape)
      rootStyle.overflowY = rootOverflow
      bodyStyle.overflowY = bodyOverflow
      rootStyle.overscrollBehavior = rootOverscroll
    }
  }, [closeSchedule, isDetailDialogOpen])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (view !== 'calendar' || isDetailDialogOpen || event.defaultPrevented || event.repeat
        || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
        || isEditing(document.activeElement)) return
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return

      event.preventDefault()
      const offset = event.key === 'ArrowLeft' ? -1 : 1
      const next = new Date(month.getFullYear(), month.getMonth() + offset, 1)
      if (next >= FIRST_CALENDAR_MONTH) {
        closeSchedule()
        setMonth(next)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [closeSchedule, isDetailDialogOpen, month, view])

  const startSwipe = (event: TouchEvent<HTMLDivElement>) => {
    swipeStart.current = null
    if (isDialogOpen || isEditing(document.activeElement) || event.touches.length !== 1) return
    const touch = event.touches[0]
    swipeStart.current = { x: touch.clientX, y: touch.clientY, id: touch.identifier }
  }
  const moveSwipe = (event: TouchEvent<HTMLDivElement>) => {
    const start = swipeStart.current
    if (!start) return
    const touch = event.touches[0]
    if (event.touches.length !== 1 || touch.identifier !== start.id
      || (Math.abs(touch.clientY - start.y) > 12
        && Math.abs(touch.clientY - start.y) > Math.abs(touch.clientX - start.x))) {
      swipeStart.current = null
    }
  }
  const endSwipe = (event: TouchEvent<HTMLDivElement>) => {
    const start = swipeStart.current
    swipeStart.current = null
    if (!start || isDialogOpen || isEditing(document.activeElement) || event.changedTouches.length !== 1) return
    const touch = event.changedTouches[0]
    const horizontal = touch.clientX - start.x
    const vertical = touch.clientY - start.y
    if (touch.identifier !== start.id || Math.abs(horizontal) < 80
      || Math.abs(horizontal) < Math.abs(vertical) * 1.5) return

    suppressClickUntil.current = performance.now() + 400
    changeMonth(horizontal < 0 ? 1 : -1)
  }
  const openMonthPicker = () => {
    setDraftYear(month.getFullYear())
    setDraftMonth(month.getMonth() + 1)
    setIsMonthListOpen(false)
    setIsMonthPickerOpen(true)
  }
  const selectDraftYear = (value: number) => {
    setDraftYear(value)
    if (value === FIRST_CALENDAR_MONTH.getFullYear() && draftMonth < FIRST_CALENDAR_MONTH.getMonth() + 1) {
      setDraftMonth(FIRST_CALENDAR_MONTH.getMonth() + 1)
    }
  }
  const applyMonthPicker = () => {
    const selected = new Date(draftYear, draftMonth - 1, 1)

    selectMonth(selected < FIRST_CALENDAR_MONTH ? FIRST_CALENDAR_MONTH : selected)
    setIsMonthListOpen(false)
    setIsMonthPickerOpen(false)
  }

  return (
    <main className="flex-1 bg-slate-50 px-4 pt-8 pb-3 text-slate-900 md:px-8">
      <div className="mx-auto max-w-7xl">
        <header className="mb-8 grid grid-cols-[1fr_auto_1fr] items-center gap-y-3 md:gap-5">
          <h1 className="col-span-3 text-2xl font-black tracking-[0.12em] md:col-span-1">StellFinder<span className="sr-only"> 스텔라이브 일정 캘린더</span></h1>
          <div className="col-start-2 flex items-center justify-center gap-5 text-2xl font-bold md:col-start-auto">
            <button aria-label="이전 달" className="disabled:cursor-not-allowed disabled:opacity-30" disabled={isFirstCalendarMonth} onClick={() => changeMonth(-1)} type="button">‹</button>
            <h2><button aria-label="월 선택 열기" className="rounded-md px-2 py-1 hover:bg-slate-100" onClick={openMonthPicker} type="button">{month.getFullYear()}.{String(month.getMonth() + 1).padStart(2, '0')}</button></h2>
            <button aria-label="다음 달" onClick={() => changeMonth(1)} type="button">›</button>
          </div>
          <div aria-hidden="true" className="hidden md:block" />
        </header>
        <nav className="mb-4 flex flex-wrap justify-center gap-2" aria-label="보기 전환">
          <button className={view === 'calendar' ? 'rounded-lg bg-[#8C6CFF] px-5 py-2 text-sm font-semibold text-white' : 'rounded-lg border border-slate-200 bg-white px-5 py-2 text-sm font-semibold text-slate-600'} onClick={() => setView('calendar')} type="button">캘린더 보기</button>
          <button className={view === 'upcoming' ? 'rounded-lg bg-[#8C6CFF] px-5 py-2 text-sm font-semibold text-white' : 'rounded-lg border border-slate-200 bg-white px-5 py-2 text-sm font-semibold text-slate-600'} onClick={() => setView('upcoming')} type="button">다가오는 일정 보기</button>
        </nav>
        <nav className="mb-4 flex flex-wrap justify-center gap-2" aria-label="행사 유형 필터">
          {(Object.keys(CATEGORY_LABELS) as ('all' | EventCategory)[]).map((key) => <button className={category === key ? 'rounded-lg bg-[#8C6CFF] px-5 py-2 text-sm font-semibold text-white' : 'rounded-lg border border-slate-200 bg-white px-5 py-2 text-sm font-semibold text-slate-600'} key={key} onClick={() => setCategory(key)} type="button">{CATEGORY_LABELS[key]}</button>)}
          <div className="relative">
            <button
              aria-expanded={isMemberMenuOpen}
              className="rounded-lg border border-slate-200 bg-white px-5 py-2 text-sm font-semibold text-slate-600"
              onClick={() => setIsMemberMenuOpen((open) => !open)}
              type="button"
            >
              멤버: {member === 'all' ? '전체' : member}
            </button>
            {isMemberMenuOpen && (
              <div className="absolute left-0 z-20 mt-2 max-h-80 w-52 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-lg">
                <button className="block w-full rounded-md px-3 py-2 text-left text-sm font-semibold text-slate-700 hover:bg-slate-50" onClick={() => { setMember('all'); setIsMemberMenuOpen(false) }} type="button">전체</button>
                {MEMBERS.map((memberName) => (
                  <button className="block w-full rounded-md px-3 py-2 text-left text-sm font-semibold text-slate-700 hover:bg-slate-50" key={memberName} onClick={() => { setMember(memberName); setIsMemberMenuOpen(false) }} type="button">{memberName}</button>
                ))}
              </div>
            )}
          </div>
        </nav>
        {isLoading && <p role="status" className="mb-3 text-center text-sm font-semibold text-slate-500">캘린더 로드중</p>}
        {hasError && (
          <div className="mb-3 flex items-center justify-center gap-3 text-sm font-semibold text-slate-500">
            <p role="alert">캘린더를 불러오지 못했습니다.</p>
            <button className="rounded-lg border border-slate-200 bg-white px-3 py-1 text-[#6847B3]" onClick={retry} type="button">다시 시도</button>
          </div>
        )}
        {view === 'calendar' ? (
          <div className="grid grid-cols-1 items-center lg:grid-cols-[2rem_minmax(0,1fr)_2rem] lg:gap-2">
            <button aria-label="달력 왼쪽 이전 달" className="hidden h-12 rounded-lg text-3xl text-[#6847B3] disabled:opacity-30 lg:block" disabled={isFirstCalendarMonth} onClick={() => changeMonth(-1)} type="button">{'<'}</button>
            <div
              className="min-w-0"
              style={{ touchAction: 'pan-y pinch-zoom' }}
              onTouchStart={startSwipe}
              onTouchMove={moveSwipe}
              onTouchEnd={endSwipe}
              onTouchCancel={() => { swipeStart.current = null }}
              onClickCapture={(event) => {
                if (performance.now() < suppressClickUntil.current) {
                  event.preventDefault()
                  event.stopPropagation()
                }
              }}
            >
              <MonthGrid birthdays={isLoading ? [] : visibleBirthdays} year={month.getFullYear()} monthIndex={month.getMonth()} events={filteredEvents} onSelectBirthday={setSelectedBirthday} onSelectDate={isLoading ? undefined : setSelectedDate} onSelectEvent={setSelectedEvent} todayKey={resolvedTodayKey} />
            </div>
            <button aria-label="달력 오른쪽 다음 달" className="hidden h-12 rounded-lg text-3xl text-[#6847B3] lg:block" onClick={() => changeMonth(1)} type="button">{'>'}</button>
          </div>
        ) : (
          !isLoading && !hasError && <section aria-label="다가오는 일정" className="rounded-xl border border-slate-200 bg-white p-4">
            {upcomingEvents.length === 0 ? <p className="text-sm text-slate-500">앞으로 15일 안에 챙길 일정이 없습니다.</p> : (
              <div className="space-y-4">
                {upcomingEvents.map((event) => (
                  <div key={event.id}>
                    <p className="mb-2 text-sm font-semibold text-slate-600">{upcomingDateKey(event).replaceAll('-', '.')}</p>
                    <EventButton event={event} onSelect={setSelectedEvent} todayKey={resolvedTodayKey} />
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
        {isMonthPickerOpen && (
          <div className="fixed inset-0 z-40 flex items-end bg-slate-950/40 p-4" role="dialog" aria-modal="true" aria-label="월 선택">
            <section className="mx-auto w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
              <h2 className="text-center text-xl font-bold">{draftYear}년 {draftMonth}월 선택</h2>
              <div className="mt-6 grid grid-cols-[10rem_minmax(0,1fr)] gap-4">
                <label className="grid gap-2 text-sm font-semibold text-slate-600">연도
                  <input aria-label="연도 선택" className="w-40 rounded-xl border border-slate-200 px-3 py-3 text-lg font-bold text-slate-900" min={FIRST_CALENDAR_MONTH.getFullYear()} onChange={(event) => selectDraftYear(Number(event.target.value))} type="number" value={draftYear} />
                </label>
                <label className="relative grid gap-2 text-sm font-semibold text-slate-600">월
                  <button aria-expanded={isMonthListOpen} aria-label="월 목록 열기" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-left text-lg font-bold text-slate-900" onClick={() => setIsMonthListOpen((open) => !open)} type="button">{draftMonth}월</button>
                  {isMonthListOpen && (
                    <div aria-label="월 선택지" className="absolute bottom-full z-10 mb-2 max-h-64 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl" role="listbox">
                      {Array.from({ length: 12 }, (_, index) => index + 1).map((value) => {
                        const isUnavailable = draftYear === FIRST_CALENDAR_MONTH.getFullYear() && value < FIRST_CALENDAR_MONTH.getMonth() + 1

                        return <button aria-selected={draftMonth === value} className={draftMonth === value ? 'w-full rounded-lg bg-[#8C6CFF] px-3 py-2 text-left font-semibold text-white' : 'w-full rounded-lg px-3 py-2 text-left font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-300'} disabled={isUnavailable} key={value} onClick={() => { setDraftMonth(value); setIsMonthListOpen(false) }} role="option" type="button">{value}월</button>
                      })}
                    </div>
                  )}
                </label>
              </div>
              <div className="mt-6 grid grid-cols-2 gap-3">
                <button className="rounded-lg border border-slate-200 px-4 py-3 font-semibold text-slate-600" onClick={() => setIsMonthPickerOpen(false)} type="button">취소</button>
                <button className="rounded-lg bg-[#8C6CFF] px-4 py-3 font-semibold text-white" onClick={applyMonthPicker} type="button">완료</button>
              </div>
            </section>
          </div>
        )}
        {activeDate && (
          <ScheduleDialog label={`${activeDate} 일정`} onClose={closeSchedule}>
            <h2 className="mb-4 text-xl font-bold">{activeDate.replaceAll('-', '.')} 일정</h2>
            {selectedDateEvents.length === 0 && selectedDateBirthdays.length === 0 ? (
              <p className="text-sm text-slate-500">등록된 행사가 없습니다.</p>
            ) : (
              <div className="space-y-2">
                {selectedDateEvents.map((event) => (
                  <EventButton event={event} key={event.id} onSelect={setSelectedEvent} todayKey={resolvedTodayKey} />
                ))}
                {selectedDateBirthdays.map((birthday) => {
                  const color = MEMBER_COLORS[birthday.member]
                  return (
                    <button
                      aria-label={`${birthday.member} 생일`}
                      className="w-full truncate rounded-full border px-3 py-2 text-left text-sm font-semibold"
                      key={birthday.member}
                      onClick={() => setSelectedBirthday(birthday)}
                      style={{ backgroundColor: `${color}15`, borderColor: `${color}55`, color }}
                      type="button"
                    >
                      {birthday.member} 생일
                    </button>
                  )
                })}
              </div>
            )}
          </ScheduleDialog>
        )}
        {activeEvent && <EventDetailDialog event={activeEvent} onBack={backToDate} onClose={closeSchedule} todayKey={resolvedTodayKey} />}
        {activeBirthday && <BirthdayDetailDialog birthday={activeBirthday} onBack={backToDate} onClose={closeSchedule} />}
      </div>
    </main>
  )
}
