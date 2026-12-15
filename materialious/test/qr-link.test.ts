// Run with: node --test test/
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

import {
	buildLinkUrl,
	formatCode,
	normalizeLinkCode,
	parseLinkUrl
} from '../src/lib/qr/linkUrl.ts';
import { clock, secondsLeft, startRenewal } from '../src/lib/qr/renewal.ts';
import { qrPath } from '../src/lib/qr/matrix.ts';

test('buildLinkUrl carries the code and the kind, nothing else', () => {
	assert.equal(
		buildLinkUrl('https://yt.miro.micheledg.it', 'q', 'abcd-ef12'),
		'https://yt.miro.micheledg.it/link?c=ABCDEF12&k=q'
	);
	assert.equal(
		buildLinkUrl('https://x.test/', 'p', 'ABCDEFGH'),
		'https://x.test/link?c=ABCDEFGH&k=p'
	);
});

test('parseLinkUrl round-trips and folds look-alikes', () => {
	const url = buildLinkUrl('https://x.test', 'q', 'ABCD1234');
	assert.deepEqual(parseLinkUrl(url), { kind: 'q', code: 'ABCD1234' });
	assert.deepEqual(parseLinkUrl('?c=abcdlo12&k=p'), { kind: 'p', code: 'ABCD1012' });
	assert.deepEqual(parseLinkUrl('/link?c=ABCD1234&k=q#frag'), { kind: 'q', code: 'ABCD1234' });
});

test('parseLinkUrl refuses anything that is not a code', () => {
	for (const bad of [
		'',
		'?c=ABCD&k=q',
		'?c=ABCD1234',
		'?c=ABCD1234&k=x',
		'?k=q',
		'?c=ABCD123U&k=q'
	]) {
		assert.equal(parseLinkUrl(bad), null, bad);
	}
});

test('normalizeLinkCode and formatCode', () => {
	assert.equal(normalizeLinkCode(' ab-cd 12o4 '), 'ABCD1204');
	assert.equal(formatCode('ABCD1234'), 'ABCD-1234');
});

test('clock and secondsLeft', () => {
	assert.equal(clock(300), '5:00');
	assert.equal(clock(61), '1:01');
	assert.equal(clock(-3), '0:00');
	assert.equal(secondsLeft(10_500, 10_000), 1);
	assert.equal(secondsLeft(9_000, 10_000), 0);
});

test('qrPath makes a square matrix of the expected version', () => {
	const { size, path } = qrPath('https://yt.miro.micheledg.it/link?c=ABCD1234&k=q');
	assert.ok(size >= 29 && size <= 41, `size ${size}`);
	assert.match(path, /^M\d+ \d+h\d+v1h-\d+z/);
});

function fakeMint(ttl: number, results: Array<'ok' | 'fail'>) {
	let calls = 0;
	return {
		get calls() {
			return calls;
		},
		mint: async () => {
			const result = results[Math.min(calls, results.length - 1)];
			calls++;
			return result === 'ok' ? { code: `C${calls}`, expires: Date.now() + ttl } : null;
		}
	};
}

const flush = async () => {
	for (let i = 0; i < 5; i++) await Promise.resolve();
};

test('renewal mints a new code when the shown one runs out', async () => {
	mock.timers.enable({ apis: ['setTimeout', 'Date'] });
	try {
		const source = fakeMint(300_000, ['ok']);
		const shown: string[] = [];
		const renewal = startRenewal({ mint: source.mint, onCode: (m) => shown.push(m.code) });
		await flush();
		assert.deepEqual(shown, ['C1']);
		mock.timers.tick(299_000);
		await flush();
		assert.deepEqual(shown, ['C1']);
		mock.timers.tick(1_000);
		await flush();
		assert.deepEqual(shown, ['C1', 'C2']);
		mock.timers.tick(300_000);
		await flush();
		assert.deepEqual(shown, ['C1', 'C2', 'C3']);
		renewal.stop();
		mock.timers.tick(900_000);
		await flush();
		assert.equal(source.calls, 3, 'stopped: no more codes');
	} finally {
		mock.timers.reset();
	}
});

test('renewal mints ahead by leadMs', async () => {
	mock.timers.enable({ apis: ['setTimeout', 'Date'] });
	try {
		const source = fakeMint(60_000, ['ok']);
		const shown: string[] = [];
		const renewal = startRenewal({
			mint: source.mint,
			onCode: (m) => shown.push(m.code),
			leadMs: 5_000
		});
		await flush();
		mock.timers.tick(55_000);
		await flush();
		assert.deepEqual(shown, ['C1', 'C2']);
		renewal.stop();
	} finally {
		mock.timers.reset();
	}
});

test('renewal backs off on errors and recovers', async () => {
	mock.timers.enable({ apis: ['setTimeout', 'Date'] });
	try {
		const source = fakeMint(300_000, ['fail', 'fail', 'fail', 'ok']);
		const fails: number[] = [];
		const shown: string[] = [];
		const renewal = startRenewal({
			mint: source.mint,
			onCode: (m) => shown.push(m.code),
			onFail: (n) => fails.push(n)
		});
		await flush();
		assert.equal(source.calls, 1);
		mock.timers.tick(1_999);
		await flush();
		assert.equal(source.calls, 1, 'first retry waits 2 s');
		mock.timers.tick(1);
		await flush();
		assert.equal(source.calls, 2);
		mock.timers.tick(3_999);
		await flush();
		assert.equal(source.calls, 2, 'second retry waits 4 s');
		mock.timers.tick(1);
		await flush();
		assert.equal(source.calls, 3);
		mock.timers.tick(8_000);
		await flush();
		assert.deepEqual(fails, [1, 2, 3]);
		assert.deepEqual(shown, ['C4']);
		renewal.stop();
	} finally {
		mock.timers.reset();
	}
});

test('renewal waits while hidden and resumes on wake', async () => {
	mock.timers.enable({ apis: ['setTimeout', 'Date'] });
	try {
		const source = fakeMint(60_000, ['ok']);
		let hidden = false;
		const shown: string[] = [];
		const renewal = startRenewal({
			mint: source.mint,
			onCode: (m) => shown.push(m.code),
			hidden: () => hidden
		});
		await flush();
		hidden = true;
		mock.timers.tick(60_000);
		await flush();
		mock.timers.tick(600_000);
		await flush();
		assert.equal(source.calls, 1, 'nothing minted for a hidden page');
		hidden = false;
		renewal.wake();
		await flush();
		assert.deepEqual(shown, ['C1', 'C2']);
		renewal.stop();
	} finally {
		mock.timers.reset();
	}
});

test('a code that arrives after stop is handed back, not shown', async () => {
	mock.timers.enable({ apis: ['setTimeout', 'Date'] });
	try {
		let release: (value: { code: string; expires: number }) => void = () => {};
		const discarded: string[] = [];
		const shown: string[] = [];
		const renewal = startRenewal({
			mint: () => new Promise((resolve) => (release = resolve)),
			onCode: (m) => shown.push(m.code),
			onDiscard: (m) => discarded.push(m.code)
		});
		renewal.stop();
		release({ code: 'LATE', expires: Date.now() + 1000 });
		await flush();
		assert.deepEqual(shown, []);
		assert.deepEqual(discarded, ['LATE']);
	} finally {
		mock.timers.reset();
	}
});

test('renewNow replaces the code at once', async () => {
	mock.timers.enable({ apis: ['setTimeout', 'Date'] });
	try {
		const source = fakeMint(300_000, ['ok']);
		const shown: string[] = [];
		const renewal = startRenewal({ mint: source.mint, onCode: (m) => shown.push(m.code) });
		await flush();
		renewal.renewNow();
		await flush();
		assert.deepEqual(shown, ['C1', 'C2']);
		mock.timers.tick(300_000);
		await flush();
		assert.deepEqual(shown, ['C1', 'C2', 'C3'], 'one timer only');
		renewal.stop();
	} finally {
		mock.timers.reset();
	}
});

test('assetLinks names the native app and its release certificate', async () => {
	const { assetLinks, ANDROID_PACKAGE } = await import('../src/lib/server/assetLinks.ts');
	const [entry] = assetLinks();
	assert.equal(entry.target.package_name, ANDROID_PACKAGE);
	assert.equal(ANDROID_PACKAGE, 'it.micheledg.materialious');
	assert.deepEqual(entry.relation, ['delegate_permission/common.handle_all_urls']);
	assert.match(entry.target.sha256_cert_fingerprints[0], /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
});
