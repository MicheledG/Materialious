// What a card on the TV shows (src/lib/tv/items.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	clockText,
	commentChunks,
	compactCount,
	pickThumbnail,
	toItem
} from '../src/lib/tv/items.js';

const NOW = Date.UTC(2026, 11, 10, 12, 0, 0);

test('a duration as the player writes it', () => {
	assert.equal(clockText(0), '');
	assert.equal(clockText(65), '1:05');
	assert.equal(clockText(3600 + 7 * 60 + 9), '1:07:09');
});

test('counts are compact', () => {
	assert.equal(compactCount(950), '950');
	assert.equal(compactCount(48000), '48K');
	assert.equal(compactCount(1250000), '1.3M');
	assert.equal(compactCount(2000000000), '2B');
});

test('the thumbnail nearest to a card, a little larger rather than smaller', () => {
	const images = [
		{ url: 'a', width: 120, height: 90 },
		{ url: 'b', width: 320, height: 180 },
		{ url: 'c', width: 640, height: 360 },
		{ url: 'd', width: 1280, height: 720 }
	];
	assert.equal(pickThumbnail(images, 480), 'c');
	assert.equal(pickThumbnail(images, 2000), 'd');
	assert.equal(pickThumbnail([], 480), '');
	assert.equal(pickThumbnail(null), '');
});

test('a video becomes a card with its length, age and channel', () => {
	const item = toItem(
		{
			type: 'video',
			videoId: 'abc',
			title: 'Pasta',
			author: 'Marta',
			authorId: 'UC1',
			lengthSeconds: 761,
			viewCount: 48000,
			published: NOW / 1000 - 3 * 3600,
			videoThumbnails: [{ url: 'u', width: 640, height: 360 }]
		},
		NOW
	);
	assert.equal(item?.kind, 'video');
	assert.equal(item?.duration, '12:41');
	assert.equal(item?.meta, 'Marta · 48K views · 3 hours ago');
	assert.equal(item?.thumb, 'u');
	assert.equal(item?.progress, 0);
});

test('a live stream has no duration and is marked live', () => {
	const item = toItem({ type: 'video', videoId: 'x', title: 't', liveNow: true, lengthSeconds: 0 });
	assert.equal(item?.live, true);
	assert.equal(item?.duration, '');
});

test('a history entry carries how far it was watched', () => {
	const item = toItem(
		{
			type: 'historyVideo',
			videoId: 'h1',
			title: 'Seen',
			author: 'A',
			lengthSeconds: 600,
			progress: 150,
			watched: new Date(NOW - 2 * 86400_000),
			thumbnail: 'thumb'
		},
		NOW
	);
	assert.equal(item?.progress, 0.25);
	assert.equal(item?.thumb, 'thumb');
	assert.equal(item?.meta, 'A · 2 days ago');
});

test('a channel and a playlist', () => {
	const channel = toItem({
		type: 'channel',
		author: 'Tech',
		authorId: 'UC2',
		subCount: 1250000,
		authorThumbnails: [{ url: 'p', width: 176, height: 176 }]
	});
	assert.equal(channel?.kind, 'channel');
	assert.equal(channel?.id, 'UC2');
	assert.equal(channel?.meta, '1.3M subscribers');

	const playlist = toItem({
		type: 'playlist',
		title: 'Mix',
		playlistId: 'PL1',
		playlistThumbnail: 'cover',
		author: 'Anna',
		videoCount: 12
	});
	assert.equal(playlist?.kind, 'playlist');
	assert.equal(playlist?.thumb, 'cover');
	assert.equal(playlist?.meta, 'Anna · 12 videos');
});

test('something that is not an item is none', () => {
	assert.equal(toItem(null), undefined);
	assert.equal(toItem({ type: 'hashtag', title: '#x' }), undefined);
});

test('the meta line is worded by the format it is given, not by the server', () => {
	const format = {
		views: (count: string) => `${count} visualizzazioni`,
		videos: (count: number) => `${count} video`,
		subscribers: (count: string) => `${count} iscritti`,
		decimal: () => '.',
		watching: (count: string) => `${count} spettatori`,
		waiting: (count: string) => `${count} in attesa`,
		none: () => 'Nessuna visualizzazione',
		dated: (text: string) => text,
		scheduled: (at: number) => `${at}`,
		ago: (_seconds: number, _now: number) => '3 ore fa'
	};
	const item = toItem(
		{
			type: 'video',
			videoId: 'v',
			title: 't',
			author: 'Marta',
			viewCount: 69000,
			viewCountText: '69K views',
			published: NOW / 1000 - 3 * 3600,
			publishedText: '3 hours ago'
		},
		NOW,
		0,
		format
	);
	assert.equal(item?.meta, 'Marta · 69K visualizzazioni · 3 ore fa');
	assert.equal(item?.stats, '69K visualizzazioni · 3 ore fa');
	const playlist = toItem(
		{ type: 'playlist', title: 'Mix', playlistId: 'PL1', author: 'Anna', videoCount: 12 },
		NOW,
		0,
		format
	);
	assert.equal(playlist?.meta, 'Anna · 12 video');
});

test('a server text is kept only when there is no timestamp to word', () => {
	const item = toItem(
		{ type: 'video', videoId: 'v', title: 't', author: 'A', publishedText: '4 ore fa' },
		NOW
	);
	assert.equal(item?.meta, 'A · 4 ore fa');
});

test('a video card keeps its meta line in parts, so a long one can drop the views and keep the age', () => {
	const format = {
		views: (count: string) => `${count} visualizzazioni`,
		videos: (count: number) => `${count} video`,
		subscribers: (count: string) => `${count} iscritti`,
		decimal: () => '.',
		watching: (count: string) => `${count} spettatori`,
		waiting: (count: string) => `${count} in attesa`,
		none: () => 'Nessuna visualizzazione',
		dated: (text: string) => text,
		scheduled: (at: number) => `${at}`,
		ago: (_seconds: number, _now: number) => '5 giorni fa'
	};
	const item = toItem(
		{
			type: 'video',
			videoId: 'v',
			title: 't',
			author: 'Cucina di Marta',
			viewCount: 83200,
			published: NOW / 1000 - 5 * 86400
		},
		NOW,
		0,
		format
	);
	assert.deepEqual(item?.parts, {
		channel: 'Cucina di Marta',
		views: '83.2K visualizzazioni',
		age: '5 giorni fa'
	});
	const history = toItem(
		{
			type: 'historyVideo',
			videoId: 'v',
			title: 't',
			author: 'A',
			viewCount: 5,
			watched: NOW / 1000 - 60,
			progress: 3,
			lengthSeconds: 60
		},
		NOW,
		0,
		format
	);
	assert.equal(history?.parts?.views, '');
	assert.equal(history?.historyEntry, true);
});

test('a feed item tagged shortVideo is a Short only when its length says so', () => {
	const base = { videoId: 'a', title: 't', author: 'c', authorId: 'u', published: NOW / 1000 };
	// Invidious tags every subscription-feed item this way, a three-hour stream included.
	assert.equal(
		toItem({ ...base, type: 'shortVideo', lengthSeconds: 11084 }, NOW)?.short,
		undefined
	);
	assert.equal(toItem({ ...base, type: 'shortVideo', lengthSeconds: 42 }, NOW)?.short, true);
	// A search result or the Shorts tab carries no length at all.
	assert.equal(toItem({ ...base, type: 'shortVideo' }, NOW)?.short, true);
	assert.equal(toItem({ ...base, type: 'video', lengthSeconds: 42 }, NOW)?.short, undefined);
});

test('a related video word its English age again in the UI locale', () => {
	const base = { videoId: 'a', title: 't', author: 'c', authorId: 'u', type: 'video' };
	const format = {
		views: (v: string) => v,
		videos: (n: number) => `${n}`,
		subscribers: (v: string) => v,
		decimal: () => '.',
		watching: (count: string) => `${count} spettatori`,
		waiting: (count: string) => `${count} in attesa`,
		none: () => 'Nessuna visualizzazione',
		dated: (text: string) => text,
		scheduled: (at: number) => `${at}`,
		ago: (seconds: number, now: number) => `ago:${Math.round((now / 1000 - seconds) / 86400)}d`
	};
	assert.equal(
		toItem({ ...base, publishedText: '7d ago' }, NOW, 0, format as never)?.parts?.age,
		'ago:7d'
	);
	assert.equal(
		toItem({ ...base, publishedText: '3 months ago' }, NOW, 0, format as never)?.parts?.age,
		'ago:90d'
	);
	assert.equal(
		toItem({ ...base, publishedText: 'Streamed 2 weeks ago' }, NOW, 0, format as never)?.parts?.age,
		'ago:14d'
	);
	assert.equal(
		toItem({ ...base, publishedText: 'Live' }, NOW, 0, format as never)?.parts?.age,
		'Live'
	);
});

test('a views text with no number is worded again from its digits and suffix', () => {
	const format = {
		views: (count: string) => `${count} visualizzazioni`,
		videos: (count: number) => `${count} video`,
		subscribers: (count: string) => `${count} iscritti`,
		decimal: () => '.',
		watching: (count: string) => `${count} spettatori`,
		waiting: (count: string) => `${count} in attesa`,
		none: () => 'Nessuna visualizzazione',
		dated: (text: string) => text,
		scheduled: (at: number) => `${at}`,
		ago: (_seconds: number, _now: number) => '3 ore fa'
	};
	const base = { type: 'video', videoId: 'v', title: 't', author: 'Geopop' };
	const text = (viewCountText: string) =>
		toItem({ ...base, viewCountText, published: NOW / 1000 - 3 * 3600 }, NOW, 0, format)?.stats;
	assert.equal(text('81K views'), '81K visualizzazioni · 3 ore fa');
	assert.equal(text('1.2M views'), '1.2M visualizzazioni · 3 ore fa');
	assert.equal(text('1,234 views'), '1.2K visualizzazioni · 3 ore fa');
	assert.equal(text('No views'), 'Nessuna visualizzazione · 3 ore fa');
	assert.equal(text('1.2K watching'), '1.2K spettatori · 3 ore fa');
});

test('counts, views and subscribers use the decimal mark of the format', () => {
	const format = {
		views: (count: string) => `${count} visualizzazioni`,
		videos: (count: number) => `${count} video`,
		subscribers: (count: string) => `${count} iscritti`,
		decimal: () => ',',
		watching: (count: string) => `${count} spettatori`,
		waiting: (count: string) => `${count} in attesa`,
		none: () => 'Nessuna visualizzazione',
		dated: (text: string) => text,
		scheduled: (at: number) => `${at}`,
		ago: () => '3 ore fa'
	};
	assert.equal(compactCount(1_300_000, format), '1,3M');
	const channel = toItem(
		{ type: 'channel', author: 'T', authorId: 'u', subCount: 1_250_000 },
		NOW,
		0,
		format
	);
	assert.equal(channel?.meta, '1,3M iscritti');
	const video = toItem(
		{ type: 'video', videoId: 'v', title: 't', viewCountText: '1.2M views' },
		NOW,
		0,
		format
	);
	assert.equal(video?.stats, '1,2M visualizzazioni');
});

test('a long comment is cut into pieces that lose no word', () => {
	assert.deepEqual(commentChunks('Short one'), ['Short one']);
	const long = Array.from({ length: 300 }, (_, i) => `word${i}`).join(' ');
	const chunks = commentChunks(long, 10, 50);
	assert.ok(chunks.length > 1);
	assert.ok(chunks.every((chunk) => chunk.length <= 500));
	assert.equal(chunks.join(' '), long);
	const lines = Array.from({ length: 25 }, (_, i) => `line ${i}`).join('\n');
	assert.deepEqual(commentChunks(lines, 10).length, 3);
	assert.equal(commentChunks(lines, 10).join('\n'), lines);
});
