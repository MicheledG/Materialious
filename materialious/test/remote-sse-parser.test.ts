import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSseParser } from '../src/lib/remote/sseParser.ts';

test('events split across chunks, comments and CRLF', () => {
	const parser = createSseParser();
	assert.deepEqual(parser.push('retry: 3000\n\n: ping\n\ndata: {"a"'), []);
	assert.deepEqual(parser.push(':1}\n'), []);
	assert.deepEqual(parser.push('\ndata: {"b":2}\r\n\r\ndata: x\ndata: y\n\n'), [
		'{"a":1}',
		'{"b":2}',
		'x\ny'
	]);
});
