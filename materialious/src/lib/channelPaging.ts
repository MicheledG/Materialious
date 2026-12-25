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
		return { more, ended: more.getContinuation === undefined };
	}
	if (typeof list.continuation === 'undefined') return { ended: true };
	const more = await ask(channelId, { ...options, continuation: list.continuation });
	const ended = more.continuation === undefined || list.continuation === more.continuation;
	list.continuation = more.continuation;
	return { more, ended };
}
