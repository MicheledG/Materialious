import { getSearch } from '#lib/api/index';
import type { Channel, HashTag, Playlist, Video } from '#lib/api/model';
import { excludeDuplicateFeeds } from '#lib/feed';
import { newInterfaceActive } from '#lib/newui/state';
import { searchOptionsFromParams, searchStoreKey } from '#lib/searchParams';
import { searchCacheStore } from '#lib/store';
import { error } from '@sveltejs/kit';
import { get } from 'svelte/store';

export async function load({ params, url }) {
	const options = searchOptionsFromParams(url.searchParams);
	const type = options.type ?? 'all';

	// The new interface fetches by itself, with its own loading and error states.
	if (get(newInterfaceActive)) {
		return {
			slug: params.searchQuery,
			searchType: type,
			searchStoreId: searchStoreKey(options, params.searchQuery),
			options
		};
	}

	const searchStoreId = type + params.searchQuery;
	const search = get(searchCacheStore)[searchStoreId];

	if (!search) {
		try {
			searchCacheStore.set({
				...get(searchCacheStore),
				[searchStoreId]: await getSearch(params.searchQuery, { type: type })
			});
		} catch (errorMessage: any) {
			error(500, errorMessage);
		}
	} else {
		getSearch(params.searchQuery, { type: type }).then((newSearch) => {
			searchCacheStore.set({
				[searchStoreId]: excludeDuplicateFeeds(search, newSearch) as (
					Channel | Video | Playlist | HashTag
				)[],
				...get(searchCacheStore)
			});
		});
	}

	return {
		slug: params.searchQuery,
		searchType: type,
		searchStoreId: searchStoreId,
		options
	};
}
