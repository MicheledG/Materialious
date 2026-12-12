import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LIMITS, RemoteRelay, normalizePairingCode } from '../src/lib/server/remote/relay.ts';
import { commandSchema, idleState, stateSchema, interpolatedPosition } from '../src/lib/remote/protocol.ts';
import type { ReceiverEvent, SessionEvent } from '../src/lib/remote/protocol.ts';

const TV = 'tv-living-room-1';

function fixture() {
	let now = 1_000_000;
	const relay = new RemoteRelay(() => now);
	const advance = (ms: number) => (now += ms);
	return { relay, advance };
}

function receiver(relay: RemoteRelay, userId = 'alice', id = TV, name = 'Living room') {
	const events: ReceiverEvent[] = [];
	const handle = relay.registerReceiver(userId, id, name, (e) => events.push(e));
	assert.ok(handle);
	return { events, handle: handle! };
}

describe('registration and visibility', () => {
	it('lists a receiver to its own account only', () => {
		const { relay } = fixture();
		const tv = receiver(relay);
		assert.equal(tv.events[0].event, 'hello');
		assert.deepEqual(
			relay.listReceivers('alice').map((r) => [r.id, r.name, r.own]),
			[[TV, 'Living room', true]]
		);
		assert.deepEqual(relay.listReceivers('bob'), []);
	});

	it('refuses a device id that belongs to another account, and malformed ids', () => {
		const { relay } = fixture();
		receiver(relay);
		assert.equal(relay.registerReceiver('bob', TV, 'x', () => {}), null);
		assert.equal(relay.registerReceiver('alice', 'short', 'x', () => {}), null);
		assert.equal(relay.registerReceiver('alice', '../../etc/passwd', 'x', () => {}), null);
	});

	it('caps receivers per account', () => {
		const { relay } = fixture();
		for (let i = 0; i < LIMITS.receiversPerUser; i++) receiver(relay, 'alice', 'device-id-' + i);
		assert.equal(relay.registerReceiver('alice', 'device-id-extra', 'x', () => {}), null);
		assert.ok(relay.registerReceiver('bob', 'device-id-bob1', 'x', () => {}));
	});

	it('cleans names', () => {
		const { relay } = fixture();
		receiver(relay, 'alice', TV, '  TV\u0000\n' + 'x'.repeat(100));
		assert.equal(relay.listReceivers('alice')[0].name.length, 40);
		assert.ok(!/[\u0000-\u001f]/.test(relay.listReceivers('alice')[0].name));
	});

	it('hides a receiver whose stream closed, keeps it through a short blip', () => {
		const { relay, advance } = fixture();
		const tv = receiver(relay);
		tv.handle.close();
		assert.deepEqual(relay.listReceivers('alice'), []);
		advance(30_000);
		// Re-registering inside the grace period keeps the same record.
		receiver(relay);
		assert.equal(relay.listReceivers('alice').length, 1);
	});

	it('a stale stream closing does not unregister the new one', () => {
		const { relay } = fixture();
		const first = receiver(relay);
		receiver(relay);
		first.handle.close();
		assert.equal(relay.listReceivers('alice').length, 1);
	});
});

describe('commands and state', () => {
	it('relays a command to the receiver with a clean sender name', () => {
		const { relay } = fixture();
		const tv = receiver(relay);
		assert.equal(relay.sendCommand('alice', TV, { type: 'pause' }, 'Pixel\u0007'), 'ok');
		const last = tv.events[tv.events.length - 1];
		assert.deepEqual(last, { event: 'command', from: 'Pixel', command: { type: 'pause' } });
	});

	it('answers notfound for foreign, unknown and offline receivers alike', () => {
		const { relay } = fixture();
		const tv = receiver(relay);
		assert.equal(relay.sendCommand('bob', TV, { type: 'play' }, 'x'), 'notfound');
		assert.equal(relay.sendCommand('alice', 'no-such-device', { type: 'play' }, 'x'), 'notfound');
		tv.handle.close();
		assert.equal(relay.sendCommand('alice', TV, { type: 'play' }, 'x'), 'notfound');
	});

	it('rate limits commands per account', () => {
		const { relay, advance } = fixture();
		receiver(relay);
		let limited = 0;
		for (let i = 0; i < LIMITS.commandsPerSecondPerUser + 5; i++) {
			if (relay.sendCommand('alice', TV, { type: 'play' }, 'x') === 'limited') limited++;
		}
		assert.equal(limited, 5);
		advance(1001);
		assert.equal(relay.sendCommand('alice', TV, { type: 'play' }, 'x'), 'ok');
	});

	it('fans state out to every controller, and a late one gets the last state', () => {
		const { relay } = fixture();
		receiver(relay);
		const a: SessionEvent[] = [];
		const b: SessionEvent[] = [];
		relay.attachController('alice', TV, (e) => a.push(e));
		const state = { ...idleState, videoId: 'dQw4w9WgXcQ', title: 'T', status: 'playing' as const };
		assert.equal(relay.publishState('alice', TV, state), 'ok');
		relay.attachController('alice', TV, (e) => b.push(e));
		assert.equal((a[a.length - 1] as { state: typeof state }).state.videoId, 'dQw4w9WgXcQ');
		assert.equal((b[0] as { state: typeof state }).state.title, 'T');
	});

	it('only the receiver account publishes state, and not too fast', () => {
		const { relay, advance } = fixture();
		receiver(relay);
		assert.equal(relay.publishState('bob', TV, idleState), 'notfound');
		let limited = 0;
		for (let i = 0; i < LIMITS.statesPerSecondPerReceiver + 3; i++) {
			if (relay.publishState('alice', TV, idleState) === 'limited') limited++;
		}
		assert.equal(limited, 3);
		advance(1001);
		assert.equal(relay.publishState('alice', TV, idleState), 'ok');
	});

	it('tells controllers when the receiver goes and comes back', () => {
		const { relay } = fixture();
		const tv = receiver(relay);
		const seen: string[] = [];
		relay.attachController('alice', TV, (e) => seen.push(e.event));
		tv.handle.close();
		receiver(relay);
		assert.deepEqual(seen, ['state', 'offline', 'state']);
	});

	it('refuses controllers that cannot see the receiver, and caps them', () => {
		const { relay } = fixture();
		receiver(relay);
		assert.equal(relay.attachController('bob', TV, () => {}), null);
		for (let i = 0; i < LIMITS.controllersPerReceiver; i++) {
			assert.ok(relay.attachController('alice', TV, () => {}));
		}
		assert.equal(relay.attachController('alice', TV, () => {}), null);
	});
});

describe('pairing', () => {
	it('links another account with a code, once', () => {
		const { relay } = fixture();
		const tv = receiver(relay);
		const minted = relay.mintPairing('alice', TV)!;
		assert.match(minted.code, /^[0-9A-HJKMNP-TV-Z]{8}$/);
		const result = relay.pair('bob', '10.0.0.1', minted.code.slice(0, 4) + '-' + minted.code.slice(4).toLowerCase());
		assert.deepEqual(result, { ok: true, id: TV, name: 'Living room' });
		assert.deepEqual(tv.events[tv.events.length - 1], { event: 'links', count: 1 });
		assert.equal(relay.listReceivers('bob')[0].own, false);
		assert.equal(relay.sendCommand('bob', TV, { type: 'play' }, 'x'), 'ok');
		// Single use: a second account cannot reuse it.
		assert.deepEqual(relay.pair('carol', '10.0.0.2', minted.code), { ok: false, reason: 'invalid' });
		assert.deepEqual(relay.listReceivers('carol'), []);
	});

	it('expires codes and replaces the previous code', () => {
		const { relay, advance } = fixture();
		receiver(relay);
		const first = relay.mintPairing('alice', TV)!;
		const second = relay.mintPairing('alice', TV)!;
		assert.equal(relay.pair('bob', 'a', first.code).ok, false);
		advance(LIMITS.codeTtlMs + 1);
		assert.equal(relay.pair('bob', 'a', second.code).ok, false);
	});

	it('only the owner mints a code', () => {
		const { relay } = fixture();
		receiver(relay);
		assert.equal(relay.mintPairing('bob', TV), null);
	});

	it('locks a caller out after repeated wrong codes, even for a right one', () => {
		const { relay, advance } = fixture();
		receiver(relay);
		const { code } = relay.mintPairing('alice', TV)!;
		for (let i = 0; i < LIMITS.pairFailures; i++) {
			assert.deepEqual(relay.pair('mallory', '9.9.9.9', 'ZZZZZZZZ'), { ok: false, reason: 'invalid' });
		}
		assert.deepEqual(relay.pair('mallory', '9.9.9.9', code), { ok: false, reason: 'limited' });
		// Same address under another account is limited too; another address is not.
		assert.deepEqual(relay.pair('eve', '9.9.9.9', code), { ok: false, reason: 'limited' });
		advance(LIMITS.pairWindowMs + 1);
		assert.equal(relay.pair('mallory', '9.9.9.9', relay.mintPairing('alice', TV)!.code).ok, true);
	});

	it('a link ends after its lifetime and when the owner revokes', () => {
		const { relay, advance } = fixture();
		receiver(relay);
		relay.pair('bob', 'a', relay.mintPairing('alice', TV)!.code);
		advance(LIMITS.linkTtlMs + 1);
		assert.deepEqual(relay.listReceivers('bob'), []);

		relay.pair('bob', 'a', relay.mintPairing('alice', TV)!.code);
		const seen: string[] = [];
		relay.attachController('bob', TV, (e) => seen.push(e.event));
		assert.equal(relay.revokeLinks('bob', TV), false);
		assert.equal(relay.revokeLinks('alice', TV), true);
		assert.deepEqual(relay.listReceivers('bob'), []);
		assert.equal(relay.sendCommand('bob', TV, { type: 'play' }, 'x'), 'notfound');
		assert.deepEqual(seen, ['state', 'offline']);
	});

	it('codes are normalised like quick connect', () => {
		assert.equal(normalizePairingCode('ab-cl o'), 'ABC10');
	});
});

describe('protocol', () => {
	it('accepts valid commands and strips unknown fields', () => {
		const parsed = commandSchema.parse({ type: 'seek', to: 12.5, extra: 1 });
		assert.deepEqual(parsed, { type: 'seek', to: 12.5 });
	});

	it('rejects what a button on the TV could not do', () => {
		for (const bad of [
			{ type: 'load', videoId: 'https://evil.example/x' },
			{ type: 'load', videoId: 'short' },
			{ type: 'seek', to: -1 },
			{ type: 'seek', to: Number.NaN },
			{ type: 'volume', level: 2 },
			{ type: 'navigate', url: 'file:///etc/passwd' },
			{ type: 'seekBy', delta: 99999 },
			{ type: 'load', videoId: 'dQw4w9WgXcQ', queue: new Array(51).fill({ videoId: 'dQw4w9WgXcQ' }) }
		]) {
			assert.equal(commandSchema.safeParse(bad).success, false, JSON.stringify(bad));
		}
	});

	it('parses the idle state and interpolates only while playing', () => {
		assert.ok(stateSchema.safeParse(idleState).success);
		const playing = { ...idleState, status: 'playing' as const, position: 10, duration: 100 };
		assert.equal(interpolatedPosition(playing, 0, 3000), 13);
		assert.equal(interpolatedPosition({ ...playing, status: 'paused' }, 0, 3000), 10);
		assert.equal(interpolatedPosition({ ...playing, position: 99 }, 0, 9000), 100);
	});
});

describe('controller names', () => {
	it('tells the receiver who attached, and only when a name is given', () => {
		const { relay } = fixture();
		const tv = receiver(relay);
		relay.attachController('alice', TV, () => {}, 'Pixel\u0007 7');
		relay.attachController('alice', TV, () => {});
		assert.deepEqual(
			tv.events.filter((e) => e.event === 'controller'),
			[{ event: 'controller', name: 'Pixel 7' }]
		);
	});
});
