import assert from 'node:assert/strict';
import test from 'node:test';
import { channelView, keepView } from '../src/lib/newui/channelViews.ts';
import {
	currentEntry,
	noteNavigation,
	recalledScroll,
	rememberScroll
} from '../src/lib/newui/scrollMemory.ts';

const view = (slug: string, tab = 'shorts') =>
	({ slug, tab, sortBy: 'popular', displayContent: { videos: [] } }) as never;

test('a channel page is remembered as it was left last, for the last five', () => {
	for (const slug of ['a', 'b', 'c', 'd', 'e']) keepView(view(slug), 1);
	keepView(view('a', 'videos'), 1);
	keepView(view('f'), 1);
	assert.equal(channelView('a', 1)?.tab, 'videos');
	assert.equal(channelView('b', 1), undefined);
	assert.equal(channelView('f', 1)?.sortBy, 'popular');
});

test('a channel open twice in the history comes back each time as it was left there', () => {
	const first = currentEntry();
	keepView(view('x', 'shorts'), first);
	rememberScroll('/channel/x', 900);
	noteNavigation('link');
	noteNavigation('link');
	assert.equal(currentEntry(), first + 2);
	keepView(view('x', 'videos'), currentEntry());
	rememberScroll('/channel/x', 0);
	noteNavigation('popstate', -2);
	assert.equal(channelView('x', currentEntry())?.tab, 'shorts');
	assert.equal(recalledScroll('/channel/x'), 900);
});

test('when the count is off, the address alone still finds the last state', () => {
	keepView(view('y', 'playlists'), 40);
	assert.equal(channelView('y', 7)?.tab, 'playlists');
});
