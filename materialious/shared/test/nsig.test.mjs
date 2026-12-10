import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
	answerNsigRequest,
	buildNsigScript,
	NsigError,
	NsigService,
	solveWithScript
} from '../dist/nsig.js';

// A minimal player script shaped like the real one for the extractor: a function
// expression with a URL constructor, `alr=yes`, and an `n` transform (reversed).
const fixture = readFileSync(new URL('./fixtures/player-mini.js', import.meta.url), 'utf8');
const PLAYER_ID = 'aabbccdd';

const fakeFetch = (log) => async (url) => {
	log.push(String(url));
	return new Response(fixture);
};

test('the n function is extracted and solves several values', () => {
	const solved = solveWithScript(buildNsigScript(fixture), ['abc_DEF-1', 'xyz']);
	assert.deepEqual(solved, { 'abc_DEF-1': '1-FED_cba_x', xyz: 'zyx_x' });
});

test('a script with no n function is an extract error', () => {
	assert.throws(() => buildNsigScript('var a = 1;'), (e) => e instanceof NsigError && e.code === 'extract');
});

test('a hostile script cannot reach the process and a loop is cut off', () => {
	const script = { output: 'exportedVars = { nsigFunction: () => { while (true) {} } };' };
	assert.throws(() => solveWithScript(script, ['abc'], 100), (e) => e.code === 'evaluate');
	const probe = { output: 'exportedVars = { nsigFunction: () => { return typeof process === "undefined" ? (() => { throw new Error("sandboxed") })() : null } };' };
	assert.throws(() => solveWithScript(probe, ['abc']), (e) => e.code === 'evaluate');
});

test('the service fetches a player once and only from youtube.com', async () => {
	const log = [];
	const service = new NsigService({ fetch: fakeFetch(log) });
	await service.solve(PLAYER_ID, ['abc']);
	await service.solve(PLAYER_ID, ['def']);
	assert.deepEqual(log, [`https://www.youtube.com/s/player/${PLAYER_ID}/player_es6.vflset/en_US/base.js`]);
	await assert.rejects(service.solve('../../evil', ['abc']), (e) => e.code === 'invalid_player_id');
	assert.equal(log.length, 1);
});

test('a failed player fetch is not cached', async () => {
	let calls = 0;
	const service = new NsigService({
		fetch: async () => (++calls === 1 ? new Response('', { status: 503 }) : new Response(fixture))
	});
	await assert.rejects(service.solve(PLAYER_ID, ['abc']), (e) => e.code === 'player_fetch');
	assert.deepEqual(await service.solve(PLAYER_ID, ['abc']), { abc: 'cba_x' });
});

test('the request body is validated and answered', async () => {
	const service = new NsigService({ fetch: fakeFetch([]) });
	assert.equal((await answerNsigRequest(null, service)).status, 400);
	assert.equal((await answerNsigRequest({ playerId: PLAYER_ID, n: 'abc' }, service)).status, 400);
	assert.equal((await answerNsigRequest({ playerId: PLAYER_ID, n: Array(17).fill('a') }, service)).status, 400);
	assert.equal((await answerNsigRequest({ playerId: PLAYER_ID, n: ['a b'] }, service)).status, 400);
	assert.equal((await answerNsigRequest({ playerId: 'nope', n: ['abc'] }, service)).status, 400);
	const ok = await answerNsigRequest({ playerId: PLAYER_ID, n: ['abc'] }, service);
	assert.deepEqual(ok, { status: 200, body: { solved: { abc: 'cba_x' }, signatureTimestamp: 20431 } });
	const stampOnly = await answerNsigRequest({ playerId: PLAYER_ID, n: [] }, service);
	assert.deepEqual(stampOnly, { status: 200, body: { solved: {}, signatureTimestamp: 20431 } });
	const down = new NsigService({ fetch: async () => new Response('', { status: 500 }) });
	assert.equal((await answerNsigRequest({ playerId: PLAYER_ID, n: ['abc'] }, down)).status, 502);
});

// The real player script is 2.7 MB and not committed; point at one to check the
// extractor still matches what YouTube ships (the same file the probe saves).
const realPlayer = process.env.NSIG_REAL_PLAYER;
test('the extractor handles a real player script', { skip: !realPlayer || !existsSync(realPlayer) }, () => {
	const solved = solveWithScript(buildNsigScript(readFileSync(realPlayer, 'utf8')), ['abcdefghijklmnop']);
	assert.match(solved.abcdefghijklmnop, /^[A-Za-z0-9_-]+$/);
	assert.notEqual(solved.abcdefghijklmnop, 'abcdefghijklmnop');
});
