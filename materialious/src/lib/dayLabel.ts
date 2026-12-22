/** "Today", "Yesterday", or the date: the heading of a day in a list, in the reader's language. */
export function dayLabel(date: Date, locale?: string, now: Date = new Date()): string {
	const midnight = (value: Date) =>
		new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
	// Rounded: a day is 23 or 25 hours when the clocks change.
	const days = Math.round((midnight(now) - midnight(date)) / 86_400_000);
	if (days === 0 || days === 1) {
		const word = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-days, 'day');
		return word.charAt(0).toLocaleUpperCase(locale) + word.slice(1);
	}
	return date.toLocaleDateString(locale, {
		day: 'numeric',
		month: 'long',
		...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' })
	});
}
