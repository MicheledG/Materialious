// Regenerates vectors/*.json from the scenarios below:
//   node --import ./test/typescript-source.mjs src/lib/feed/engine/vectors/generate.ts
// Review the diff of the JSON by hand: it is the contract the Kotlin port
// must reproduce, so a change in expected output is a spec change.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { DAY_MS } from '../constants';
import {
	deleteGroup,
	emptyProfile,
	mergeProfiles,
	resetLearning,
	setDiscovery,
	setHidden,
	setPriority,
	setTopicPref,
	upsertGroup,
	type Profile
} from '../profile';
import type { Candidate, Source } from '../rank';
import type { HomeHistoryEntry, HomeItem, HomeRecommendation } from '../home';
import { runVector, type VectorCase, type VectorEvent, type VectorFile } from '../runVector';
import { block, itDate, page, searched, watched as watchedHtml } from './htmlFixture';
import { applyTakeoutSeed, buildTakeoutSeed } from '../takeout';
import {
	addTopicWeight,
	recordClick,
	recordImpressions,
	recordLike,
	recordNotInterested,
	recordWatch
} from '../signals';

const NOW = Date.UTC(2026, 11, 10, 12, 0, 0);
const HOUR = 3_600_000;
const out: VectorFile[] = [];

function add(name: string, description: string, c: VectorCase) {
	out.push({ name, description, case: c, expected: runVector(c) });
}

function cand(
	videoId: string,
	channelId: string,
	title: string,
	ageHours: number | null,
	source: Source = 'subscription',
	extra: Partial<Candidate> = {}
): Candidate {
	return {
		videoId,
		title,
		channelId,
		publishedMs: ageHours === null ? null : NOW - ageHours * HOUR,
		lengthSeconds: 600,
		isLive: false,
		isShort: false,
		source,
		viewCount: 50_000,
		...extra
	};
}

function watched(p: Profile, ch: string, title: string, times: number, daysAgo = 3): Profile {
	for (let i = 0; i < times; i++) {
		p = recordWatch(p, 'd1', NOW - (daysAgo + i) * DAY_MS, {
			channelId: ch,
			title,
			watchedSeconds: 540,
			durationSeconds: 600
		});
	}
	return p;
}
function shown(p: Profile, ch: string, impressions: number, clicks: number): Profile {
	p = recordImpressions(p, 'd1', NOW - HOUR, Array(impressions).fill(ch));
	for (let i = 0; i < clicks; i++) p = recordClick(p, 'd1', NOW - HOUR, ch);
	return p;
}

/* ---- DAZN flood: 12 uploads in two days, 200 impressions, 2 clicks ---- */
function daznProfile() {
	let p = emptyProfile();
	for (const [ch, title] of [
		['chCooking', 'pasta carbonara recipe'],
		['chTech', 'rust compiler internals'],
		['chTravel', 'viaggio in giappone'],
		['chMusic', 'jazz piano session'],
		['chSci', 'quantum physics explained'],
		['chGarden', 'orto sul balcone']
	]) {
		p = watched(p, ch, title, 5);
		p = shown(p, ch, 20, 8);
	}
	p = watched(p, 'chDAZN', 'serie a highlights', 3);
	return shown(p, 'chDAZN', 200, 2);
}
function daznCandidates(): Candidate[] {
	const list: Candidate[] = [];
	for (let i = 0; i < 12; i++) {
		list.push(
			cand(
				`dazn${String(i).padStart(2, '0')}`,
				'chDAZN',
				`Serie A highlights giornata ${i + 1}`,
				2 + i * 4
			)
		);
	}
	const others: [string, string][] = [
		['chCooking', 'pasta al forno recipe'],
		['chTech', 'rust async runtime'],
		['chTravel', 'viaggio in islanda'],
		['chMusic', 'jazz trio live session'],
		['chSci', 'black holes physics explained'],
		['chGarden', 'orto in vaso consigli']
	];
	others.forEach(([ch, t], i) => {
		for (let j = 0; j < 3; j++)
			list.push(cand(`${ch.slice(2).toLowerCase()}${j}`, ch, `${t} ${j + 1}`, 6 + i * 3 + j * 20));
	});
	return list;
}
add(
	'dazn-flood-rank',
	'A prolific low-CTR channel is capped at 2 in the first 20 and sinks below every normal channel.',
	{
		kind: 'rank',
		input: {
			profile: daznProfile(),
			candidates: daznCandidates(),
			options: { now: NOW, limit: 30, discovery: 0 }
		}
	}
);
add(
	'dazn-flood-feed',
	'Same flood as a feed: 12 uploads in 7 days with below-mean CTR collapse into one digest shelf.',
	{
		kind: 'feed',
		input: {
			profile: daznProfile(),
			candidates: daznCandidates(),
			ctx: { now: NOW, limit: 30, discovery: 0 }
		}
	}
);

/* ---- priority ---- */
function prioProfile() {
	let p = emptyProfile();
	for (const ch of ['chA', 'chB', 'chC', 'chD']) {
		p = watched(p, ch, `show ${ch}`, 3);
		p = shown(p, ch, 10, 4);
	}
	p = setPriority(p, 'chA', 'more', NOW - DAY_MS);
	p = setPriority(p, 'chB', 'never', NOW - DAY_MS);
	p = setPriority(p, 'chD', 'less', NOW - DAY_MS);
	return p;
}
const prioCands = ['chA', 'chB', 'chC', 'chD'].flatMap((ch, i) => [
	cand(`${ch}-1`, ch, `episode one ${ch}`, 10 + i),
	cand(`${ch}-2`, ch, `episode two ${ch}`, 30 + i)
]);
add('priority-more-less-never', 'More lifts a channel, Less sinks it, Never removes it.', {
	kind: 'rank',
	input: { profile: prioProfile(), candidates: prioCands, options: { now: NOW, discovery: 0 } }
});

/* ---- group ---- */
function groupProfile() {
	let p = emptyProfile();
	for (const ch of ['chA', 'chB', 'chC']) p = watched(p, ch, `show ${ch}`, 2);
	p = upsertGroup(p, 'g-news', { name: 'News', channelIds: ['chA', 'chC'] }, NOW - DAY_MS);
	p = upsertGroup(p, 'g-old', { name: 'Old', channelIds: ['chB'] }, NOW - 2 * DAY_MS);
	p = deleteGroup(p, 'g-old', NOW - DAY_MS);
	return p;
}
const groupCands = ['chA', 'chB', 'chC'].flatMap((ch, i) => [
	cand(`${ch}-1`, ch, `bulletin ${ch}`, 4 + i),
	cand(`${ch}-2`, ch, `report ${ch}`, 20 + i)
]);
add(
	'group-filter',
	'Selecting a group chip keeps only that group channels, in a single group section.',
	{
		kind: 'feed',
		input: { profile: groupProfile(), candidates: groupCands, ctx: { now: NOW, groupId: 'g-news' } }
	}
);

/* ---- discovery 0 / 50 / 100 ---- */
function discoveryProfile(d: number) {
	let p = emptyProfile();
	for (const [ch, t] of [
		['chA', 'rust programming tutorial'],
		['chB', 'cooking pasta recipe'],
		['chC', 'jazz piano lesson']
	]) {
		p = watched(p, ch, t, 4);
		p = shown(p, ch, 12, 6);
	}
	return setDiscovery(p, d, NOW - DAY_MS);
}
function discoveryCands(): Candidate[] {
	const list: Candidate[] = [];
	for (const [ch, t] of [
		['chA', 'rust programming tutorial'],
		['chB', 'cooking pasta recipe'],
		['chC', 'jazz piano lesson']
	]) {
		for (let j = 0; j < 4; j++)
			list.push(cand(`${ch}-s${j}`, ch, `${t} part ${j}`, 8 + j * 9 + (ch === 'chB' ? 2 : 0)));
	}
	for (let j = 0; j < 8; j++) {
		list.push(
			cand(
				`rel${j}`,
				`chX${j}`,
				`programming deep dive number ${j} compilers`,
				20 + j * 5,
				'relatedRecent',
				{ seedVideoId: 'chA-s0' }
			)
		);
	}
	for (let j = 0; j < 6; j++)
		list.push(
			cand(`trend${j}`, `chT${j}`, `trending clip ${j} everyone shares`, 12 + j * 6, 'trending')
		);
	for (let j = 0; j < 3; j++)
		list.push(cand(`pop${j}`, `chP${j}`, `popular documentary ${j} nature`, null, 'popular'));
	return list;
}
for (const d of [0, 50, 100]) {
	add(
		`discovery-${d}`,
		`Discovery ${d}: share of non-subscribed candidates and MMR lambda scale with the slider.`,
		{
			kind: 'feed',
			input: {
				profile: discoveryProfile(d),
				candidates: discoveryCands(),
				ctx: { now: NOW, limit: 40 }
			}
		}
	);
}

/* ---- blocked / followed topic ---- */
function topicCands(): Candidate[] {
	return [
		cand('t1', 'chA', 'Formula 1 qualifying recap', 5),
		cand('t2', 'chB', 'Quantum computing for beginners', 6),
		cand('t3', 'chA', 'Spoiler free movie review', 7),
		cand('t4', 'chC', 'Elezioni sondaggi ultima ora', 8),
		cand('t5', 'chC', 'Pasta recipe in ten minutes', 9),
		cand('t6', 'chB', 'Homelab nas upgrade with synology', 10)
	];
}
function topicProfile() {
	let p = emptyProfile();
	for (const ch of ['chA', 'chB', 'chC']) p = watched(p, ch, 'general show', 2);
	return p;
}
add(
	'blocked-topic',
	'A blocked phrase removes the video; a two-word phrase matches as whole words.',
	{
		kind: 'rank',
		input: {
			profile: setTopicPref(
				setTopicPref(topicProfile(), 'block', 'Elezioni', true, NOW - DAY_MS),
				'block',
				'formula 1',
				true,
				NOW - DAY_MS
			),
			candidates: topicCands(),
			options: { now: NOW, discovery: 0 }
		}
	}
);
add('followed-topic', 'A followed phrase multiplies the score by 1.5 and sets the reason.', {
	kind: 'rank',
	input: {
		profile: setTopicPref(topicProfile(), 'follow', 'homelab', true, NOW - DAY_MS),
		candidates: topicCands(),
		options: { now: NOW, discovery: 0 }
	}
});

/* ---- hard rules ---- */
add(
	'hard-rules',
	'Shorts, watched >= 90 %, hidden items and second lives are dropped; duplicates keep the subscription copy.',
	{
		kind: 'rank',
		input: {
			profile: setPriority(emptyProfile(), 'chZ', 'normal', NOW),
			candidates: [
				cand('h1', 'chA', 'regular video one', 3),
				cand('h2', 'chB', 'a short clip', 3, 'subscription', { isShort: true }),
				cand('h3', 'chC', 'already watched video', 3),
				cand('h4', 'chD', 'live stream one', 1, 'subscription', { isLive: true }),
				cand('h5', 'chE', 'live stream two', 1, 'subscription', { isLive: true }),
				cand('h1', 'chA', 'regular video one', 3, 'trending'),
				cand('h6', 'chF', 'duplicate via related', 4, 'relatedRecent', { seedVideoId: 'h1' }),
				cand('h6', 'chF', 'duplicate via related', 4, 'subscription')
			],
			options: { now: NOW, progress: { h3: 0.95 }, discovery: 50 }
		}
	}
);

/* ---- because + continue ---- */
function becauseProfile() {
	let p = emptyProfile();
	p = watched(p, 'chA', 'rust programming tutorial', 4);
	p = watched(p, 'chB', 'cooking pasta recipe', 4);
	return p;
}
const becauseCands: Candidate[] = [
	cand('b1', 'chA', 'rust programming tutorial two', 6),
	cand('r1', 'chR1', 'rust ownership explained', 20, 'relatedRecent', { seedVideoId: 'wA' }),
	cand('r2', 'chR2', 'rust lifetimes explained', 22, 'relatedRecent', { seedVideoId: 'wA' }),
	cand('r3', 'chR3', 'rust traits explained', 24, 'relatedRecent', { seedVideoId: 'wA' }),
	cand('r4', 'chR4', 'pasta fresca da zero', 30, 'relatedRecent', { seedVideoId: 'wB' }),
	cand('r5', 'chR5', 'pasta ripiena da zero', 32, 'relatedRecent', { seedVideoId: 'wB' }),
	cand('r6', 'chR6', 'pasta al forno da zero', 34, 'relatedRecent', { seedVideoId: 'wB' }),
	cand('r7', 'chR7', 'one lonely related video', 36, 'relatedLiked', { seedVideoId: 'wC' }),
	cand('c1', 'chA', 'partially watched video', 10)
];
add(
	'because-and-continue',
	'Continue shelf takes 5-90 % watches; Because shelves need three items from one seed.',
	{
		kind: 'feed',
		input: {
			profile: becauseProfile(),
			candidates: becauseCands,
			ctx: {
				now: NOW,
				discovery: 30,
				partial: [
					{
						videoId: 'c1',
						title: 'partially watched video',
						channelId: 'chA',
						progress: 0.4,
						watchedSeconds: 240,
						remainingSeconds: 360,
						at: NOW - HOUR
					},
					{
						videoId: 'c2',
						title: 'barely started',
						channelId: 'chB',
						progress: 0.02,
						watchedSeconds: 12,
						remainingSeconds: 588,
						at: NOW - 2 * HOUR
					},
					{
						videoId: 'c3',
						title: 'nearly done',
						channelId: 'chB',
						progress: 0.95,
						watchedSeconds: 570,
						remainingSeconds: 30,
						at: NOW - 3 * HOUR
					},
					{
						videoId: 'c4',
						title: 'older partial',
						channelId: 'chB',
						progress: 0.6,
						watchedSeconds: 360,
						remainingSeconds: 240,
						at: NOW - 5 * HOUR
					}
				],
				recentWatches: [
					{
						videoId: 'wA',
						title: 'Rust programming tutorial',
						channelId: 'chA',
						at: NOW - 2 * HOUR,
						completion: 0.9
					},
					{
						videoId: 'wB',
						title: 'Cooking pasta recipe',
						channelId: 'chB',
						at: NOW - 4 * HOUR,
						completion: 0.8
					},
					{
						videoId: 'wC',
						title: 'Skipped quickly',
						channelId: 'chC',
						at: NOW - HOUR,
						completion: 0.2
					},
					{
						videoId: 'wD',
						title: 'Older seed',
						channelId: 'chD',
						at: NOW - 9 * HOUR,
						completion: 1
					}
				]
			}
		}
	}
);

add(
	'continue-hidden',
	'Continue leaves out a video marked Not interested and a channel hidden from Home.',
	{
		kind: 'feed',
		input: {
			profile: setHidden(
				setHidden(emptyProfile(), 'hiddenVideos', 'p1', true, NOW - HOUR),
				'hiddenChannels',
				'chB',
				true,
				NOW - HOUR
			),
			candidates: [],
			ctx: {
				now: NOW,
				partial: [
					{
						videoId: 'p1',
						title: 'hidden',
						channelId: 'chA',
						progress: 0.4,
						watchedSeconds: 240,
						remainingSeconds: 360,
						at: NOW - HOUR
					},
					{
						videoId: 'p2',
						title: 'kept',
						channelId: 'chA',
						progress: 0.5,
						watchedSeconds: 300,
						remainingSeconds: 300,
						at: NOW - 2 * HOUR
					},
					{
						videoId: 'p3',
						title: 'gone',
						channelId: 'chB',
						progress: 0.6,
						watchedSeconds: 360,
						remainingSeconds: 240,
						at: NOW - 3 * HOUR
					}
				]
			}
		}
	}
);

const HOURS_10 = 36_000;
const longWatch = (
	videoId: string,
	progressSeconds: number,
	ago: number,
	lengthSeconds = HOURS_10
): HomeHistoryEntry => ({
	videoId,
	title: videoId,
	authorId: 'chA',
	lengthSeconds,
	progressSeconds,
	watchedMs: NOW - ago * HOUR
});
add(
	'home-continue-long-videos',
	'Continue takes a video at 5 % or with 10 minutes watched, and drops it past 90 % only with under 10 minutes left.',
	{
		kind: 'home',
		input: {
			profile: emptyProfile(),
			now: NOW,
			feed: [],
			recommendations: [],
			history: [
				longWatch('long-25-minutes', 1500, 1),
				longWatch('long-10-minutes', 600, 2),
				longWatch('long-under-10-minutes', 599, 3),
				longWatch('long-55-minutes-left', 32_700, 4),
				longWatch('long-10-minutes-left', 35_400, 5),
				longWatch('long-under-10-minutes-left', 35_401, 6),
				longWatch('short-started', 40, 7, 600),
				longWatch('short-over', 560, 8, 600)
			],
			shorts: false
		}
	}
);

/* ---- Takeout ---- */
const CH1 = 'UCaaaaaaaaaaaaaaaaaaaaaa';
const CH2 = 'UCbbbbbbbbbbbbbbbbbbbbbb';
const CH3 = 'UCcccccccccccccccccccccc';
const day = (n: number) => new Date(NOW - n * DAY_MS).toISOString();
function entry(
	id: string,
	title: string,
	ch: string,
	name: string,
	daysAgo: number,
	extra: object = {}
) {
	return {
		header: 'YouTube',
		title: `Watched ${title}`,
		titleUrl: `https://www.youtube.com/watch?v=${id}`,
		subtitles: [{ name, url: `https://www.youtube.com/channel/${ch}` }],
		time: day(daysAgo),
		products: ['YouTube'],
		activityControls: ['YouTube watch history'],
		...extra
	};
}
const history = [
	entry('aaaaaaaaaa1', 'Formula 1 qualifying recap', CH1, 'Motori', 2),
	entry('aaaaaaaaaa2', 'Formula 1 race highlights', CH1, 'Motori', 9),
	entry('aaaaaaaaaa3', 'Formula 1 tyre strategy', CH1, 'Motori', 40),
	entry('bbbbbbbbbb1', 'Pasta alla carbonara perfetta', CH2, 'Cucina', 120),
	entry('bbbbbbbbbb2', 'Ragù napoletano della domenica', CH2, 'Cucina', 400),
	{
		...entry('cccccccccc1', 'Sponsored thing', CH3, 'Ads', 1),
		details: [{ name: 'From Google Ads' }]
	},
	{
		header: 'YouTube',
		title: 'Watched a video that has been removed',
		titleUrl: 'https://www.youtube.com/watch?v=dddddddddd1',
		time: day(5),
		products: ['YouTube']
	},
	{ ...entry('eeeeeeeeee1', 'Music track', CH3, 'Artist', 3), header: 'YouTube Music' },
	entry('ffffffffff1', 'A short', CH3, 'Shorts', 3, {
		titleUrl: 'https://www.youtube.com/shorts/ffffffffff1'
	})
];
const subscriptionsEn = `Channel ID,Channel URL,Channel title\r\n${CH1},http://www.youtube.com/channel/${CH1},Motori\r\n${CH2},http://www.youtube.com/channel/${CH2},"Cucina, quella buona"\r\n`;
const likedCurrent = `Video ID,Playlist Video Creation Timestamp\r\naaaaaaaaaa2,${day(8)}\r\nzzzzzzzzzz9,${day(30)}\r\n`;
add(
	'takeout-english',
	'English Takeout layout: history JSON, subscriptions CSV, liked CSV (current layout).',
	{
		kind: 'takeout',
		input: {
			now: NOW,
			files: {
				watchHistory: JSON.stringify(history),
				subscriptions: subscriptionsEn,
				liked: likedCurrent
			}
		}
	}
);
const historyIt = history.map((e) => ({
	...e,
	title: (e.title as string).replace(/^Watched /, 'Hai guardato ')
}));
const subscriptionsIt = `ID canale,URL del canale,Titolo del canale\n${CH1},http://www.youtube.com/channel/${CH1},Motori\n${CH2},http://www.youtube.com/channel/${CH2},Cucina\n`;
const likedOld = `https://www.youtube.com/watch?v=aaaaaaaaaa2\nhttps://www.youtube.com/watch?v=zzzzzzzzzz9\n`;
add(
	'takeout-italian-older-layout',
	'Italian-locale headers and an older headerless liked list of watch URLs.',
	{
		kind: 'takeout',
		input: {
			now: NOW,
			files: {
				watchHistory: JSON.stringify(historyIt),
				subscriptions: subscriptionsIt,
				liked: likedOld
			}
		}
	}
);

/* ---- Italian HTML export, search history ---- */
const ago = (days: number) => NOW - days * DAY_MS;
const htmlHistory = page([
	watchedHtml(
		'hhhhhhhhhh1',
		"L'Isola di Pasqua: tutto quello che c'è da sapere",
		CH1,
		'Viaggi & Misteri',
		itDate(ago(2))
	),
	watchedHtml(
		'hhhhhhhhhh2',
		'Viaggio in Giappone: Tokyo e Kyoto',
		CH1,
		'Viaggi & Misteri',
		itDate(ago(9)),
		'Guardato alle ore 12:22<br>'
	),
	watchedHtml(
		'hhhhhhhhhh3',
		'Viaggio in Giappone: Osaka e Nara',
		CH1,
		'Viaggi & Misteri',
		itDate(ago(30), 'CEST')
	),
	watchedHtml(
		'hhhhhhhhhh4',
		'Viaggio in Islanda in camper',
		CH1,
		'Viaggi & Misteri',
		itDate(ago(60))
	),
	watchedHtml(
		'hhhhhhhhhh5',
		'Pizza napoletana a casa: impasto 24 ore',
		CH2,
		'Cucina',
		itDate(ago(200))
	),
	block({
		cell: `Hai visualizzato <a href="https://www.youtube.com/post/UgkxP2DFPcGgor7YY7u5YpX9ivVWOtJXQHbs">Un post della community</a><br><a href="https://www.youtube.com/channel/${CH3}">Autore</a><br>${itDate(ago(1))}<br>`
	}),
	block({ cell: `Hai visualizzato un post che non è più disponibile<br>${itDate(ago(1))}<br>` }),
	block({
		cell: `Hai guardato <a href="https://www.youtube.com/watch?v=hhhhhhhhhh6">Offerta sponsorizzata</a><br><a href="https://www.youtube.com/channel/${CH3}">Marca</a><br>${itDate(ago(3))}<br>`,
		details: '&emsp;Da Programmi pubblicitari Google'
	}),
	block({
		cell: `Hai guardato <a href="https://www.youtube.com/watch?v=hhhhhhhhhh7">https://www.youtube.com/watch?v=hhhhhhhhhh7</a><br>${itDate(ago(4))}<br>`
	}),
	block({
		header: 'YouTube Music',
		cell: `Hai guardato <a href="https://www.youtube.com/watch?v=hhhhhhhhhh8">Una canzone</a><br><a href="https://www.youtube.com/channel/${CH3}">Artista</a><br>${itDate(ago(5))}<br>`
	}),
	watchedHtml('hhhhhhhhhh9', 'Un breve video', CH3, 'Shorts', itDate(ago(6))).replace(
		'watch?v=hhhhhhhhhh9',
		'shorts/hhhhhhhhhh9'
	)
]);
const htmlSearches = page([
	searched('viaggio giappone itinerario', itDate(ago(3))),
	searched('viaggio giappone costi', itDate(ago(20))),
	searched('viaggio giappone treni', itDate(ago(40))),
	searched('ricetta pizza napoletana', itDate(ago(100)))
]);
const subscriptionsItHtml = `ID canale,URL canale,Titolo canale\n${CH1},http://www.youtube.com/channel/${CH1},Viaggi & Misteri\n${CH2},http://www.youtube.com/channel/${CH2},Cucina\n`;
add(
	'takeout-italian-html',
	'Italian HTML export: entities, post/ad/removed/music/Shorts skipped, CEST date, search history as a weak topic signal.',
	{
		kind: 'takeout',
		input: {
			now: NOW,
			files: {
				watchHistory: htmlHistory,
				searchHistory: htmlSearches,
				subscriptions: subscriptionsItHtml
			}
		}
	}
);

/* ---- cold start from Takeout only ---- */
const seed = runVector({
	kind: 'takeout',
	input: {
		now: NOW,
		files: {
			watchHistory: JSON.stringify(history),
			subscriptions: subscriptionsEn,
			liked: likedCurrent
		}
	}
}) as { profile: Profile };
add(
	'cold-start-takeout',
	'Fresh install: only the Takeout seed, no impressions. Takeout channels lead, trending fills.',
	{
		kind: 'feed',
		input: {
			profile: seed.profile,
			candidates: [
				cand('k1', CH1, 'Formula 1 sprint recap', 6, 'takeoutChannel'),
				cand('k2', CH1, 'Formula 1 paddock news', 30, 'takeoutChannel'),
				cand('k3', CH2, 'Pasta cacio e pepe', 20, 'takeoutChannel'),
				cand('k4', CH2, 'Ragù bianco di cinghiale', 50, 'takeoutChannel'),
				cand('s1', CH1, 'Formula 1 season preview', 12, 'subscription'),
				cand('n1', 'chNew1', 'Formula 1 history of safety', 40, 'relatedRecent', {
					seedVideoId: 'aaaaaaaaaa1'
				}),
				cand('n2', 'chNew2', 'Unrelated gadget unboxing', 8, 'trending'),
				cand('n3', 'chNew3', 'Pasta fresca ripiena', 16, 'popular')
			],
			ctx: { now: NOW, limit: 20 }
		}
	}
);

/* ---- chip eligibility ---- */
const longTitle =
	'Che cosa sta succedendo fuori dentro Vasseur Ferrari Hamilton Leclerc Monza Silverstone podio strategia gomme';
add(
	'chips-one-long-title',
	'One recently watched video with a long title floods the topic weights but backs no chip: no topic reaches 3 videos from 2 channels, so there are no chips.',
	{
		kind: 'chips',
		input: {
			profile: watched(emptyProfile(), 'chF1', longTitle, 1, 1),
			now: NOW,
			max: 8
		}
	}
);
const recurring = () => {
	let p = watched(emptyProfile(), 'chF1', longTitle, 1, 1);
	p = watched(p, 'chCalcio', 'Juventus Napoli: sintesi del match', 1, 2);
	p = watched(p, 'chCalcio', 'Juventus Roma: gol e highlights', 1, 3);
	p = watched(p, 'chSport', 'Juventus Inter, analisi della partita', 1, 4);
	p = watched(p, 'chSport', 'Il mercato della Juventus oggi', 1, 5);
	// 'Napoli' is in 3 videos but from one channel only.
	p = watched(p, 'chCalcio', 'Napoli tattica', 1, 6);
	p = watched(p, 'chCalcio', 'Napoli allenamento', 1, 7);
	return p;
};
add(
	'chips-recurring-topic',
	'A topic seen in 3+ videos from 2+ channels is a chip; a topic from one channel only, or from one video, is not. Two eligible topics are needed: here only one qualifies, so no chips.',
	{ kind: 'chips', input: { profile: recurring(), now: NOW, max: 8 } }
);
const twoRecurring = () => {
	let p = recurring();
	p = watched(p, 'chTech', 'Mechanical keyboards review', 1, 2);
	p = watched(p, 'chGadget', 'Best mechanical keyboards', 1, 3);
	p = watched(p, 'chTech', 'Mechanical switches tested', 1, 4);
	return p;
};
add(
	'chips-two-topics',
	'Two topics qualify (Juventus, mechanical): both are offered, ordered by weight; the long-titled video and the single-channel topic stay out.',
	{ kind: 'chips', input: { profile: twoRecurring(), now: NOW, max: 8 } }
);
add(
	'chips-legacy-profile',
	'A profile stored before support was tracked (entries of weight and time only): ceil(weight) videos, channels waived, so strong topics keep their chips and a weight of at most 1 does not.',
	{
		kind: 'chips',
		input: {
			profile: {
				v: 1,
				channels: {},
				topics: {
					formula: { d1: [6.3, 29931120] },
					pasta: { d1: [4.5, 29929680] },
					vasseur: { d1: [0.9, 29939760] },
					sta: { d1: [1, 29939760] },
					recap: { d1: [2.1, 29939760] }
				},
				prefs: emptyProfile().prefs
			},
			now: NOW,
			max: 8
		}
	}
);
add(
	'chips-merged-devices',
	'Support merges per device like the weight: two devices each saw a topic in 2 videos from a different channel, so together it has 4 videos from 2 channels.',
	{
		kind: 'merge',
		input: {
			a: watched(emptyProfile(), 'chA', 'Gravel bikes review', 2),
			b: (() => {
				let p = emptyProfile();
				for (let i = 0; i < 2; i++)
					p = recordWatch(p, 'd2', NOW - (4 + i) * DAY_MS, {
						channelId: 'chB',
						title: 'Gravel bikes test',
						watchedSeconds: 540,
						durationSeconds: 600
					});
				return p;
			})()
		}
	}
);

/* ---- topic chips ---- */
const chipsProfile = () => {
	let p = emptyProfile();
	// Frequent bigrams are known to a profile through its topics: seed two.
	addTopicWeight(p, 'd1', 'formula qualifying', 0.5, NOW);
	addTopicWeight(p, 'd1', 'pasta carbonara', 0.5, NOW);
	p = watched(p, 'chMoto', 'Formula qualifying recap', 4);
	p = watched(p, 'chMoto', 'Formula qualifying highlights', 3, 10);
	p = watched(p, 'chPaddock', 'Formula qualifying analysis', 2, 8);
	p = watched(p, 'chCook', 'Pasta carbonara perfetta', 3, 5);
	p = watched(p, 'chCook', 'Pasta carbonara light', 2, 12);
	p = watched(p, 'chKitchen', 'Pasta carbonara classica', 1, 9);
	p = watched(p, 'chTech', 'Mechanical keyboards explained', 1, 20);
	return p;
};
const overlapping = () => {
	let p = emptyProfile();
	for (const phrase of ['fisica quantistica', 'quantistica spiegata', 'lievito madre'])
		addTopicWeight(p, 'd1', phrase, 0.5, NOW);
	const title = 'La fisica quantistica spiegata';
	p = watched(p, 'chScienza', title, 1, 1);
	p = watched(p, 'chUni', title, 1, 2);
	p = watched(p, 'chScienza', title, 1, 3);
	p = watched(p, 'chUni', 'Fisica quantistica oggi', 1, 4);
	p = watched(p, 'chPane', 'Lievito madre', 1, 1);
	p = watched(p, 'chForno', 'Lievito madre', 1, 2);
	p = watched(p, 'chPane', 'Lievito madre', 1, 3);
	return p;
};
add(
	'chips-overlapping-phrases',
	'Two phrases of the same title that share a word give one chip: the stronger one. Its other words come back as single words only when no chosen phrase holds them.',
	{ kind: 'chips', input: { profile: overlapping(), now: NOW, max: 8 } }
);
add(
	'topic-chips',
	'The strongest topics: bigrams first, unigrams that are a word of a chosen bigram skipped, at most max; labels title-cased.',
	{ kind: 'chips', input: { profile: chipsProfile(), now: NOW, max: 8 } }
);
add(
	'topic-chip-filter',
	'A topic chip keeps only candidates carrying the topic token (title or keywords) and ranks them as a group: one group section topic:<token>.',
	{
		kind: 'feed',
		input: {
			profile: chipsProfile(),
			candidates: [
				cand('t1', 'chMoto', 'Formula qualifying: pole lap', 6),
				cand('t2', 'chNew', 'Formula qualifying explained for beginners', 30, 'trending'),
				cand('t3', 'chMoto', 'Formula race start analysis', 10),
				cand('t4', 'chCook', 'Pasta carbonara in 10 minutes', 8),
				cand('t5', 'chTech', 'Keyboard review', 12, 'subscription', {
					keywords: ['formula qualifying']
				}),
				cand('t6', 'chNew2', 'Unrelated gadget unboxing', 5, 'trending')
			],
			ctx: { now: NOW, limit: 20, topic: 'formula qualifying' }
		}
	}
);

/* ---- digest shelf cap: two shelves per page, busiest first ---- */
const manyDigests = () => {
	const list: Candidate[] = [];
	const volumes: [string, number][] = [
		['chDelta', 6],
		['chAlpha', 10],
		['chCharlie', 8],
		['chBravo', 8]
	];
	for (const [channel, count] of volumes)
		for (let i = 0; i < count; i++)
			list.push(cand(`${channel}-${i}`, channel, `${channel} upload ${i + 1}`, 3 + i * 14));
	list.push(cand('calm0', 'chCalm', 'Slow cooking basics', 30));
	return list;
};
add(
	'digest-shelf-cap',
	'Four channels qualify for a digest: only the two busiest (volume, then channel id) get a shelf; the others stay in the ranking.',
	{
		kind: 'feed',
		input: { profile: emptyProfile(), candidates: manyDigests(), ctx: { now: NOW, limit: 20 } }
	}
);

/* ---- cold-start volume digest and the cap that never bends ---- */
const floodCands = () => {
	const list: Candidate[] = [];
	for (let i = 0; i < 8; i++)
		list.push(cand(`flood${i}`, 'chFlood', `Daily upload number ${i + 1}`, 4 + i * 12));
	list.push(cand('calm0', 'chCalm', 'Slow cooking basics', 30));
	list.push(cand('calm1', 'chOther', 'Mountain bike trail guide', 40));
	list.push(cand('calm2', 'chThird', 'Home espresso setup', 50));
	return list;
};
add(
	'cold-start-volume-digest',
	'Empty profile, no impressions: a channel with 6+ uploads in 7 days is digested by volume alone, the others lead.',
	{
		kind: 'feed',
		input: {
			profile: emptyProfile(),
			candidates: floodCands(),
			ctx: { now: NOW, limit: 20 }
		}
	}
);
add(
	'cap-prefers-shorter-list',
	'Only one channel has candidates left: the list stops at the cap of 2 instead of breaking it inside the first 20.',
	{
		kind: 'rank',
		input: {
			profile: emptyProfile(),
			candidates: floodCands().filter((c) => c.channelId === 'chFlood'),
			options: { now: NOW, limit: 20, discovery: 0 }
		}
	}
);
add(
	'cap-overflow-to-digest',
	'The list is cut short by the cap; two or more leftovers of the capped channel go to its digest shelf, a single one waits.',
	{
		kind: 'feed',
		input: {
			profile: emptyProfile(),
			candidates: [
				cand('o1', 'chCap', 'Weekly show part 1', 10),
				cand('o2', 'chCap', 'Weekly show part 2', 20),
				cand('o3', 'chCap', 'Weekly show part 3', 30),
				cand('o4', 'chCap', 'Weekly show part 4', 40),
				cand('o5', 'chSolo', 'Single upload overflow a', 15),
				cand('o6', 'chSolo', 'Single upload overflow b', 25),
				cand('o7', 'chSolo', 'Single upload overflow c', 35),
				cand('x1', 'chPlain', 'Plain video', 12)
			],
			ctx: { now: NOW, limit: 20 }
		}
	}
);

/* ---- cold start from the app's own history ---- */
const appHist = (id: string, title: string, ch: string, daysAgo: number) => ({
	videoId: id,
	title,
	channelId: ch,
	channelName: ch,
	at: NOW - daysAgo * DAY_MS
});
const shortHistory = [
	appHist('aaaaaaaaaa1', 'Formula 1 qualifying recap', CH1, 2),
	appHist('aaaaaaaaaa2', 'Formula 1 race highlights', CH1, 9),
	appHist('bbbbbbbbbb1', 'Pasta alla carbonara perfetta', CH2, 30),
	appHist('cccccccccc1', 'Entry without a channel', '', 1)
];
add(
	'cold-start-subscriptions-only',
	'Fresh install, no Takeout and no history: subscriptions, then trending; nothing is learned yet.',
	{
		kind: 'feed',
		input: {
			profile: emptyProfile(),
			candidates: [
				cand('s1', CH1, 'Formula 1 season preview', 12, 'subscription'),
				cand('s2', CH2, 'Pasta cacio e pepe', 20, 'subscription'),
				cand('s3', CH3, 'Gadget unboxing', 5, 'subscription'),
				cand('n1', 'chNew1', 'Unrelated gadget review', 8, 'trending'),
				cand('n2', 'chNew2', 'Pasta fresca ripiena', 16, 'trending')
			],
			ctx: { now: NOW, limit: 20 }
		}
	}
);
const historySeeded = runVector({
	kind: 'historySeed',
	input: { runs: [{ now: NOW, history: shortHistory }] }
}) as { profile: Profile };
add(
	'cold-start-app-history',
	'Fresh install with a short app history: the seed leads the profile, the feed leans toward the watched channels.',
	{
		kind: 'feed',
		input: {
			profile: historySeeded.profile,
			candidates: [
				cand('s1', CH1, 'Formula 1 season preview', 12, 'subscription'),
				cand('s2', CH2, 'Pasta cacio e pepe', 20, 'subscription'),
				cand('s3', CH3, 'Gadget unboxing', 5, 'subscription'),
				cand('n1', 'chNew1', 'Formula 1 history of safety', 40, 'trending'),
				cand('n2', 'chNew2', 'Unrelated gadget review', 8, 'trending')
			],
			ctx: { now: NOW, limit: 20 }
		}
	}
);
add(
	'history-seed-runs-once',
	'The seed applies on the first run with history; an empty history does not mark it; a later run with other history changes nothing; a reset profile is never seeded.',
	{
		kind: 'historySeed',
		input: {
			runs: [
				{ now: NOW, history: [] },
				{ now: NOW + HOUR, history: shortHistory },
				{ now: NOW + 2 * HOUR, history: [appHist('dddddddddd1', 'Another video', CH3, 1)] }
			]
		}
	}
);
add(
	'history-seed-skips-reset-profile',
	'A profile with a reset epoch (or any learned channel) is not seeded from history.',
	{
		kind: 'historySeed',
		input: {
			profile: resetLearning(emptyProfile(), NOW - DAY_MS),
			runs: [{ now: NOW, history: shortHistory }]
		}
	}
);

/* ---- multi-device merge ---- */
const devA = (() => {
	let p = emptyProfile();
	p = recordWatch(p, 'dA', NOW - 3 * DAY_MS, {
		channelId: 'chA',
		title: 'rust programming tutorial',
		watchedSeconds: 500,
		durationSeconds: 600
	});
	p = recordImpressions(p, 'dA', NOW - DAY_MS, ['chA', 'chA', 'chB']);
	p = recordClick(p, 'dA', NOW - DAY_MS, 'chA');
	p = setPriority(p, 'chA', 'more', NOW - 5 * DAY_MS);
	p = setDiscovery(p, 70, NOW - 4 * DAY_MS);
	p = upsertGroup(p, 'g1', { name: 'Tech', channelIds: ['chA'] }, NOW - 6 * DAY_MS);
	p = setTopicPref(p, 'block', 'gossip', true, NOW - 2 * DAY_MS);
	return p;
})();
const devB = (() => {
	let p = emptyProfile();
	p = recordWatch(p, 'dB', NOW - 2 * DAY_MS, {
		channelId: 'chA',
		title: 'rust async tutorial',
		watchedSeconds: 300,
		durationSeconds: 600
	});
	p = recordLike(p, 'dB', NOW - DAY_MS, { channelId: 'chB', title: 'cooking pasta recipe' });
	p = recordImpressions(p, 'dB', NOW - DAY_MS, ['chA', 'chB', 'chB']);
	p = recordClick(p, 'dB', NOW - DAY_MS, 'chB');
	p = recordClick(p, 'dB', NOW - DAY_MS, 'chB');
	p = setPriority(p, 'chA', 'less', NOW - 2 * DAY_MS);
	p = setDiscovery(p, 20, NOW - 6 * DAY_MS);
	p = upsertGroup(p, 'g1', { name: 'Technology', channelIds: ['chA', 'chB'] }, NOW - DAY_MS);
	p = setTopicPref(p, 'block', 'gossip', false, NOW - DAY_MS);
	return p;
})();
add(
	'multi-device-merge',
	'Counters merge per device without loss; prefs are last-writer-wins by timestamp.',
	{
		kind: 'merge',
		input: { a: devA, b: devB }
	}
);

/* ---- reset epoch ---- */
const preReset = (() => {
	let p = emptyProfile();
	p = recordWatch(p, 'd1', NOW - 3 * DAY_MS, {
		channelId: 'chA',
		title: 'Rust programming tutorial',
		watchedSeconds: 600,
		durationSeconds: 600
	});
	p = recordClick(p, 'd1', NOW - 3 * DAY_MS, 'chA');
	p = setPriority(p, 'chA', 'more', NOW - 3 * DAY_MS);
	return p;
})();
const otherDevice = (() => {
	let p = emptyProfile();
	p = recordWatch(p, 'd2', NOW - 2 * DAY_MS, {
		channelId: 'chB',
		title: 'Gardening tips for spring',
		watchedSeconds: 300,
		durationSeconds: 600
	});
	return p;
})();
const afterReset = (() => {
	let p = resetLearning(mergeProfiles(preReset, otherDevice), NOW - DAY_MS);
	p = recordWatch(p, 'd1', NOW - HOUR, {
		channelId: 'chC',
		title: 'Baking sourdough bread',
		watchedSeconds: 500,
		durationSeconds: 500
	});
	return p;
})();
add(
	'reset-epoch-wins',
	'The profile with the higher epoch wins: counters and topics of the lower epoch are dropped, prefs still merge by timestamp.',
	{ kind: 'merge', input: { a: preReset, b: afterReset } }
);
add(
	'reset-epoch-drops-stale-device',
	'A device that had not seen the reset adopts the epoch and loses its older signals, whichever side it is merged from.',
	{ kind: 'merge', input: { a: afterReset, b: otherDevice } }
);
add('reset-epoch-equal-merges', 'Equal epochs merge as before.', {
	kind: 'merge',
	input: {
		a: afterReset,
		b: recordClick(resetLearning(emptyProfile(), NOW - DAY_MS), 'd2', NOW - HOUR, 'chC')
	}
});

/* ---- signals ---- */
const ev: VectorEvent[] = [
	{
		type: 'watch',
		dev: 'd1',
		now: NOW - 10 * DAY_MS,
		channelId: 'chA',
		title: 'Rust programming tutorial',
		watchedSeconds: 600,
		durationSeconds: 600
	},
	{
		type: 'watch',
		dev: 'd1',
		now: NOW - 5 * DAY_MS,
		channelId: 'chA',
		title: 'Rust programming tutorial',
		watchedSeconds: 9,
		durationSeconds: 600
	},
	{
		type: 'watch',
		dev: 'd1',
		now: NOW - 5 * DAY_MS,
		channelId: 'chA',
		title: 'Rust programming tutorial',
		watchedSeconds: 900,
		durationSeconds: 600
	},
	{
		type: 'watch',
		dev: 'd1',
		now: NOW - 4 * DAY_MS,
		channelId: 'chB',
		title: 'Pasta carbonara',
		watchedSeconds: 150,
		durationSeconds: 600
	},
	{ type: 'like', dev: 'd1', now: NOW - 3 * DAY_MS, channelId: 'chB', title: 'Pasta carbonara' },
	{ type: 'impressions', dev: 'd1', now: NOW - 2 * DAY_MS, channelIds: ['chA', 'chB', 'chB'] },
	{ type: 'click', dev: 'd2', now: NOW - DAY_MS, channelId: 'chB' }
];
add(
	'signals-accumulation',
	'Watch under 10 s is ignored, completion is capped at 1, decay is applied between events.',
	{
		kind: 'signals',
		input: { events: ev }
	}
);

/* ---- tokenizer ---- */
add(
	'tokenizer',
	'Folding, stopwords (en + it), short tokens, numbers, emoji; bigrams only when frequent in the corpus.',
	{
		kind: 'tokenize',
		input: {
			texts: [
				'Perché il Formula 1 è così? 🔥🔥 TOP 10 moments of 2024!',
				'The BEST Pasta Carbonara — ricetta ufficiale (4K)',
				'Formula qualifying: Verstappen vs Norris'
			],
			corpus: [
				'formula qualifying race',
				'formula qualifying',
				'formula qualifying tyres',
				'pasta carbonara',
				'pasta carbonara 2',
				'pasta carbonara light'
			]
		}
	}
);

/* ---- subscribed channel order ---- */
function oc(id: string, name: string, ageHours: number | null, unseen = false) {
	return { id, name, latestMs: ageHours === null ? null : NOW - ageHours * HOUR, unseen };
}
function order(
	name: string,
	description: string,
	profile: Profile,
	channels: ReturnType<typeof oc>[],
	mode: 'relevant' | 'new' | 'name'
) {
	add(name, description, { kind: 'channelOrder', input: { profile, channels, now: NOW, mode } });
}

const coldChannels = [
	oc('c1', 'Alpha', 200),
	oc('c2', 'Bravo', 5, true),
	oc('c3', 'Charlie', null),
	oc('c4', 'Delta', 30, true),
	oc('c5', 'Echo', 2),
	oc('c6', 'Foxtrot', 100, true),
	oc('c7', 'Golf', null)
];
order(
	'subs-order-cold-start',
	'No engagement data: Most relevant degrades to New activity (unseen first, newest first), never alphabetic.',
	emptyProfile(),
	coldChannels,
	'relevant'
);
order(
	'subs-order-new-activity',
	'New activity: unseen channels by newest upload, then the rest by newest upload, unknown last.',
	emptyProfile(),
	coldChannels,
	'new'
);
order(
	'subs-order-name',
	'A-Z compares folded names by UTF-16 code unit (accents and case ignored), then the raw name, then the id.',
	emptyProfile(),
	[
		oc('n1', 'zeta', null),
		oc('n2', 'Éden', null),
		oc('n3', 'eden', null),
		oc('n4', 'Álamo', null),
		oc('n5', 'alamo', null),
		oc('n6', 'Zeta', null),
		oc('n7', 'Zeta', null),
		oc('n8', 'Ünder', null),
		oc('n9', '10 Things', null),
		oc('n0', '_hidden', null),
		oc('na', 'Ωmega', null)
	],
	'name'
);
order(
	'subs-order-ties',
	'Equal scores fall back to newest upload, then folded name, then id; unknown upload last.',
	emptyProfile(),
	[
		oc('t1', 'Same', 48),
		oc('t2', 'Same', 48),
		oc('t3', 'Aardvark', 48),
		oc('t4', 'Newer', 24),
		oc('t5', 'Nodate', null),
		oc('t0', 'Aaa', null)
	],
	'relevant'
);

let eng = emptyProfile();
eng = watched(eng, 'e1', 'one', 6, 2);
eng = watched(eng, 'e2', 'two', 3, 2);
eng = watched(eng, 'e3', 'three', 1, 2);
eng = setPriority(eng, 'p-more', 'more', NOW - DAY_MS);
eng = setPriority(eng, 'p-less', 'less', NOW - DAY_MS);
eng = setPriority(eng, 'p-never', 'never', NOW - DAY_MS);
eng = watched(eng, 'p-less', 'less', 10, 1);
eng = watched(eng, 'p-never', 'never', 10, 1);
order(
	'subs-order-priority-tiers',
	'more first, normal, less, never last; inside a tier the engagement score decides, so a heavily watched less channel stays under an unwatched normal one.',
	eng,
	[
		oc('e3', 'Three', 10),
		oc('p-never', 'Never', 1, true),
		oc('e1', 'One', 300),
		oc('p-less', 'Less', 1, true),
		oc('quiet', 'Quiet', 20),
		oc('p-more', 'More', 400),
		oc('e2', 'Two', 80)
	],
	'relevant'
);

let dec = emptyProfile();
dec = watched(dec, 'd-now', 'x', 2, 0);
dec = watched(dec, 'd-90', 'x', 2, 90);
dec = watched(dec, 'd-180', 'x', 2, 180);
dec = watched(dec, 'd-400', 'x', 2, 400);
order(
	'subs-order-decay-boundary',
	'Affinity halves every 90 days: now, 90, 180 and 400 days old watches order strictly; the 400 day channel still beats one never watched.',
	dec,
	[
		oc('d-never', 'Never', 1),
		oc('d-400', 'D400', 1),
		oc('d-180', 'D180', 1),
		oc('d-90', 'D90', 1),
		oc('d-now', 'DNow', 1)
	],
	'relevant'
);

let boost = emptyProfile();
boost = watched(boost, 'fav', 'x', 8, 2);
boost = watched(boost, 'mid', 'x', 1, 2);
boost = watched(boost, 'low', 'x', 1, 60);
order(
	'subs-order-unseen-boost',
	'A fresh unseen upload lifts a channel past slightly more engaged ones but not past a favourite; an old unseen upload barely counts (freshness floor).',
	boost,
	[
		oc('fav', 'Favourite', 300),
		oc('mid', 'Middle', 300),
		oc('low', 'Low', 2, true),
		oc('zero-fresh', 'Zero fresh', 1, true),
		oc('zero-old', 'Zero old', 2000, true),
		oc('zero-seen', 'Zero seen', 1)
	],
	'relevant'
);

let ctr = emptyProfile();
ctr = watched(ctr, 'hot', 'x', 3, 2);
ctr = watched(ctr, 'flood', 'x', 3, 2);
ctr = shown(ctr, 'flood', 200, 2);
ctr = shown(ctr, 'hot', 10, 5);
order(
	'subs-order-ctr-demotion',
	'Same watches, but a channel shown 200 times and clicked twice drops under one that is clicked when shown.',
	ctr,
	[oc('flood', 'Flood', 1, true), oc('hot', 'Hot', 100)],
	'relevant'
);

let many = emptyProfile();
const manyChannels: ReturnType<typeof oc>[] = [];
let subSeed = 12345;
const rnd = () => (subSeed = (subSeed * 1103515245 + 12345) % 2147483648) / 2147483648;
for (let i = 0; i < 60; i++) {
	const id = `m${String(i).padStart(2, '0')}`;
	const r = rnd();
	if (r < 0.5) many = watched(many, id, 'x', 1 + Math.floor(rnd() * 5), Math.floor(rnd() * 200));
	if (r > 0.3 && r < 0.6) many = shown(many, id, 5 + Math.floor(rnd() * 80), Math.floor(rnd() * 4));
	if (r > 0.9) many = setPriority(many, id, 'more', NOW - DAY_MS);
	if (r < 0.06) many = setPriority(many, id, 'less', NOW - DAY_MS);
	const age = rnd() < 0.15 ? null : Math.floor(rnd() * 400);
	manyChannels.push(oc(id, `Channel ${i % 17}`, age, age !== null && age < 48 && rnd() < 0.6));
}
order(
	'subs-order-many',
	'Sixty channels with mixed engagement, priorities, unseen uploads, unknown uploads and repeated names.',
	many,
	manyChannels,
	'relevant'
);

/* ---- Home: how the sources become the page (home.ts) ---- */
const sec = (hoursAgo: number) => Math.floor((NOW - hoursAgo * HOUR) / 1000);
function item(
	videoId: string,
	authorId: string,
	title: string,
	hoursAgo: number | null,
	extra: Partial<HomeItem> = {}
): HomeItem {
	return {
		videoId,
		title,
		authorId,
		type: 'video',
		lengthSeconds: 600,
		published: hoursAgo === null ? 0 : sec(hoursAgo),
		liveNow: false,
		isUpcoming: false,
		short: false,
		viewCount: 50_000,
		...extra
	};
}
function homeProfile(discovery: number) {
	let p = emptyProfile();
	for (const [ch, title] of [
		['chA', 'rust programming tutorial'],
		['chB', 'cooking pasta recipe'],
		['chC', 'jazz piano lesson'],
		['chD', 'travel vlog japan']
	]) {
		p = watched(p, ch, title, 4);
		p = shown(p, ch, 12, 6);
	}
	p = watched(p, 'chDAZN', 'serie a highlights', 3);
	p = shown(p, 'chDAZN', 200, 2);
	return setDiscovery(p, discovery, NOW - DAY_MS);
}
const homeHistory: HomeHistoryEntry[] = [
	{
		videoId: 'w1',
		title: 'Rust programming tutorial',
		authorId: 'chA',
		lengthSeconds: 600,
		progressSeconds: 570,
		watchedMs: NOW - 2 * HOUR
	},
	{
		videoId: 'w2',
		title: 'Cooking pasta recipe',
		authorId: 'chB',
		lengthSeconds: 600,
		progressSeconds: 500,
		watchedMs: NOW - 4 * HOUR
	},
	{
		videoId: 'w3',
		title: 'Half way video',
		authorId: 'chA',
		lengthSeconds: 1000,
		progressSeconds: 400,
		watchedMs: NOW - HOUR
	},
	{
		videoId: 'w4',
		title: 'Skipped quickly',
		authorId: 'chC',
		lengthSeconds: 600,
		progressSeconds: 60,
		watchedMs: NOW - 3 * HOUR
	},
	{
		videoId: 'w5',
		title: 'No channel known',
		lengthSeconds: 100,
		progressSeconds: 100,
		watchedMs: NOW - 5 * HOUR
	},
	{
		videoId: 'w6',
		title: 'Length unknown',
		authorId: 'chB',
		lengthSeconds: 0,
		progressSeconds: 0,
		watchedMs: NOW - 6 * HOUR
	},
	{
		videoId: 'w7',
		title: 'Jazz piano lesson',
		authorId: 'chC',
		lengthSeconds: 900,
		progressSeconds: 880,
		watchedMs: NOW - 7 * HOUR
	},
	{
		videoId: 'w8',
		title: 'Travel vlog japan',
		authorId: 'chD',
		lengthSeconds: 900,
		progressSeconds: 460,
		watchedMs: NOW - 8 * HOUR
	}
];
const homeFeed: HomeItem[] = [
	...Array.from({ length: 12 }, (_, i) =>
		item(
			`dz${String(i).padStart(2, '0')}`,
			'chDAZN',
			`Serie A highlights giornata ${i + 1}`,
			2 + i * 4
		)
	),
	item('fa1', 'chA', 'Rust async runtime deep dive', 5),
	item('fa2', 'chA', 'Rust macros explained', 40),
	item('fb1', 'chB', 'Fresh pasta from scratch', 9),
	item('fc1', 'chC', 'Jazz piano chords lesson', 30),
	item('fd1', 'chD', 'Travel vlog kyoto', 60),
	item('fs1', 'chB', 'Quick pasta #shorts', 3, {
		type: 'shortVideo',
		lengthSeconds: 30,
		short: true
	}),
	item('fl1', 'chC', 'Live jazz session', 1, { liveNow: true, lengthSeconds: 0 }),
	item('w1', 'chA', 'Rust programming tutorial', 20)
];
const homeRecs: HomeRecommendation[] = [
	...[1, 2, 3, 4].map((n) => ({
		item: item(`r1-${n}`, `chR${n}`, `Rust language guide part ${n}`, null),
		source: 'relatedRecent' as const,
		seedVideoId: 'w1'
	})),
	...[1, 2, 3].map((n) => ({
		item: item(`r2-${n}`, `chS${n}`, `Cooking pasta tips ${n}`, null),
		source: 'relatedRecent' as const,
		seedVideoId: 'w2'
	})),
	{
		item: item('r2-short', 'chS9', 'Pasta in a minute', null, { lengthSeconds: 45 }),
		source: 'relatedRecent',
		seedVideoId: 'w2'
	},
	{
		item: item('r1-dup', 'chA', 'Rust async runtime deep dive', null),
		source: 'relatedRecent',
		seedVideoId: 'w1'
	},
	{
		item: item('fa1', 'chA', 'Rust async runtime deep dive', null),
		source: 'relatedRecent',
		seedVideoId: 'w1'
	},
	{
		item: item('tk1', 'chT1', 'Motorbike restoration part 1', 30, { short: false }),
		source: 'takeoutChannel'
	},
	{
		item: item('tk2', 'chT1', 'Motorbike restoration part 2', 50, { short: false }),
		source: 'takeoutChannel'
	},
	{
		item: item('tk3', 'chT2', 'Gardening in small spaces', 70, { short: true }),
		source: 'takeoutChannel'
	},
	...[1, 2, 3, 4, 5].map((n) => ({
		item: item(`tr${n}`, `chX${n}`, `Something new ${n}`, null),
		source: 'trending' as const
	})),
	{
		item: item('nolive', 'chX9', 'Live stream somewhere', null, {
			liveNow: true,
			lengthSeconds: 0
		}),
		source: 'relatedRecent',
		seedVideoId: 'w4'
	},
	{
		item: { videoId: 'nochannel', title: 'No channel', published: 0 },
		source: 'relatedRecent',
		seedVideoId: 'w4'
	}
];
add(
	'home-assembly',
	'The Home page from subscriptions, related, Takeout channel and trending lists plus the history: Continue, For you, Because, digest, Explore, the phone layout and the TV rows.',
	{
		kind: 'home',
		input: {
			profile: homeProfile(60),
			now: NOW,
			feed: homeFeed,
			recommendations: homeRecs,
			history: homeHistory,
			shorts: true
		}
	}
);
add(
	'home-assembly-no-shorts',
	'The same page without a Shorts shelf: the layout and the rows leave it out.',
	{
		kind: 'home',
		input: {
			profile: homeProfile(60),
			now: NOW,
			feed: homeFeed,
			recommendations: homeRecs,
			history: homeHistory,
			shorts: false
		}
	}
);
add(
	'home-subscriptions-only',
	'Only the subscription feed and no history: a page of For you and the digest.',
	{
		kind: 'home',
		input: {
			profile: homeProfile(30),
			now: NOW,
			feed: homeFeed,
			recommendations: [],
			history: [],
			shorts: true
		}
	}
);
add('home-group', 'A group chip lists its channels in one group section, Continue ahead of it.', {
	kind: 'home',
	input: {
		profile: upsertGroup(
			homeProfile(30),
			'g-learn',
			{ name: 'Learn', channelIds: ['chA', 'chR1', 'chR2'] },
			NOW - DAY_MS
		),
		now: NOW,
		feed: homeFeed,
		recommendations: homeRecs,
		history: homeHistory,
		groupId: 'g-learn',
		shorts: true
	}
});
add(
	'home-topic-chip',
	'A topic chip keeps what carries the topic, the search answer for it joining as trending; Continue stays ahead.',
	{
		kind: 'home',
		input: {
			profile: homeProfile(30),
			now: NOW,
			feed: homeFeed,
			recommendations: homeRecs,
			extra: [
				{ item: item('s1', 'chZ1', 'Rust for beginners', null), source: 'trending' },
				{ item: item('s2', 'chZ2', 'Rust ownership explained', null), source: 'trending' },
				{ item: item('s3', 'chZ3', 'Gardening basics', null), source: 'trending' }
			],
			history: homeHistory,
			topic: 'rust',
			shorts: true
		}
	}
);
const takeoutIds = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8'].map((n) =>
	`UC${n}`.padEnd(24, 'a')
);
const channelLists: Record<string, HomeItem[]> = {};
for (const ch of takeoutIds)
	channelLists[ch] = Array.from({ length: 7 }, (_, n) =>
		item(`${ch.slice(2, 4)}-${n}`, ch, `Upload ${n} of ${ch.slice(2, 4)}`, 10 + n * 24)
	);
// The first channel is watched the most, the last the least; the first is subscribed to.
const takeoutHistory = takeoutIds.flatMap((ch, i) =>
	Array.from({ length: 8 - i }, (_, n) =>
		entry(
			`${ch.slice(2, 4)}${String(n).padStart(9, '0')}`,
			`${ch.slice(2, 4)} upload ${n}`,
			ch,
			ch.slice(2, 4),
			n + 2
		)
	)
);
const takeoutProfile = applyTakeoutSeed(
	homeProfile(30),
	buildTakeoutSeed({ watchHistory: JSON.stringify(takeoutHistory) }, NOW)
);
add(
	'home-sources',
	'Which watched videos are asked for related lists, how those lists interleave, which Takeout channels are asked for their uploads, how the lists merge, and the Shorts shelf.',
	{
		kind: 'homeSources',
		input: {
			profile: takeoutProfile,
			now: NOW,
			history: [
				...homeHistory,
				...Array.from({ length: 12 }, (_, n) => ({
					videoId: `old${n}`,
					title: `Older watch ${n}`,
					authorId: 'chA',
					lengthSeconds: 600,
					progressSeconds: 590 - n,
					watchedMs: NOW - (10 + n) * HOUR
				}))
			],
			related: {
				w1: [1, 2, 3].map((n) => item(`a${n}`, `chR${n}`, `Related to w1 ${n}`, null)),
				w2: [1, 2]
					.map((n) => item(`b${n}`, `chS${n}`, `Related to w2 ${n}`, null))
					.concat([item('a1', 'chR1', 'Duplicate of a1', null)]),
				w7: [{ videoId: 'x', title: 'No channel' }, item('c1', 'chQ1', 'Related to w7', null)],
				old0: [item('d1', 'chP1', 'Related to old0', null)]
			},
			subscribed: [takeoutIds[0]],
			channelVideos: channelLists,
			trending: [
				item('t1', 'chX1', 'Trending one', null),
				item('a2', 'chR2', 'Seen in related', null)
			],
			shortsLists: [
				[
					item('s1', 'chA', 'Clip 1', null, { lengthSeconds: 0 }),
					item('s2', 'chA', 'Clip 2', null, { lengthSeconds: 0 })
				],
				[
					item('s3', 'chB', 'Clip 3', null, { lengthSeconds: 0 }),
					item('s1', 'chB', 'Clip 1 again', null, { lengthSeconds: 0 }),
					item('s4', 'chB', 'Clip 4', null, { lengthSeconds: 0 })
				],
				[],
				Array.from({ length: 20 }, (_, n) =>
					item(`z${n}`, 'chD', `Clip z${n}`, null, { lengthSeconds: 0 })
				)
			]
		}
	}
);

/* ---- discovery quality floor and "Not interested" ---- */
function qualityProfile() {
	let p = emptyProfile();
	for (const [ch, title] of [
		['chA', 'rust programming tutorial'],
		['chB', 'cooking pasta recipe']
	]) {
		p = watched(p, ch, title, 4);
		p = shown(p, ch, 12, 6);
	}
	return p;
}
const qualityMain = () => [
	cand('m1', 'chA', 'Rust programming tutorial part 1', 6),
	cand('m2', 'chB', 'Cooking pasta recipe part 1', 9)
];
const qualityOptions = { now: NOW, discovery: 50 };
const strangerLive = () =>
	cand('live1', 'chStranger', 'Guess the face live', 1, 'relatedRecent', {
		isLive: true,
		viewCount: 57,
		seedVideoId: 'w1',
		seedCount: 2
	});
add(
	'quality-stranger-live-dropped',
	'A live or upcoming video of a channel that is not subscribed, not in the Takeout and not on More often never reaches Home, whatever its viewers.',
	{
		kind: 'rank',
		input: {
			profile: qualityProfile(),
			candidates: [
				...qualityMain(),
				strangerLive(),
				cand('live2', 'chStranger2', 'Premiere tonight', 1, 'trending', {
					isLive: true,
					viewCount: 90_000
				}),
				cand('plain1', 'chStranger3', 'A calm ordinary upload', 30, 'relatedRecent', {
					seedVideoId: 'w1',
					seedCount: 2
				})
			],
			options: qualityOptions
		}
	}
);
add(
	'quality-followed-live-kept',
	'A live of a subscribed channel stays, even when it came through a related list and has few viewers; at most one live in the list.',
	{
		kind: 'rank',
		input: {
			profile: qualityProfile(),
			candidates: [
				...qualityMain(),
				cand('live1', 'chFollowed', 'Followed channel streaming', 1, 'relatedRecent', {
					isLive: true,
					viewCount: 12,
					seedVideoId: 'w1',
					seedCount: 2
				}),
				strangerLive()
			],
			options: { ...qualityOptions, subscribed: ['chFollowed'] }
		}
	}
);
add(
	'quality-low-views-stranger-dropped',
	'A stranger upload needs 1000 views: unknown, 0 and 999 are dropped, 1000 stays. Under 24 hours old it also needs 300, which 1000 already covers.',
	{
		kind: 'rank',
		input: {
			profile: qualityProfile(),
			candidates: [
				...qualityMain(),
				cand('v0', 'chS0', 'Zero views upload', 0.1, 'relatedRecent', {
					viewCount: 0,
					seedVideoId: 'w1',
					seedCount: 2
				}),
				cand('vnull', 'chS1', 'Unknown views upload', 20, 'relatedRecent', {
					viewCount: null,
					seedVideoId: 'w1',
					seedCount: 2
				}),
				cand('v999', 'chS2', 'Nine hundred ninety nine views', 200, 'relatedRecent', {
					viewCount: 999,
					seedVideoId: 'w1',
					seedCount: 2
				}),
				cand('v1000', 'chS3', 'One thousand views upload', 200, 'relatedRecent', {
					viewCount: 1000,
					seedVideoId: 'w1',
					seedCount: 2
				}),
				cand('vfresh', 'chS4', 'Fresh with few views', 2, 'trending', { viewCount: 250 })
			],
			options: qualityOptions
		}
	}
);
add(
	'quality-hashtag-title-dropped',
	'A stranger title with 3 hashtags or more, or a hashtag share of its words above 40 %, is dropped; 40 % exactly and two tags in a long title stay.',
	{
		kind: 'rank',
		input: {
			profile: qualityProfile(),
			candidates: [
				...qualityMain(),
				cand('h3', 'chH3', 'one two three four five six seven #a #b #c', 40, 'relatedRecent', {
					seedVideoId: 'w1',
					seedCount: 2
				}),
				cand('hshare', 'chH4', 'Cute cat #cats #funny', 40, 'relatedRecent', {
					seedVideoId: 'w1',
					seedCount: 2
				}),
				cand('hedge', 'chH5', 'a b c #d #e', 40, 'relatedRecent', {
					seedVideoId: 'w1',
					seedCount: 2
				}),
				cand('hlong', 'chH6', 'Great cat video compilation #cats #funny', 40, 'relatedRecent', {
					seedVideoId: 'w1',
					seedCount: 2
				}),
				cand('hhash', 'chH7', 'Issue # 5 and C# tips', 40, 'relatedRecent', {
					seedVideoId: 'w1',
					seedCount: 2
				})
			],
			options: qualityOptions
		}
	}
);
add(
	'quality-known-channel-exempt',
	'A subscribed, Takeout or More-often channel keeps its low-view, live and hashtag uploads: only strangers meet the floor.',
	{
		kind: 'rank',
		input: {
			profile: (() => {
				let p = qualityProfile();
				p.channels.chTakeout = { tk: [2, 1.4, 0, 20000, 29_000_000, 0, 0] };
				p.channels.chPicked = { tk: [12, 8.4, 0, 20000, 29_000_000, 0, 0] };
				p = setPriority(p, 'chMore', 'more', NOW - DAY_MS);
				return p;
			})(),
			candidates: [
				...qualityMain(),
				cand('k1', 'chTakeout', 'Takeout channel small upload', 5, 'relatedRecent', {
					viewCount: 3,
					seedVideoId: 'w1',
					seedCount: 2
				}),
				cand('k2', 'chMore', 'More often channel #a #b #c #d', 7, 'relatedRecent', {
					viewCount: 0,
					seedVideoId: 'w1',
					seedCount: 2
				}),
				cand('k3', 'chSub', 'Subscribed small upload', 11, 'relatedRecent', {
					viewCount: null,
					seedVideoId: 'w1',
					seedCount: 2
				}),
				cand('k4', 'chPicked', 'Takeout pick latest upload', 13, 'takeoutChannel', {
					viewCount: 10
				}),
				cand('s1', 'chStranger', 'Stranger small upload', 15, 'relatedRecent', {
					viewCount: 10,
					seedVideoId: 'w1',
					seedCount: 2
				})
			],
			options: { ...qualityOptions, subscribed: ['chSub'] }
		}
	}
);

function topicalProfile() {
	let p = emptyProfile();
	p = watched(p, 'chFormula', 'formula qualifying highlights', 4);
	p = watched(p, 'chPasta', 'cooking pasta carbonara', 3);
	return p;
}
add(
	'not-interested-two-make-never',
	'The first "Not interested" hides the video and pushes the channel to Less often; the second makes it Never on Home. A channel already Less often goes to Never at once.',
	{
		kind: 'signals',
		input: {
			profile: setPriority(topicalProfile(), 'chPreset', 'less', NOW - DAY_MS),
			events: [
				{
					type: 'notInterested',
					dev: 'd1',
					now: NOW - 3 * HOUR,
					videoId: 'x1',
					channelId: 'chX',
					title: 'Random stream'
				},
				{
					type: 'notInterested',
					dev: 'd1',
					now: NOW - 2 * HOUR,
					videoId: 'x2',
					channelId: 'chX',
					title: 'Another random stream'
				},
				{
					type: 'notInterested',
					dev: 'd1',
					now: NOW - HOUR,
					videoId: 'p1',
					channelId: 'chPreset',
					title: 'Some title'
				},
				{ type: 'dontRecommend', now: NOW, channelId: 'chY' }
			]
		}
	}
);
add(
	'not-interested-topics-down',
	'"Not interested" takes 0.5 of weight from each topic of the title the profile already knows, on the device that pressed it; unknown topics are untouched and weights never read below 0.',
	{
		kind: 'signals',
		input: {
			profile: topicalProfile(),
			events: [
				{
					type: 'notInterested',
					dev: 'd2',
					now: NOW - HOUR,
					videoId: 'f1',
					channelId: 'chOther',
					title: 'Formula qualifying drama zebra'
				},
				{
					type: 'notInterested',
					dev: 'd2',
					now: NOW,
					videoId: 'f2',
					channelId: 'chOther2',
					title: 'Formula qualifying again'
				}
			]
		}
	}
);
const noted = (() => {
	let p = topicalProfile();
	p = recordNotInterested(p, 'd1', NOW - HOUR, {
		videoId: 'f1',
		channelId: 'chFormula',
		title: 'Formula qualifying drama'
	});
	return p;
})();
add(
	'not-interested-feed-effect',
	'After "Not interested" the video is gone, the channel sinks and the topic counts for less in the same ranking.',
	{
		kind: 'rank',
		input: {
			profile: noted,
			candidates: [
				cand('f1', 'chFormula', 'Formula qualifying drama', 5),
				cand('f2', 'chFormula', 'Formula qualifying review', 6),
				cand('f3', 'chOther', 'Formula qualifying analysis', 6),
				cand('p1', 'chPasta', 'Cooking pasta carbonara tips', 6)
			],
			options: { now: NOW, discovery: 0 }
		}
	}
);
add(
	'quality-home-floor',
	'Home plumbing: view counts and live flags of a related list, and the subscribed ids, decide what a stranger may show.',
	{
		kind: 'home',
		input: {
			profile: homeProfile(30),
			now: NOW,
			feed: [
				item('f1', 'chA', 'Rust programming tutorial part 3', 5),
				item('f2', 'chB', 'Cooking pasta recipe part 2', 8)
			],
			recommendations: [
				{
					item: item('r1', 'chS1', 'Guess the face LIVE', 1, { liveNow: true, viewCount: 57 }),
					source: 'relatedRecent',
					seedVideoId: 'w1',
					seedCount: 2
				},
				{
					item: item('r2', 'chS2', 'Zero views', 1, { viewCount: 0 }),
					source: 'relatedRecent',
					seedVideoId: 'w1',
					seedCount: 2
				},
				{
					item: item('r3', 'chS3', 'Spam #asmr #satisfying #relaxing', 30, { viewCount: 40_000 }),
					source: 'relatedRecent',
					seedVideoId: 'w1',
					seedCount: 2
				},
				{
					item: item('r4', 'chFollowed', 'Followed channel live', 1, {
						liveNow: true,
						viewCount: 20
					}),
					source: 'relatedRecent',
					seedVideoId: 'w2',
					seedCount: 2
				},
				{
					item: item('r5', 'chS5', 'A solid upload', 40, { viewCount: 120_000 }),
					source: 'relatedRecent',
					seedVideoId: 'w2',
					seedCount: 2
				},
				{
					item: item('r6', 'chS6', 'No count known', 40, { viewCount: undefined }),
					source: 'trending'
				}
			],
			history: homeHistory,
			subscribed: ['chFollowed'],
			shorts: false
		}
	}
);

/* ---- a reason for every video from outside the subscriptions ---- */
const outsideCandidates = () => [
	...qualityMain(),
	cand('none', 'chO1', 'Ten million people saw this', 20, 'relatedRecent', {
		seedVideoId: 'w1',
		viewCount: 10_000_000
	}),
	cand('trend', 'chO2', 'Everyone talks about it', 20, 'trending', { viewCount: 10_000_000 }),
	cand('two', 'chO3', 'Rust tutorial from a stranger', 20, 'relatedRecent', { seedVideoId: 'w1' }),
	cand('one', 'chO4', 'Barbero on empires', 20, 'relatedRecent', { seedVideoId: 'w2' }),
	cand('both', 'chO5', 'Barbero and Ukraine', 20, 'relatedRecent', { seedVideoId: 'w2' }),
	cand('weak', 'chO6', 'The story of a day', 20, 'relatedRecent', { seedVideoId: 'w3' }),
	cand('seeds', 'chO7', 'Suggested twice', 20, 'relatedRecent', {
		seedVideoId: 'w1',
		seedCount: 2
	}),
	cand('topic', 'chO8', 'Cooking pasta for a crowd', 20, 'trending'),
	cand('asked', 'chMore', 'Nothing in common', 20, 'relatedRecent', { seedVideoId: 'w1' }),
	cand('news', 'chTk', 'Takeout channel this week', 48, 'takeoutChannel'),
	cand('news2', 'chTk', 'Takeout channel last week', 24 * 9, 'takeoutChannel'),
	cand('news3', 'chTk', 'Takeout channel again', 24 * 10, 'takeoutChannel'),
	cand('stale', 'chTk2', 'Takeout channel last year', 24 * 300, 'takeoutChannel'),
	cand('follow', 'chSub', 'Followed, through a related list', 20, 'relatedRecent', {
		seedVideoId: 'w1'
	})
];
const outsideTitles = {
	w1: 'Something else entirely',
	w2: 'Barbero explains Ukraine',
	w3: 'The story of a day at home'
};
const outsideProfile = () => {
	const p = setPriority(qualityProfile(), 'chMore', 'more', NOW - DAY_MS);
	for (const ch of ['chTk', 'chTk2'])
		p.channels[ch] = { tk: [12, 8.4, 0, 20000, Math.floor(NOW / 60_000), 0, 0] };
	return p;
};
for (const [name, discovery, what] of [
	['outside-needs-a-reason', 30, 'At the default discovery'],
	['outside-bar-lowered', 70, 'With discovery at 70 the bar is lower'],
	['outside-bar-gone', 100, 'With discovery at 100 there is no bar']
] as const)
	add(
		name,
		`${what}: a video from outside the subscriptions needs a watched channel, a topic, a title in common with its seed, two seeds or More often; views alone are none. A Takeout upload over 30 days old is out, and an outside channel has two videos at most.`,
		{
			kind: 'rank',
			input: {
				profile: outsideProfile(),
				candidates: outsideCandidates(),
				options: { now: NOW, discovery, subscribed: ['chSub'], titles: outsideTitles }
			}
		}
	);
add(
	'seen-cards-sink',
	'A card shown more than twice without being opened loses score with each showing more; two showings cost nothing.',
	{
		kind: 'rank',
		input: {
			profile: emptyProfile(),
			candidates: [
				cand('s0', 'chA', 'Alpha', 4),
				cand('s2', 'chB', 'Bravo', 4),
				cand('s3', 'chC', 'Charlie', 4),
				cand('s9', 'chD', 'Delta', 4),
				cand('old', 'chE', 'Echo', 60)
			],
			options: { now: NOW, seen: { s2: 2, s3: 3, s9: 9 } }
		}
	}
);
add(
	'home-ages-in-words',
	'An item without a timestamp takes its age from the words of the list, in English or Italian; words that are no age leave it unknown.',
	{
		kind: 'home',
		input: {
			profile: homeProfile(100),
			now: NOW,
			feed: [],
			recommendations: [
				['x1', '3h ago'],
				['x2', '2 weeks ago'],
				['x3', 'Streamed 1 day ago'],
				['x4', '5 mesi fa'],
				['x5', "un'ora fa"],
				['x6', '11y ago'],
				['x7', 'Premieres soon'],
				['x8', undefined]
			].map(([id, publishedText]) => ({
				item: {
					videoId: id,
					title: `Upload ${id}`,
					authorId: `ch-${id}`,
					type: 'video',
					lengthSeconds: 600,
					viewCount: 50_000,
					...(publishedText ? { publishedText } : {})
				},
				source: 'relatedRecent' as const,
				seedVideoId: 'w1'
			})),
			history: homeHistory,
			seen: { x1: 5 },
			shorts: false
		}
	}
);

add(
	'chips-hashtag-filler',
	'Hashtags of Shorts make no chip: not alone, not in a pair, and neither does a pair of one word in two spellings. "max verstappen" stays.',
	{
		kind: 'chips',
		input: {
			profile: (() => {
				const p = emptyProfile();
				for (const t of ['gym viral', 'gymrat gym', 'viral', 'max verstappen', 'max', 'telescope'])
					for (const ch of ['chA', 'chB'])
						for (let i = 0; i < 2; i++) addTopicWeight(p, 'd1', t, 1, NOW, ch);
				return p;
			})(),
			now: NOW
		}
	}
);

const dir = fileURLToPath(new URL('.', import.meta.url));
for (const v of out) writeFileSync(`${dir}${v.name}.json`, JSON.stringify(v, null, 1) + '\n');
console.log(`${out.length} vectors written`);
