// Prints aggregate numbers for a Google Takeout zip. Never prints titles,
// queries or channel names.
//   node --import ./test/typescript-source.mjs scripts/feed-takeout-report.ts <takeout.zip>
import { readFileSync } from 'node:fs';

import {
	affinityRaw,
	channelView,
	emptyProfile,
	serializeProfile,
	topicWeights
} from '../src/lib/feed/engine/profile.ts';
import {
	applyTakeoutSeed,
	parseTakeoutZip,
	seedFromParsed
} from '../src/lib/feed/engine/takeout.ts';

const path = process.argv[2];
if (!path) throw new Error('usage: feed-takeout-report.ts <takeout.zip>');

let peakHeap = 0;
const sample = setInterval(() => {
	peakHeap = Math.max(peakHeap, process.memoryUsage().heapUsed);
}, 25);

const mb = (n: number) => Math.round(n / 1048576);
const now = Date.now();
const t0 = performance.now();
const parsed = await parseTakeoutZip(new Uint8Array(readFileSync(path)));
const t1 = performance.now();
const seed = seedFromParsed(parsed, now);
const profile = applyTakeoutSeed(emptyProfile(), seed);
const text = serializeProfile(profile, now);
const t2 = performance.now();
clearInterval(sample);

const times = parsed.watch.map((e) => e.at);
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const channels = new Set(parsed.watch.map((e) => e.channelId));
const ranked = [...channels]
	.map((id) => affinityRaw(channelView(seed.profile, id, now)))
	.sort((a, b) => b - a);
const weights = [...topicWeights(seed.profile, now).entries()].sort((a, b) => b[1] - a[1]);

console.log(`watch entries parsed:   ${parsed.watch.length}`);
console.log(`searches parsed:        ${parsed.searches.length}`);
console.log(`skipped by reason:      ${JSON.stringify(parsed.skipped)}`);
console.log(
	`date range (watch):     ${times.length ? `${day(Math.min(...times))} .. ${day(Math.max(...times))}` : 'none'}`
);
console.log(`distinct channels:      ${channels.size}`);
console.log(`subscriptions:          ${parsed.subscriptions.length}`);
console.log(`liked videos:           ${parsed.liked.length}`);
console.log(
	`top-20 affinityRaw by rank: ${ranked
		.slice(0, 20)
		.map((v, i) => `#${i + 1}=${v.toFixed(2)}`)
		.join(' ')}`
);
console.log(`channels with affinity > 1: ${ranked.filter((v) => v > 1).length}`);
console.log(
	`topic tokens (seed):    ${weights.length} (bigrams ${weights.filter(([t]) => t.includes(' ')).length})`
);
console.log(
	`top-10 topic weights:   ${weights
		.slice(0, 10)
		.map(([, w], i) => `#${i + 1}=${w.toFixed(1)}`)
		.join(' ')}`
);
const back = JSON.parse(text) as { channels: object; topics: object };
console.log(
	`profile after trim:     ${Object.keys(back.channels).length} channels, ${Object.keys(back.topics).length} topics, ${text.length} bytes`
);
console.log(
	`time:                   parse ${Math.round(t1 - t0)} ms, seed+serialize ${Math.round(t2 - t1)} ms`
);
console.log(
	`memory:                 peak RSS ${mb(process.resourceUsage().maxRSS * 1024)} MB, peak heap sampled ${mb(peakHeap)} MB`
);
