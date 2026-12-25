// The original titles of any set of videos, for lists that did not come from this fork's own
// YouTube.js (Invidious asks YouTube in English and gets machine translated titles).
//
// YouTube's `watch_videos` address makes an unlisted playlist of the ids it is given, and the
// watch panel of that playlist, asked for in a language the title translation does not cover
// (see src/lib/api/youtubejs/originalTitles.ts), names every video as its author did. Two small
// requests for up to 50 videos; an answer is kept, since a title rarely changes.

const LIST_LANGUAGE = 'fil';
export const MAX_IDS = 50;
const KEEP = 20_000;
const TIMEOUT_MS = 8_000;
/** After a failure YouTube is left alone for a while: a title in English is no fault worth insisting on. */
const PAUSE_MS = 60_000;

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** Every `playlistPanelVideoRenderer` of a `/next` answer, as id and title. */
export function panelTitles(answer: unknown): Map<string, string> {
	const titles = new Map<string, string>();
	const panel = (
		answer as {
			contents?: {
				twoColumnWatchNextResults?: { playlist?: { playlist?: { contents?: unknown[] } } };
			};
		}
	)?.contents?.twoColumnWatchNextResults?.playlist?.playlist?.contents;
	for (const item of Array.isArray(panel) ? panel : []) {
		const video = (
			item as {
				playlistPanelVideoRenderer?: {
					videoId?: string;
					title?: { simpleText?: string; runs?: { text?: string }[] };
					lengthText?: unknown;
				};
			}
		)?.playlistPanelVideoRenderer;
		// A private or deleted video is listed with a placeholder for a title, and without a length.
		if (!video?.videoId || !video.lengthText) continue;
		const title =
			video.title?.simpleText ?? video.title?.runs?.map((run) => run.text ?? '').join('');
		if (title) titles.set(video.videoId, title);
	}
	return titles;
}

export class OriginalTitles {
	/** Least recently used first. An empty title is a video YouTube did not name. */
	private readonly known = new Map<string, string>();
	private pausedUntil = 0;

	private readonly send: Fetch;
	private readonly clientVersion: string;
	private readonly now: () => number;

	constructor(
		send: Fetch = (url, init) => fetch(url, init),
		clientVersion = process.env.PLAIN_WEB_CLIENT_VERSION || '2.20260708.00.00',
		now: () => number = Date.now
	) {
		this.send = send;
		this.clientVersion = clientVersion;
		this.now = now;
	}

	/** The titles of `ids` that are known or could be asked for; the others are left out. */
	async of(ids: readonly string[]): Promise<Record<string, string>> {
		const wanted = [...new Set(ids)].slice(0, MAX_IDS);
		const missing = wanted.filter((id) => !this.known.has(id));
		if (missing.length > 0 && this.now() >= this.pausedUntil) {
			try {
				const found = await this.ask(missing);
				for (const id of missing) this.keep(id, found.get(id) ?? '');
			} catch (error) {
				this.pausedUntil = this.now() + PAUSE_MS;
				console.warn(`[Titles] ${error instanceof Error ? error.message : 'failed'}`);
			}
		}
		const titles: Record<string, string> = {};
		for (const id of wanted) {
			const title = this.known.get(id);
			if (title === undefined) continue;
			this.keep(id, title);
			if (title) titles[id] = title;
		}
		return titles;
	}

	private keep(id: string, title: string) {
		this.known.delete(id);
		this.known.set(id, title);
		if (this.known.size > KEEP) this.known.delete(this.known.keys().next().value!);
	}

	/**
	 * One id YouTube does not know spoils the whole playlist, so a refused set is asked for again
	 * in halves, `splits` times: the halves without such an id get their titles.
	 */
	private async ask(
		ids: string[],
		splits = 2,
		signal = AbortSignal.timeout(TIMEOUT_MS)
	): Promise<Map<string, string>> {
		const made = await this.send(
			`https://www.youtube.com/watch_videos?video_ids=${ids.join(',')}`,
			{ redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0' }, signal }
		);
		const playlistId = /[?&]list=([\w-]+)/.exec(made.headers.get('location') ?? '')?.[1];
		if (!playlistId) {
			if (made.status !== 303) throw new Error(`no playlist made (${made.status})`);
			if (splits === 0 || ids.length < 2) return new Map();
			const half = Math.ceil(ids.length / 2);
			const first = await this.ask(ids.slice(0, half), splits - 1, signal);
			const second = await this.ask(ids.slice(half), splits - 1, signal);
			return new Map([...first, ...second]);
		}

		const next = await this.send('https://www.youtube.com/youtubei/v1/next?prettyPrint=false', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' },
			body: JSON.stringify({
				context: {
					client: { clientName: 'WEB', clientVersion: this.clientVersion, hl: LIST_LANGUAGE }
				},
				playlistId
			}),
			signal
		});
		if (!next.ok) throw new Error(`the playlist answered ${next.status}`);
		const titles = panelTitles(await next.json());
		if (titles.size === 0) throw new Error('the playlist names no video');
		return titles;
	}
}

export const originalTitles = new OriginalTitles();
