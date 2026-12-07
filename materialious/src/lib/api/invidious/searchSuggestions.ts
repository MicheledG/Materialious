import type { SearchSuggestion } from '../model';
import { buildPath, fetchErrorHandle, fetchInvidious } from './request';

export async function getSearchSuggestionsInvidious(
	search: string,
	fetchOptions?: RequestInit
): Promise<SearchSuggestion> {
	const path = buildPath('search/suggestions');
	path.searchParams.set('q', search);

	const resp = await fetchErrorHandle(await fetchInvidious(path, fetchOptions));
	return await resp.json();
}
