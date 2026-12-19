import { useEffect, useRef, useState } from 'react'
import { toDateKey } from '@/lib/calendar'
import type { EventRecord } from '@/lib/domain'

const EMPTY_EVENTS: EventRecord[] = []
const VERSION_CHECK_INTERVAL = 30_000

type CachedMonth = { version: number; events: EventRecord[] }
export type InitialMonth = CachedMonth & { todayKey: string }

export function useMonthEvents(monthKey: string, firstMonth: Date, enabled: boolean, initialMonth?: InitialMonth) {
  const [months, setMonths] = useState(() => new Map<string, CachedMonth>(
    initialMonth ? [[initialMonth.todayKey.slice(0, 7), initialMonth]] : [],
  ))
  const [version, setVersion] = useState(initialMonth?.version ?? 0)
  const [failedMonth, setFailedMonth] = useState<{ key: string; version: number } | null>(null)
  const pending = useRef(new Map<string, Promise<void>>())
  const cached = months.get(monthKey)
  const events = cached && cached.version >= version ? cached.events : null
  const hasError = failedMonth?.key === monthKey && failedMonth.version === version && !events

  useEffect(() => {
    if (!enabled) return

    const controller = new AbortController()
    const checkVersion = async () => {
      try {
        const response = await fetch('/api/events?version=1', { signal: controller.signal, cache: 'no-store' })
        if (!response.ok) return
        const payload = await response.json() as { version: number }
        if (!controller.signal.aborted && Number.isSafeInteger(payload.version)) {
          setVersion((current) => Math.max(current, payload.version))
        }
      } catch {
        // A version check failure leaves the loaded month available.
      }
    }

    const checkVisibleVersion = () => {
      if (document.visibilityState === 'visible') void checkVersion()
    }
    // The pre-rendered month may predate the latest calendar update.
    if (initialMonth) checkVisibleVersion()
    const interval = window.setInterval(checkVisibleVersion, VERSION_CHECK_INTERVAL)
    document.addEventListener('visibilitychange', checkVisibleVersion)
    window.addEventListener('focus', checkVisibleVersion)
    return () => {
      controller.abort()
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', checkVisibleVersion)
      window.removeEventListener('focus', checkVisibleVersion)
    }
  }, [enabled, initialMonth])

  useEffect(() => {
    if (!enabled || hasError) return

    let active = true
    const loadMonth = (key: string) => {
      const entry = months.get(key)
      if (entry && entry.version >= version) return Promise.resolve()

      const requestKey = `${version}:${key}`
      const inFlight = pending.current.get(requestKey)
      if (inFlight) return inFlight

      const request = (async () => {
        const response = await fetch(`/api/events?month=${key}`, { cache: 'no-store' })
        if (!response.ok) throw new Error('Unable to load events')

        const payload = await response.json() as { month: string; version: number; events: EventRecord[] }
        if (payload.month !== key || !Number.isSafeInteger(payload.version) || payload.version < version || !Array.isArray(payload.events)) {
          throw new Error('Invalid calendar response')
        }

        setVersion((current) => Math.max(current, payload.version))
        setMonths((current) => {
          const previous = current.get(key)
          if (previous && previous.version > payload.version) return current
          return new Map(current).set(key, { version: payload.version, events: payload.events })
        })
      })().finally(() => { pending.current.delete(requestKey) })

      pending.current.set(requestKey, request)
      return request
    }

    if (!events) {
      void loadMonth(monthKey).catch(() => {
        if (active) setFailedMonth({ key: monthKey, version })
      })
    } else {
      const [year, month] = monthKey.split('-').map(Number)
      for (const offset of [-1, 1]) {
        const adjacent = new Date(year, month - 1 + offset, 1)
        if (adjacent >= firstMonth) void loadMonth(toDateKey(adjacent).slice(0, 7)).catch(() => {})
      }
    }

    return () => { active = false }
  }, [enabled, events, firstMonth, hasError, monthKey, months, version])

  return {
    events: events ?? EMPTY_EVENTS,
    isLoading: !events && !hasError,
    hasError,
    retry: () => setFailedMonth(null),
  }
}
