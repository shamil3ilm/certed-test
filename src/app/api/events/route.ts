import { listHandler, createHandler } from '@/lib/api/route-handlers'
import { ValidationError } from '@/lib/errors'
import { isCalendarDate } from '@/lib/time/format'
import { createEventFromApiInput, listEvents } from '@/lib/services/calendar-events'

export const GET = listHandler('viewCalendar', (request) => {
  const url = new URL(request.url)
  const from = url.searchParams.get('from') ?? undefined
  const to = url.searchParams.get('to') ?? undefined
  if ((from && !isCalendarDate(from)) || (to && !isCalendarDate(to))) {
    throw new ValidationError('Invalid date filter (expected YYYY-MM-DD).')
  }
  return listEvents({
    from,
    to,
    limit: 500,
  })
})

export const POST = createHandler('manageCalendar', createEventFromApiInput)
