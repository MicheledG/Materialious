import assert from 'node:assert/strict';
import test from 'node:test';
import {
	emptyProfile,
	resetLearning,
	serializeProfile,
	type Profile
} from '../src/lib/feed/engine/profile.ts';
import { planWrites } from '../src/lib/feed/homeModel.ts';
import { syncWithGuard } from '../src/lib/feed/syncGuard.ts';

const NOW = Date.UTC(2026, 11, 14);

function withChannels(count: number, prefix = 'c'): Profile {
	const p = emptyProfile();
	for (let i = 0; i < count; i++) p.channels[`${prefix}${i}`] = { d1: [1, 1, 0, 1, 1, 0, 0] };
	return p;
}

/** A server's rows for a profile. */
function rowsOf(p: Profile): Map<string, string> {
	return new Map(planWrites(serializeProfile(p, NOW), 0).rows);
}

function fake(remote: Map<string, unknown> | Error, local: Profile) {
	const writes: string[] = [];
	const removed: string[] = [];
	let current = local;
	return {
		writes,
		removed,
		get local() {
			return current;
		},
		ports: {
			read: async () => {
				if (remote instanceof Error) throw remote;
				return remote;
			},
			write: async (key: string) => void writes.push(key),
			remove: async (key: string) => void removed.push(key),
			local: () => current,
			setLocal: (p: Profile) => void (current = p),
			now: () => NOW
		}
	};
}

test('a read that fails uploads nothing', async () => {
	const f = fake(new Error('offline'), withChannels(3));
	assert.equal((await syncWithGuard(f.ports)).status, 'read-failed');
	assert.deepEqual(f.writes, []);
});

test('a first sync merges the download before it uploads', async () => {
	const f = fake(rowsOf(withChannels(4, 'r')), withChannels(2, 'l'));
	const out = await syncWithGuard(f.ports);
	assert.equal(out.status, 'written');
	assert.equal(Object.keys(f.local.channels).length, 6);
	assert.ok(f.writes.length > 0);
});

test('a remote copy with missing chunks is never overwritten', async () => {
	const rows = rowsOf(withChannels(60));
	rows.set('feedProfile.n', '3');
	rows.delete('feedProfile.1');
	const f = fake(rows, withChannels(1));
	assert.equal((await syncWithGuard(f.ports)).status, 'unreadable-remote');
	assert.deepEqual(f.writes, []);
	assert.deepEqual(f.removed, []);
});

test('a remote copy that does not parse is never overwritten', async () => {
	const f = fake(
		new Map<string, unknown>([
			['feedProfile.n', '1'],
			['feedProfile.0', '{not json']
		]),
		withChannels(1)
	);
	assert.equal((await syncWithGuard(f.ports)).status, 'unreadable-remote');
	assert.deepEqual(f.writes, []);
});

test('chunks without their count are not a profile to replace', async () => {
	const f = fake(new Map<string, unknown>([['feedProfile.0', '{"v":1}']]), withChannels(1));
	assert.equal((await syncWithGuard(f.ports)).status, 'unreadable-remote');
	assert.deepEqual(f.writes, []);
});

test('nothing on the server yet: the local profile is uploaded', async () => {
	const f = fake(new Map(), withChannels(2));
	assert.equal((await syncWithGuard(f.ports)).status, 'written');
});

test('a write that would leave fewer channels than the server holds is refused', async () => {
	const f = fake(rowsOf(withChannels(5)), withChannels(1));
	// A serialization that loses channels, as an over-aggressive trim would.
	f.ports.serialize = (p, now) => {
		const copy = JSON.parse(JSON.stringify(p)) as Profile;
		for (const id of Object.keys(copy.channels).slice(2)) delete copy.channels[id];
		return serializeProfile(copy, now);
	};
	assert.equal((await syncWithGuard(f.ports)).status, 'fewer-channels');
	assert.deepEqual(f.writes, []);
});

test('a newer reset epoch may leave fewer channels', async () => {
	const remote = withChannels(5);
	const local = resetLearning(withChannels(0), NOW);
	const f = fake(rowsOf(remote), local);
	const out = await syncWithGuard(f.ports);
	assert.equal(out.status, 'written');
	assert.equal(Object.keys(f.local.channels).length, 0);
});

test('an unchanged profile is not written back', async () => {
	const same = withChannels(3);
	const f = fake(rowsOf(same), same);
	assert.equal((await syncWithGuard(f.ports)).status, 'unchanged');
	assert.deepEqual(f.writes, []);
});
