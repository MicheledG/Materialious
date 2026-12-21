// The first-seconds trace of the debug beacon (src/lib/player/startupTrace.ts): silent without a
// sink, 30 seconds long, one line per event with the time since the video opened.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	TRACE_WINDOW_MS,
	bufferedText,
	traceActive,
	traceBegin,
	traceLine
} from '../src/lib/player/startupTrace';

type Holder = {
	__tizenBeaconSend?: (kind: string, message: string) => void;
	__tvTraceOn?: boolean;
	__tvTrace?: { kind: string; line: string }[];
};
const holder = globalThis as unknown as Holder;

function reset() {
	delete holder.__tizenBeaconSend;
	delete holder.__tvTraceOn;
	delete holder.__tvTrace;
}

test('without a sink nothing is stored or sent', () => {
	reset();
	traceBegin('abc');
	assert.equal(traceActive(), false);
	traceLine('skips', 'seeking');
	assert.equal(holder.__tvTrace, undefined);
});

test('a beacon gets one line per event with the video and the time', () => {
	reset();
	const sent: [string, string][] = [];
	holder.__tizenBeaconSend = (kind, message) => sent.push([kind, message]);
	traceBegin('abc');
	traceLine('skips', 'seeking from 0.00 to 9.00', 0.5);
	traceLine('startup', 'mark first-frame');
	assert.equal(sent.length, 2);
	assert.equal(sent[0][0], 'skips');
	assert.match(sent[0][1], /^abc \+\d+ms t=0\.50 seeking from 0\.00 to 9\.00$/);
	assert.match(sent[1][1], /^abc \+\d+ms mark first-frame$/);
	reset();
});

test('the page can collect the lines itself', () => {
	reset();
	holder.__tvTraceOn = true;
	traceBegin('xyz');
	traceLine('skips', 'shaka gapjumped');
	assert.equal(holder.__tvTrace?.length, 1);
	assert.equal(holder.__tvTrace?.[0].kind, 'skips');
	reset();
});

test('nothing is traced after the first 30 seconds', async (t) => {
	reset();
	holder.__tvTraceOn = true;
	t.mock.method(performance, 'now', () => 0);
	traceBegin('late');
	t.mock.method(performance, 'now', () => TRACE_WINDOW_MS + 1);
	traceLine('skips', 'seeking');
	assert.equal(holder.__tvTrace, undefined);
	reset();
});

test('buffered ranges read as start-end pairs', () => {
	const ranges = { length: 2, start: (i: number) => [0, 8][i], end: (i: number) => [4.989, 12][i] };
	assert.equal(bufferedText(ranges), '[0.00-4.99,8.00-12.00]');
	assert.equal(bufferedText({ length: 0, start: () => 0, end: () => 0 }), '[]');
});
