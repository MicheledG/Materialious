// The pages of a channel's tab, for the channel page and for the Shorts pager opened from it.
import type { ChannelContent, ChannelOptions } from '#lib/api/model';

type Ask = (channelId: string, options: ChannelOptions) => Promise<ChannelContent>;

/**
 * The page after `list`, whose own marker moves on to the one after that. `more` is undefined
 * when there was nothing to ask for; `ended` says that no page follows.
 */
export async function nextChannelPage(
	list: ChannelContent,
	channelId: string,
	options: Omit<ChannelOptions, 'continuation'>,
	ask: Ask
): Promise<{ more?: ChannelContent; ended: boolean }> {
	if (list.getContinuation) {
		const more = await list.getContinuation();
		list.getContinuation = more.getContinuation;
		// Such a list may carry a marker too, which only repeats the first page.
		if (!more.getContinuation) list.continuation = undefined;
		return { more, ended: more.getContinuation === undefined };
	}
	if (typeof list.continuation === 'undefined') return { ended: true };
	const more = await ask(channelId, { ...options, continuation: list.continuation });
	const ended = more.continuation === undefined || list.continuation === more.continuation;
	// A list kept for Back is not asked again once it has ended.
	list.continuation = ended ? undefined : more.continuation;
	return { more, ended };
}

/**
 * `list` with a page after it, without what it already has: YouTube repeats entries across pages, and a
 * page asked for before the viewer left can arrive beside the one asked for after they came back.
 */
export function joined<T extends object>(list: T[], page: T[], id: (item: T) => string): T[] {
	const known = new Set(list.map(id));
	return [...list, ...page.filter((item) => !known.has(id(item)) && known.add(id(item)))];
}
