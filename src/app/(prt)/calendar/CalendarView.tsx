'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { EventInput } from '@fullcalendar/core'
import dayGridPlugin from '@fullcalendar/daygrid'
import interactionPlugin from '@fullcalendar/interaction'
import listPlugin from '@fullcalendar/list'
import FullCalendar from '@fullcalendar/react'
import timeGridPlugin from '@fullcalendar/timegrid'
import { CARD, cx } from '@/lib/ui'
import { useBrowserTimeZone, useMediaQuery } from '@/lib/ui/client-env'
import { requestJson } from '../api-client'
import { useUI } from '../Providers'
import { CalendarToolbar } from './CalendarToolbar'
import { CalendarComposerModal } from './CalendarComposerModal'
import { COLORS, VIEW_CONFIG, calendarDateInZone, calendarUrl, compareCalendarItems } from './calendar-config'
import { EventDetailModal } from './EventDetailModal'
import type {
  CalendarItem,
  CalendarMode,
  CalendarPayload,
  CalendarSpan,
  ComposerTab,
  EventDetail,
  Opt,
} from './calendar-types'

type FullCalendarSortEvent = {
  id?: string | number | null
  title?: string | null
  startStr?: string | null
  endStr?: string | null
  allDay?: boolean | null
  extendedProps?: {
    source?: CalendarItem['source']
    classId?: string | null
    kind?: string | null
  } | null
}

function toSortableCalendarItem(value: unknown): CalendarItem {
  const candidate = (value ?? {}) as FullCalendarSortEvent

  return {
    id: String(candidate.id ?? ''),
    source: candidate.extendedProps?.source ?? 'event',
    title: candidate.title ?? '',
    start: candidate.startStr ?? '',
    end: candidate.endStr ?? null,
    allDay: Boolean(candidate.allDay),
    classId: candidate.extendedProps?.classId ?? null,
    kind: candidate.extendedProps?.kind ?? '',
  }
}

export function CalendarView({
  canManageCalendar,
  canManageContent,
  canCreateReminder,
  canViewGrading = false,
  classes = [],
  tutors = [],
  isAdmin = false,
  canManageGlobal = isAdmin,
}: {
  canManageCalendar: boolean
  canManageContent: boolean
  canCreateReminder: boolean
  canViewGrading?: boolean
  classes?: Opt[]
  tutors?: Opt[]
  isAdmin?: boolean
  canManageGlobal?: boolean
}) {
  const deviceTz = useBrowserTimeZone()
  const isMobile = useMediaQuery('(max-width: 640px)')
  const { toast } = useUI()
  const [error, setError] = useState<string | null>(null)
  const [composerState, setComposerState] = useState<{ date: string; initialTab?: ComposerTab } | null>(null)
  const [eventInfo, setEventInfo] = useState<EventDetail | null>(null)
  const [hiddenSources, setHiddenSources] = useState<ReadonlySet<CalendarItem['source']>>(new Set())
  // The layout the user explicitly picked; null = follow the responsive default below.
  const [modeChoice, setModeChoice] = useState<CalendarMode | null>(null)
  const [spanChoice, setSpanChoice] = useState<CalendarSpan | null>(null)
  // DERIVED, never stored: useMediaQuery reports false during SSR/first render, so a stored
  // initial value leaves a phone on the month grid - where 7 columns in ~390px wrap event
  // titles one character per line and the calendar is unreadable. Deriving lets the layout
  // settle as soon as the query resolves (and on rotate/resize), while an explicit pick wins.
  const mode: CalendarMode = modeChoice ?? (isMobile ? 'agenda' : 'normal')
  const span: CalendarSpan = spanChoice ?? (isMobile ? 'week' : 'month')
  const [currentView, setCurrentView] = useState(VIEW_CONFIG.normal.month)
  const calRef = useRef<FullCalendar | null>(null)
  const hiddenRef = useRef(hiddenSources)
  const didMountRef = useRef(false)

  const canOpenComposer = canManageCalendar || canManageContent || canCreateReminder
  const resolvedView = VIEW_CONFIG[mode][span]

  useEffect(() => {
    hiddenRef.current = hiddenSources
    if (didMountRef.current) calRef.current?.getApi().refetchEvents()
    else didMountRef.current = true
  }, [hiddenSources])

  useEffect(() => {
    const api = calRef.current?.getApi()
    if (!api || api.view.type === resolvedView) return
    api.changeView(resolvedView)
  }, [resolvedView])

  const toggleSource = useCallback((source: CalendarItem['source']) => {
    setHiddenSources((current) => {
      const next = new Set(current)
      if (next.has(source)) next.delete(source)
      else next.add(source)
      return next
    })
  }, [])

  const resetFilters = useCallback(() => {
    setHiddenSources(new Set())
  }, [])

  const fetchEvents = useCallback(async (info: { startStr: string; endStr: string }): Promise<EventInput[]> => {
    const from = info.startStr.slice(0, 10)
    const to = info.endStr.slice(0, 10)

    try {
      const data = await requestJson<CalendarPayload>(calendarUrl(from, to))
      setError(null)
      const hidden = hiddenRef.current
      return data.items
        .filter((item) => !hidden.has(item.source))
        .sort((a, b) => compareCalendarItems(a, b, 'soonest'))
        .map((item) => ({
          id: item.id,
          title: item.title,
          start: item.start,
          end: item.end ?? undefined,
          allDay: item.allDay,
          backgroundColor: COLORS[item.source],
          borderColor: COLORS[item.source],
          extendedProps: {
            source: item.source,
            kind: item.kind,
            classId: item.classId,
            type: item.type,
            sessionType: item.sessionType,
            location: item.location,
            rawId: item.rawId,
            url: item.url,
          },
        }))
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Failed to load calendar')
      return []
    }
  }, [])

  const openComposer = useCallback(
    (initialTab?: ComposerTab, dateOverride?: string) => {
      const today = calendarDateInZone(new Date(), deviceTz ?? Intl.DateTimeFormat().resolvedOptions().timeZone)
      if (dateOverride && dateOverride < today) {
        toast(
          'Cannot schedule new sessions or reminders on past dates. To record missed session times, open the class attendance page.',
          'info',
        )
        return
      }
      const date = dateOverride ?? today
      setComposerState({ date, initialTab })
    },
    [deviceTz, toast],
  )

  return (
    <section className="mt-4">
      <CalendarToolbar
        canOpenComposer={canOpenComposer}
        hiddenSources={hiddenSources}
        mode={mode}
        span={span}
        currentView={currentView || resolvedView}
        deviceTz={deviceTz}
        onModeChange={setModeChoice}
        onSpanChange={setSpanChoice}
        onToggleSource={toggleSource}
        onResetFilters={resetFilters}
        onQuickAdd={openComposer}
      />

      {error && <p className="mb-2 text-sm text-danger-ink">{error}</p>}

      <div className={cx(CARD, 'p-2 sm:p-3')}>
        {!deviceTz ? (
          <div className="flex h-64 items-center justify-center text-sm text-slate-600">Loading calendar...</div>
        ) : (
          <FullCalendar
            ref={calRef}
            plugins={[dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin]}
            initialView={resolvedView}
            // 'local' is the device zone, which is what deviceTz names. A NAMED zone needs a FullCalendar
            // timezone plugin; without one it silently draws every instant in UTC.
            timeZone="local"
            headerToolbar={{ left: 'prev,next today', center: 'title', right: '' }}
            datesSet={(arg) => setCurrentView(arg.view.type)}
            buttonText={{ today: 'Today' }}
            buttonHints={{ prev: 'Previous period', next: 'Next period', today: 'This period' }}
            eventOrder={(left, right) =>
              compareCalendarItems(toSortableCalendarItem(left), toSortableCalendarItem(right), 'soonest')
            }
            dayMaxEventRows={3}
            height="auto"
            // FullCalendar renders the "+N more" link with an EMPTY aria-controls, which is
            // invalid ARIA (it must reference a real id) and fails axe's aria-allowed-attr at
            // CRITICAL. The link is already named by its text and title, so drop the attribute.
            moreLinkDidMount={({ el }) => {
              if (el.getAttribute('aria-controls') === '') el.removeAttribute('aria-controls')
            }}
            // The prev/next chevrons are <span role="img"> with no accessible name. They are
            // decorative - the enclosing button carries the name via buttonHints - so hide them
            // from assistive tech rather than inventing a label.
            viewDidMount={({ el }) => {
              el.closest('.fc')
                ?.querySelectorAll('.fc-icon[role="img"]')
                .forEach((icon) => {
                  icon.setAttribute('aria-hidden', 'true')
                  icon.removeAttribute('role')
                })
            }}
            events={fetchEvents}
            views={{
              dayGridMonth: {
                eventContent: (arg) => {
                  const timeText = arg.timeText
                  const title = arg.event.title
                  const source = arg.event.extendedProps.source as CalendarItem['source'] | undefined
                  const color = (source && COLORS[source]) || arg.event.backgroundColor || 'var(--primary)'

                  return (
                    <div
                      className="flex w-full min-w-0 items-center gap-1.5 px-1 py-0.5 text-xs leading-none"
                      title={timeText ? `${timeText} · ${title}` : title}
                    >
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: color }}
                        aria-hidden="true"
                      />
                      {timeText && <span className="shrink-0 font-medium text-slate-600 tabular-nums">{timeText}</span>}
                      <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{title}</span>
                    </div>
                  )
                },
              },
            }}
            dateClick={canOpenComposer ? (info) => openComposer(undefined, info.dateStr) : undefined}
            eventClick={(info) => {
              const event = info.event
              setEventInfo({
                id: event.id,
                title: event.title,
                start: event.start ? event.start.toISOString() : null,
                end: event.end ? event.end.toISOString() : null,
                allDay: event.allDay,
                source: (event.extendedProps.source as CalendarItem['source']) ?? 'event',
                kind: String(event.extendedProps.kind ?? ''),
                classId: (event.extendedProps.classId as string | null) ?? null,
                location: (event.extendedProps.location as string | null) ?? null,
                type: event.extendedProps.type as CalendarItem['type'],
                sessionType: event.extendedProps.sessionType as CalendarItem['sessionType'],
                rawId: (event.extendedProps.rawId as string | null) ?? null,
                url: (event.extendedProps.url as string | null) ?? null,
              })
            }}
          />
        )}
      </div>

      {eventInfo && (
        <EventDetailModal
          info={eventInfo}
          classes={classes}
          canViewGrading={canViewGrading}
          onClose={() => setEventInfo(null)}
        />
      )}

      {composerState && (
        <CalendarComposerModal
          key={`${composerState.date}:${composerState.initialTab ?? 'default'}`}
          date={composerState.date}
          initialTab={composerState.initialTab}
          classes={classes}
          tutors={tutors}
          isAdmin={isAdmin}
          canManageGlobal={canManageGlobal}
          canManageCalendar={canManageCalendar}
          canManageContent={canManageContent}
          canCreateReminder={canCreateReminder}
          onClose={() => setComposerState(null)}
          onCalendarRefresh={() => {
            setComposerState(null)
            calRef.current?.getApi().refetchEvents()
          }}
          onDone={() => setComposerState(null)}
          toastMessage={toast}
        />
      )}
    </section>
  )
}
