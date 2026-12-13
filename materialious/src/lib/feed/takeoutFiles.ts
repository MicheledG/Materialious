// The files the viewer picked (a Takeout zip, or its history and CSV files one by one) as a profile seed.
// Runs in a worker; nothing here touches the page.
import {
	parseHistoryText,
	parseLikedVideos,
	parseSubscriptions,
	parseTakeoutZip,
	seedFromParsed,
	type TakeoutParsed,
	type TakeoutSeed
} from './engine/takeout';

const CHANNEL_ID = /^UC[\w-]{22}$/;
const LIKED_NAME = /(liked|piaciut|gradit|gust|aim[eé]s?|favoris|gefallen)/i;

function addSkips(into: TakeoutParsed['skipped'], from: TakeoutParsed['skipped']) {
	for (const [key, count] of Object.entries(from) as [keyof TakeoutParsed['skipped'], number][])
		into[key] = (into[key] ?? 0) + count;
}

export async function parseFiles(files: readonly File[]): Promise<TakeoutParsed> {
	const total: TakeoutParsed = {
		watch: [],
		searches: [],
		subscriptions: [],
		liked: [],
		skipped: {}
	};
	const merge = (part: TakeoutParsed) => {
		total.watch.push(...part.watch);
		total.searches.push(...part.searches);
		total.subscriptions.push(...part.subscriptions);
		total.liked.push(...part.liked);
		addSkips(total.skipped, part.skipped);
	};
	for (const file of files) {
		const name = file.name.toLowerCase();
		if (name.endsWith('.zip')) {
			merge(await parseTakeoutZip(new Uint8Array(await file.arrayBuffer())));
		} else if (name.endsWith('.json') || name.endsWith('.html') || name.endsWith('.htm')) {
			const part = parseHistoryText(await file.text());
			total.watch.push(...part.watch);
			total.searches.push(...part.searches);
			addSkips(total.skipped, part.skipped);
		} else if (name.endsWith('.csv')) {
			const text = await file.text();
			const firstRows = text.split(/\r?\n/).slice(0, 3);
			if (LIKED_NAME.test(name)) total.liked.push(...parseLikedVideos(text));
			else if (
				firstRows.some((row) => CHANNEL_ID.test((row.split(',')[0] ?? '').replace(/"/g, '').trim()))
			)
				total.subscriptions.push(...parseSubscriptions(text));
		}
	}
	return total;
}

export async function seedFromFiles(files: readonly File[], now: number): Promise<TakeoutSeed> {
	return seedFromParsed(await parseFiles(files), now);
}
