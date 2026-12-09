import { filterContentListStore, filterContentUrlAutoUpdateStore } from '#lib/store';
import type { FeedItem } from '#lib/feed';

/**
 * Adds a content filter hiding the selected videos, or every channel they
 * belong to. Same rule the bulk bar of the old interface writes.
 */
export function hideSelected(items: readonly FeedItem[], field: 'videoId' | 'authorId'): boolean {
	const videos = items.filter((item) => 'videoId' in item);
	const values = [
		...new Set(
			videos.flatMap((item) => {
				if (field === 'videoId') return [item.videoId];
				return 'authorId' in item && item.authorId ? [item.authorId] : [];
			})
		)
	];
	if (!values.length) return false;
	const names = [
		...new Set(
			videos.flatMap((item) => {
				if (field === 'videoId') return [item.title];
				return 'author' in item && item.author ? [item.author] : [];
			})
		)
	];
	const note = `${field === 'videoId' ? 'Hidden videos' : 'Hidden channels'}: ${(names.length ? names : values).join(', ')}`;
	filterContentListStore.update((filters) => [
		...filters,
		{ type: 'video', conditions: [{ field, operator: 'in', values: [values], note }] }
	]);
	filterContentUrlAutoUpdateStore.set(false);
	return true;
}
