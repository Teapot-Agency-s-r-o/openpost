import { CalendarDate } from '@internationalized/date';

/** Teapot: the local calendar day of a Date, for Teapot's own calendar page. */
export function calendarDate(date: Date) {
	return new CalendarDate(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

export function calendarRequestRange(first: CalendarDate, last: CalendarDate, timeZone: string) {
	// A day can start after midnight when the workspace clock jumps forward.
	return {
		from: first.toDate(timeZone).toISOString(),
		before: last.add({ days: 1 }).toDate(timeZone).toISOString(),
		firstKey: first.toString(),
		lastKey: last.toString()
	};
}
