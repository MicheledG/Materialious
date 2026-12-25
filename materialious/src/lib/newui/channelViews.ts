// How the last few channel pages were left, so that Back opens them the same: the tab, the order
// and the pages read so far. In memory only.
import type { ChannelContent, ChannelContentTypes, ChannelSortBy } from '#lib/api/model';

export type Tab = ChannelContentTypes | 'about';
export type ChannelView = {
	slug: string;
	tab: Tab;
	sortBy: ChannelSortBy;
	displayContent: ChannelContent;
};

const KEPT = 5;
const views = new Map<string, ChannelView>();

export function keepView(view: ChannelView): void {
	views.delete(view.slug);
	views.set(view.slug, view);
	if (views.size > KEPT) views.delete(views.keys().next().value as string);
}

export function channelView(slug: string): ChannelView | undefined {
	return views.get(slug);
}
