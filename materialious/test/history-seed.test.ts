import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyProfile, type Profile } from '../src/lib/feed/engine/profile.ts';
import { seedProfileFromHistory, toHistoryEntries } from '../src/lib/feed/historySeed.ts';
import type { VideoWatchHistory } from '../src/lib/api/model.ts';

const row = (videoId: string, authorId: string | undefined, days: number): VideoWatchHistory => ({
	videoId,
	authorId,
	author: 'a',
	title: `Formula ${videoId}`,
	watched: new Date(Date.UTC(2026, 11, 10) - days * 86_400_000),
	lengthSeconds: 600,
	progress: 300,
	id: videoId,
	thumbnail: '',
	type: 'historyVideo'
});

function ports(initial: Profile, serverCopy?: Profile) {
	let p = initial;
	let syncs = 0;
	return {
		get profile() {
			return p;
		},
		get syncs() {
			return syncs;
		},
		ports: {
			sync: async () => {
				syncs++;
				if (serverCopy) p = serverCopy;
			},
			read: () => p,
			update: (c: (p: Profile, now: number) => Profile) => {
				p = c(p, Date.UTC(2026, 11, 10));
			}
		}
	};
}

test('rows without a channel or a date are dropped', () => {
	assert.equal(toHistoryEntries([row('a', undefined, 1), row('b', 'UC1', 1)]).length, 1);
});

test('a fresh profile with history is seeded once and marked', async () => {
	const h = ports(emptyProfile());
	const history = [row('v1', 'UC1', 1), row('v2', 'UC2', 5)];
	assert.equal(await seedProfileFromHistory(history, h.ports), true);
	assert.ok(h.profile.seeded);
	assert.deepEqual(Object.keys(h.profile.channels).sort(), ['UC1', 'UC2']);
	assert.equal(await seedProfileFromHistory(history, h.ports), false);
});

test('an empty history seeds nothing and leaves the profile unmarked', async () => {
	const h = ports(emptyProfile());
	assert.equal(await seedProfileFromHistory([], h.ports), false);
	assert.equal(h.profile.seeded, undefined);
	assert.equal(h.syncs, 0);
});

test('a server copy that already learned something wins over the seed', async () => {
	const server = emptyProfile();
	server.channels.UC9 = { d1: [1, 1, 0, 1, 1, 0, 0] };
	const h = ports(emptyProfile(), server);
	assert.equal(await seedProfileFromHistory([row('v1', 'UC1', 1)], h.ports), false);
	assert.deepEqual(Object.keys(h.profile.channels), ['UC9']);
});
