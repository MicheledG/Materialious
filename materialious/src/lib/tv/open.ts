import { push, openVideo } from './nav';
import type { TvItem } from './items';

/** What choosing a card does. */
export function openItem(item: TvItem, playlistId?: string | null): void {
	if (item.kind === 'channel') push({ kind: 'channel', id: item.id, name: item.title });
	else if (item.kind === 'playlist') push({ kind: 'playlist', id: item.id, title: item.title });
	else openVideo(item.id, playlistId);
}
