// The search filters live in the address of the results page, so Back brings them back.

import type { SearchOptions } from './api/model';

const ALLOWED = {
	type: ['all', 'video', 'playlist', 'channel'],
	sort_by: ['relevance', 'rating', 'upload_date', 'view_count'],
	date: ['today', 'week', 'month', 'year'],
	duration: ['short', 'medium', 'long']
} as const;

const DEFAULTS: Record<string, string> = { type: 'all', sort_by: 'relevance' };

/** The options an address asks for, starting at the first page of results. */
export function searchOptionsFromParams(params: URLSearchParams): SearchOptions {
	const options: Record<string, string> = { ...DEFAULTS, page: '1' };
	for (const [key, allowed] of Object.entries(ALLOWED)) {
		const value = params.get(key);
		if (value && (allowed as readonly string[]).includes(value)) options[key] = value;
	}
	const features = params.get('features');
	if (features) options.features = features;
	return options as SearchOptions;
}

/** The query string with one filter changed; an empty value or the default takes it out. */
export function searchParamsWith(params: URLSearchParams, key: string, value: string): string {
	const next = new URLSearchParams(params);
	if (value && value !== DEFAULTS[key]) next.set(key, value);
	else next.delete(key);
	const query = next.toString();
	return query ? `?${query}` : '';
}

/** Where the results of a query with these options are cached. */
export function searchStoreKey(options: SearchOptions, query: string): string {
	const { type, sort_by, date, duration, features } = options;
	if (sort_by === 'relevance' && !date && !duration && !features) return `${type}${query}`;
	return JSON.stringify([type, sort_by, date, duration, features]) + query;
}

/** What the YouTube.js source is asked for: it knows two orders, relevance and popularity. */
export function youtubeSearchFilters(options: SearchOptions) {
	return {
		type: options.type ?? 'all',
		prioritize:
			options.sort_by && options.sort_by !== 'relevance'
				? ('popularity' as const)
				: ('relevance' as const)
	};
}
