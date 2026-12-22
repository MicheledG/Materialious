import assert from 'node:assert/strict';
import test from 'node:test';
import {
	emptyProfile,
	parseProfile,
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
	const waits = { count: 0 };
	let current = local;
	return {
		writes,
		removed,
		waits,
		get local() {
			return current;
		},
		ports: {
			read: async () => {
				if (remote instanceof Error) throw remote;
				return remote;
			},
			write: async (rows: [string, string][], remove: string[]) => {
				writes.push(...rows.map(([key]) => key));
				removed.push(...remove);
			},
			wait: async () => void waits.count++,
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

test('a copy damaged by two writers is replaced once it stays damaged', async () => {
	for (const rows of [
		new Map<string, unknown>([
			['feedProfile.n', '1'],
			['feedProfile.0', '{not json']
		]),
		(() => {
			const cut = rowsOf(withChannels(120));
			cut.delete('feedProfile.1');
			return cut;
		})(),
		new Map<string, unknown>([['feedProfile.0', '{"v":1}']])
	]) {
		const f = fake(rows, withChannels(2));
		assert.equal((await syncWithGuard(f.ports)).status, 'written');
		assert.equal(f.waits.count, 1);
		assert.ok(f.writes.includes('feedProfile.0'));
		assert.equal(Object.keys(f.local.channels).length, 2);
	}
});

test('a damaged copy that changes while waiting is left to its writer', async () => {
	const f = fake(new Map(), withChannels(2));
	let reads = 0;
	f.ports.read = async () =>
		new Map([
			['feedProfile.n', '1'],
			['feedProfile.0', `{broken ${reads++}`]
		]);
	assert.equal((await syncWithGuard(f.ports)).status, 'unreadable-remote');
	assert.deepEqual(f.writes, []);
});

test('a copy whole again after the wait is merged, not replaced', async () => {
	const f = fake(new Map(), withChannels(2, 'l'));
	let reads = 0;
	f.ports.read = async () =>
		reads++ === 0 ? new Map([['feedProfile.n', '4']]) : rowsOf(withChannels(3, 'r'));
	assert.equal((await syncWithGuard(f.ports)).status, 'written');
	assert.equal(Object.keys(f.local.channels).length, 5);
});

test('a device that has learned nothing does not replace a damaged copy', async () => {
	const f = fake(new Map([['feedProfile.n', '4']]), emptyProfile());
	assert.equal((await syncWithGuard(f.ports)).status, 'unreadable-remote');
	assert.deepEqual(f.writes, []);
});

test('the size budget may trim a few channels, and the sync goes on', async () => {
	const f = fake(rowsOf(withChannels(10)), withChannels(1, 'new'));
	f.ports.serialize = (p, now) => {
		const copy = JSON.parse(JSON.stringify(p)) as Profile;
		for (const id of Object.keys(copy.channels).slice(9)) delete copy.channels[id];
		return serializeProfile(copy, now);
	};
	assert.equal((await syncWithGuard(f.ports)).status, 'written');
});

test('an entry glued from two writes is dropped, the rest is kept', () => {
	const p = withChannels(2);
	p.channels.c0.d1 = [0.967, 0.677, 0, 20722, 2995397.865, 0, 20795];
	const text = JSON.stringify(p);
	assert.deepEqual(Object.keys(parseProfile(text).channels), ['c1']);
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

test('a write carries every row, so none of another device stays beside it', async () => {
	const remote = rowsOf(withChannels(60));
	const local = withChannels(60);
	local.channels.zz = { d1: [1, 1, 0, 1, 1, 0, 0] };
	const f = fake(remote, local);
	assert.equal((await syncWithGuard(f.ports)).status, 'written');
	assert.deepEqual(f.writes, [...rowsOf(f.local).keys()]);
});
