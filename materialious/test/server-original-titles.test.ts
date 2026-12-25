import assert from 'node:assert/strict';
import test from 'node:test';
import { OriginalTitles, panelTitles } from '../src/lib/server/youtube/originalTitles.ts';

const panel = (videos: [string, string, boolean?][]) => ({
	contents: {
		twoColumnWatchNextResults: {
			playlist: {
				playlist: {
					contents: videos.map(([videoId, title, gone]) => ({
						playlistPanelVideoRenderer: {
							videoId,
							title: { simpleText: title },
							...(gone ? {} : { lengthText: { simpleText: '1:00' } })
						}
					}))
				}
			}
		}
	}
});

function youtube(videos: [string, string, boolean?][], made = 303) {
	const calls: string[] = [];
	const send = async (url: string, init?: RequestInit) => {
		calls.push(url + (init?.body ?? ''));
		return url.includes('watch_videos')
			? new Response(null, {
					status: made,
					headers: made === 303 ? { location: '/watch?v=a&list=TLGGabc' } : {}
				})
			: Response.json(panel(videos));
	};
	return { calls, send };
}

test('a removed video has no title of its own', () => {
	assert.deepEqual(
		[
			...panelTitles(
				panel([
					['a', 'Uno'],
					['b', '[Private video]', true]
				])
			)
		],
		[['a', 'Uno']]
	);
	assert.equal(panelTitles({}).size, 0);
});

test('unknown titles are asked for once, together, and kept', async () => {
	const { calls, send } = youtube([
		['a', 'Uno'],
		['b', 'Due']
	]);
	const titles = new OriginalTitles(send, 'v');
	assert.deepEqual(await titles.of(['a', 'b', 'a', 'gone']), { a: 'Uno', b: 'Due' });
	assert.match(calls[0], /video_ids=a,b,gone$/);
	assert.match(calls[1], /"hl":"fil".*"playlistId":"TLGGabc"/);
	assert.deepEqual(await titles.of(['b', 'gone']), { b: 'Due' });
	assert.equal(calls.length, 2);
});

test('after a failure YouTube is left alone for a minute', async () => {
	let now = 0;
	const { calls, send } = youtube([['a', 'Uno']], 429);
	const titles = new OriginalTitles(send, 'v', () => now);
	assert.deepEqual(await titles.of(['a']), {});
	assert.deepEqual(await titles.of(['a']), {});
	assert.equal(calls.length, 1);
	now = 60_000;
	await titles.of(['a']);
	assert.equal(calls.length, 2);
});

test('an id YouTube does not know costs only its own part of the set', async () => {
	const names: [string, string][] = ['a', 'b', 'c', 'd'].map((id) => [id, id.toUpperCase()]);
	const send = async (url: string, init?: RequestInit) => {
		const asked = /video_ids=(.*)$/.exec(url)?.[1].split(',');
		if (asked)
			return new Response(null, {
				status: 303,
				headers: {
					location: asked.includes('bad') ? '/watch?v=a' : `/watch?list=${asked.join('-')}`
				}
			});
		const listed = JSON.parse(String(init?.body)).playlistId.split('-');
		return Response.json(panel(names.filter(([id]) => listed.includes(id))));
	};
	assert.deepEqual(await new OriginalTitles(send, 'v').of(['a', 'b', 'c', 'bad', 'd']), {
		a: 'A',
		b: 'B',
		c: 'C',
		d: 'D'
	});
});
