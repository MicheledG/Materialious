import assert from 'node:assert/strict';
import test from 'node:test';
import {
	askForOriginals,
	isListRequest,
	jointByline,
	phrasesInEnglish,
	withOriginalTitles
} from '../src/lib/api/youtubejs/originalTitles.ts';
import { ageOfText } from '../src/lib/feed/engine/age.ts';
import { lockupStats } from '../src/lib/api/youtubejs/lockup.ts';

const english = (text: string) => JSON.parse(phrasesInEnglish(JSON.stringify({ text }))).text;
const API = 'https://www.youtube.com/youtubei/v1/';

test('only the list endpoints ask for original titles', () => {
	for (const name of ['search', 'browse', 'next?prettyPrint=false&alt=json'])
		assert.equal(isListRequest(API + name), true, name);
	for (const name of ['player', 'player?x=1', 'music/get_search_suggestions', 'nextish', 'att/get'])
		assert.equal(isListRequest(API + name), false, name);
});

test('the request changes its language and nothing else', () => {
	const body = {
		context: { client: { hl: 'en', gl: 'IT', clientName: 'WEB' }, user: {} },
		query: 'a'
	};
	assert.deepEqual(JSON.parse(askForOriginals(JSON.stringify(body))!), {
		context: { client: { hl: 'fil', gl: 'IT', clientName: 'WEB' }, user: {} },
		query: 'a'
	});
	assert.equal(askForOriginals('not json'), undefined);
	assert.equal(askForOriginals(new Uint8Array(2)), undefined);
	assert.equal(askForOriginals('{"query":"a"}'), undefined);
});

test('ages, counts, dates and badges are English again', () => {
	const pairs: [string, string][] = [
		['1 araw ang nakalipas', '1 day ago'],
		['4 (na) linggo ang nakalipas', '4 weeks ago'],
		['17 taon ang nakalipas (na-edit)', '17 years ago (edited)'],
		['Nai-stream 5 oras ang nakalipas', 'Streamed 5 hours ago'],
		['452,601,366 panonood', '452,601,366 views'],
		['1 panonood', '1 view'],
		['Walang panonood', 'No views'],
		['3.2K panonood', '3.2K views'],
		[' ang nanonood', ' watching'],
		['7.6K ang nanonood', '7.6K watching'],
		['2 ang naghihintay', '2 waiting'],
		['95 (na) video', '95 videos'],
		['Dis 22, 2026', 'Dec 22, 2026'],
		['Na-stream nang live noong Dis 28, 2018', 'Streamed live on Dec 28, 2018'],
		['Naka-iskedyul para sa 12/28/26, 20:00', 'Scheduled for 12/28/26, 20:00'],
		['Nalalapit', 'Upcoming'],
		['Mga Video', 'Videos'],
		['Pinakaluma', 'Oldest'],
		['Lofi Girl, Towerz, at marami pang iba', 'Lofi Girl, Towerz, and more']
	];
	for (const [from, to] of pairs) assert.equal(english(from), to);
});

test('a phrase inside a title stays as its author wrote it', () => {
	for (const title of [
		'Ang 3 araw ang nakalipas',
		'Live at Wembley',
		'"1 taon ang nakalipas"',
		'Il micro-drama del Campo Largo, presto su Mediaset',
		'3 days ago'
	])
		assert.equal(english(title), title);
});

test('the readers of ages and live states understand the result', () => {
	assert.equal(ageOfText(english('2 araw ang nakalipas')), 2 * 86_400_000);
	const stats = (cell: string) => lockupStats([[english(cell)]], []);
	assert.equal(stats('5.8K ang nanonood').liveNow, true);
	assert.equal(stats('5.8K ang nanonood').viewCount, 5800);
	assert.equal(stats('Naka-iskedyul para sa 12/28/26, 20:00').isUpcoming, true);
	assert.equal(stats('Walang panonood').viewCount, 0);
});

test('the names of a joint video are joined in English', () => {
	assert.equal(jointByline('NASA at NASA Johnson'), 'NASA and NASA Johnson');
	assert.equal(jointByline('Sky Sport F1 at 2 pa'), 'Sky Sport F1 and 2 more');
	assert.equal(jointByline('Geopop'), 'Geopop');
});

test('a list answer is rewritten, a player answer and a refusal are not', async () => {
	const sent: string[] = [];
	let status = 200;
	const fetch = withOriginalTitles(async (_, init) => {
		sent.push(String(init?.body));
		return new Response('{"text":"2 oras ang nakalipas"}', { status });
	});
	const init = { method: 'POST', body: '{"context":{"client":{"hl":"en"}}}' };
	assert.deepEqual(await (await fetch(`${API}next`, init)).json(), { text: '2 hours ago' });
	assert.match(sent[0], /"hl":"fil"/);
	assert.deepEqual(await (await fetch(`${API}player`, init)).json(), {
		text: '2 oras ang nakalipas'
	});
	assert.match(sent[1], /"hl":"en"/);
	status = 429;
	assert.equal((await fetch(`${API}browse`, init)).status, 429);
});
