// How the last few channel pages were left, so that Back opens them the same: the tab, the order
// and the pages read so far. In memory only.
import type { ChannelContent, ChannelContentTypes, ChannelSortBy } from '#lib/api/model';

export type Tab = ChannelContentTypes | 'about';
export type ChannelView = {
	slug: string;
	tab: Tab;
	sortBy: ChannelSortBy;
	displayContent: ChannelContent;
	/** The search open over the videos, and what it found. */
	search?: { text: string; found: ChannelContent };
};

const KEPT = 5;
const views = new Map<string, ChannelView>();

/** `entry` is the history entry the page was open in: the same channel can be there twice. */
export function keepView(view: ChannelView, entry: number): void {
	const key = `${entry} ${view.slug}`;
	views.delete(key);
	views.set(key, view);
	if (views.size > KEPT) views.delete(views.keys().next().value as string);
}

export function channelView(slug: string, entry: number): ChannelView | undefined {
	return (
		views.get(`${entry} ${slug}`) ??
		[...views.values()].reverse().find((view) => view.slug === slug)
	);
}
