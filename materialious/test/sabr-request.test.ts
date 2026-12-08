// Run with: node --test test/
//
// What the SABR adapter gives googlevideo beyond its signed URL
// (src/lib/player/sabr/request.ts): the playback nonce and the UMP flags on
// the stream's address, and the client headers on each media request.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sabrRequestHeaders, sabrStreamingUrl } from '../src/lib/player/sabr/request.ts';

const signed =
	'https://rr2---sn-abc.googlevideo.com/videoplayback?sabr=1&expire=1796747081&c=WEB&cver=2.20261206.00.00&sparams=expire,ei,sabr&sig=abc';

test('a SABR address carries the playback nonce and the UMP flags', () => {
	const url = new URL(sabrStreamingUrl(signed, 'abcdefghijklmnop'));
	assert.equal(url.searchParams.get('cpn'), 'abcdefghijklmnop');
	assert.equal(url.searchParams.get('ump'), '1');
	assert.equal(url.searchParams.get('sip'), '1');
	// The signed parameters it came with are untouched.
	assert.equal(url.searchParams.get('sig'), 'abc');
	assert.equal(url.searchParams.get('expire'), '1796747081');
});

test('the signed sparams list is left exactly as it came', () => {
	// googlevideo checks `sparams` against the signature: a name added to it
	// (a `cpn` that was never signed) is answered with `403` and an empty body,
	// not with media. Measured on a live server ABR URL.
	const sparams = 'expire,ei,sabr';
	const url = new URL(sabrStreamingUrl(signed, 'abcdefghijklmnop'));
	assert.equal(url.searchParams.get('sparams'), sparams);
	assert.equal(url.toString().includes(',cpn'), false);
});

test('the nonce is added to the URL, never to the signed list', () => {
	const withoutSparms = 'https://rr2---sn-abc.googlevideo.com/videoplayback?sabr=1&sig=abc';
	const url = new URL(sabrStreamingUrl(withoutSparms, 'abcdefghijklmnop'));
	assert.equal(url.searchParams.get('cpn'), 'abcdefghijklmnop');
	assert.equal(url.searchParams.get('sparams'), null);
});

test('building the address twice gives the same address', () => {
	const once = sabrStreamingUrl(signed, 'abcdefghijklmnop');
	assert.equal(sabrStreamingUrl(once, 'abcdefghijklmnop'), once);
});

test('the client headers a media request needs', () => {
	assert.deepEqual(
		sabrRequestHeaders({ cpn: 'x', clientName: 'WEB', clientVersion: '2.2026', visitorData: 'v1' }),
		{
			'X-Youtube-Client-Version': '2.2026',
			'X-Youtube-Client-Name': '1',
			'X-Goog-Visitor-Id': 'v1'
		}
	);
	// A client googlevideo does not know by number still names its version.
	assert.deepEqual(sabrRequestHeaders({ cpn: 'x', clientName: 'UNKNOWN', clientVersion: '1' }), {
		'X-Youtube-Client-Version': '1'
	});
});
