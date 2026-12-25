import assert from 'node:assert/strict';
import test from 'node:test';
import { channelView, keepView } from '../src/lib/newui/channelViews.ts';

const view = (slug: string, tab = 'shorts') =>
	({ slug, tab, sortBy: 'popular', displayContent: { videos: [] } }) as never;

test('a channel page is remembered as it was left last, for the last five', () => {
	for (const slug of ['a', 'b', 'c', 'd', 'e']) keepView(view(slug));
	keepView(view('a', 'videos'));
	keepView(view('f'));
	assert.equal(channelView('a')?.tab, 'videos');
	assert.equal(channelView('b'), undefined);
	assert.equal(channelView('f')?.sortBy, 'popular');
});
