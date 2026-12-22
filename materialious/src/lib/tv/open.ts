import { push, openVideo, shorts } from './nav';
import type { TvItem } from './items';
import { noteClick } from '#lib/feed/feedActions';

/** What choosing a card does; `siblings` are the cards of its shelf (a Shorts shelf plays on). */
export function openItem(item: TvItem, playlistId?: string | null, siblings?: TvItem[]): void {
	// A press can land on a card its page is just taking away.
	if (!item) return;
	if (item.short) {
		shorts.ids = (siblings ?? [item]).filter((entry) => entry.short).map((entry) => entry.id);
		openVideo(item.id, null, undefined, true);
	} else if (item.kind === 'channel') push({ kind: 'channel', id: item.id, name: item.title });
	else if (item.kind === 'playlist') push({ kind: 'playlist', id: item.id, title: item.title });
	else {
		if (item.home) noteClick(item.channelId);
		openVideo(item.id, playlistId);
	}
}
