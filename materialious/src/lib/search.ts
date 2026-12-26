import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { get } from 'svelte/store';
import { interfaceHideShorts, interfaceSearchHistoryEnabled, searchHistoryStore } from './store';
import { isVideoID } from './utils';
import { parseYouTubeLink } from './youtubeLink';

export function goToSearch(searchValue: string) {
	const searchTrimmed = searchValue.trim();

	if (!searchTrimmed) return;

	const link = parseYouTubeLink(searchTrimmed);
	if (link && isVideoID(link.videoId)) {
		if (link.short && !get(interfaceHideShorts)) {
			goto(`${resolve('/(app)/shorts')}?v=${encodeURIComponent(link.videoId)}`);
			return;
		}
		const params = new URLSearchParams();
		if (link.list) params.set('playlist', link.list);
		if (link.time) params.set('time', String(link.time));
		const query = params.toString();
		goto(`${resolve('/(app)/watch/[slug]', { slug: link.videoId })}${query ? `?${query}` : ''}`);
		return;
	}

	goto(resolve('/(app)/search/[searchQuery]', { searchQuery: encodeURIComponent(searchTrimmed) }));

	if (get(interfaceSearchHistoryEnabled)) {
		const pastHistory = get(searchHistoryStore);

		const index = pastHistory.indexOf(searchTrimmed);
		if (index !== -1) {
			pastHistory.splice(index, 1);
		}

		if (pastHistory.length >= 15) {
			pastHistory.pop();
		}

		searchHistoryStore.set([searchTrimmed, ...pastHistory]);
	}
}
