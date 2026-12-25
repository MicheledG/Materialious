// Titles as their authors wrote them.
//
// Asked in English, YouTube answers lists with machine translations of foreign titles ("The
// "Campo Largo" micro-drama" for "Il micro-drama del Campo Largo"), and no request option turns
// that off. It translates into a few languages only: a list asked for in Filipino keeps every
// original title. So the lists (search, channels, playlists, the watch page's `/next`) are asked
// for in Filipino, and the fixed phrases around the titles (ages, counts, live badges, tab and
// sort names) are put back in English here, before YouTube.js and the readers of this folder see
// the answer. The player's answer is left alone: its title is always the original, and its caption
// names and refusals are read in English.
//
// Pure, so it is unit tested with `node --test` (test/original-titles.test.ts).

/** A language YouTube's texts exist in and its title translation does not. */
const LIST_LANGUAGE = 'fil';
const LIST_ENDPOINT = /\/youtubei\/v1\/(search|browse|next)(\?|$)/;

export function isListRequest(url: string): boolean {
	return LIST_ENDPOINT.test(url);
}

/** The request body asking for the list language, or undefined when it is not a body to change. */
export function askForOriginals(body: unknown): string | undefined {
	if (typeof body !== 'string') return undefined;
	try {
		const request = JSON.parse(body);
		if (!request?.context?.client) return undefined;
		// A shallow copy down to the language: the rest of the request is sent as it was built.
		return JSON.stringify({
			...request,
			context: { ...request.context, client: { ...request.context.client, hl: LIST_LANGUAGE } }
		});
	} catch {
		return undefined;
	}
}

const UNITS: Record<string, string> = {
	segundo: 'second',
	minuto: 'minute',
	oras: 'hour',
	araw: 'day',
	linggo: 'week',
	buwan: 'month',
	taon: 'year'
};

const MONTHS: Record<string, string> = {
	Ene: 'Jan',
	Peb: 'Feb',
	Mar: 'Mar',
	Abr: 'Apr',
	May: 'May',
	Hun: 'Jun',
	Hul: 'Jul',
	Ago: 'Aug',
	Set: 'Sep',
	Okt: 'Oct',
	Nob: 'Nov',
	Dis: 'Dec'
};

// Every pattern takes a whole JSON string, quotes included, so a phrase inside a title or a
// description is never touched. NUMBER is a count as YouTube writes it: "42", "1,234", "7.6K".
const NUMBER = '\\d[\\d.,]*[KMB]?';
const AGE = new RegExp(
	`"(Nai-stream )?(\\d+) (?:\\(na\\) )?(${Object.keys(UNITS).join('|')}) ang nakalipas( \\(na-edit\\))?"`,
	'g'
);
/** "12K panonood", or " panonood" alone when the number is a text run of its own. */
const COUNT = new RegExp(
	`"(${NUMBER})?( ?)(panonood|ang nanonood|ang naghihintay|\\(na\\) video)"`,
	'g'
);
const COUNTED: Record<string, string> = {
	panonood: 'views',
	'ang nanonood': 'watching',
	'ang naghihintay': 'waiting',
	'(na) video': 'videos'
};
const DATE = new RegExp(
	`"(Na-stream nang live noong |Nag-premiere noong )?(${Object.keys(MONTHS).join('|')}) (\\d{1,2}, \\d{4})"`,
	'g'
);
const START = /"(Naka-iskedyul para sa|Magpe-premiere(?: sa)?) (\d[^"\\]*)"/g;
/** The names of a channel's tabs and sort chips, only where a tab or a chip states its name. */
const NAMES: Record<string, string> = {
	'Mga Video': 'Videos',
	'Mga Release': 'Releases',
	'Mga Podcast': 'Podcasts',
	'Mga Playlist': 'Playlists',
	'Mga Post': 'Posts',
	Pinakabago: 'Latest',
	Sikat: 'Popular',
	Pinakaluma: 'Oldest'
};

/** The answer to a list request (JSON text) with YouTube's own phrases in English again. */
export function phrasesInEnglish(json: string): string {
	return json
		.replace(AGE, (_, streamed, count, unit, edited) => {
			const name = `${UNITS[unit]}${count === '1' ? '' : 's'}`;
			return `"${streamed ? 'Streamed ' : ''}${count} ${name} ago${edited ? ' (edited)' : ''}"`;
		})
		.replace(COUNT, (_, count = '', space, noun) => {
			const word = count === '1' ? COUNTED[noun].replace(/s$/, '') : COUNTED[noun];
			return `"${count}${space}${word}"`;
		})
		.replace(/"Walang panonood"/g, '"No views"')
		.replace(DATE, (_, event, month, rest) => {
			const lead = !event ? '' : event.startsWith('Na-') ? 'Streamed live on ' : 'Premiered ';
			return `"${lead}${MONTHS[month]} ${rest}"`;
		})
		.replace(
			START,
			(_, event, when) => `"${event.startsWith('Naka') ? 'Scheduled for' : 'Premieres'} ${when}"`
		)
		.replace(/, at marami pang iba"/g, ', and more"')
		.replace(/"Nalalapit"/g, '"Upcoming"')
		.replace(/"ni\/ng ([^"]*)"/g, '"by $1"')
		.replace(
			/("(?:title|text|content|simpleText)":\s*)"(Mga (?:Video|Release|Podcast|Playlist|Post)|Pinakabago|Sikat|Pinakaluma)"/g,
			(_, key, name) => `${key}"${NAMES[name]}"`
		);
}

/** The names of a video made by several channels: "A at B", "A at 2 pa" to "A and B", "A and 2 more". */
export function jointByline(text: string): string {
	return text.replace(/ at (\d+) pa$/, ' and $1 more').replace(/ at (?!.* at )/, ' and ');
}

/** `fetch` for a YouTube.js session whose lists keep the original titles. */
export function withOriginalTitles(
	send: (input: string | URL | Request, init?: RequestInit) => Promise<Response>
) {
	return async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
		const url = input instanceof Request ? input.url : String(input);
		const body = isListRequest(url) ? askForOriginals(init?.body) : undefined;
		if (body === undefined) return send(input, init);

		const response = await send(input, { ...init, body });
		if (!response.ok) return response;
		return new Response(phrasesInEnglish(await response.text()), {
			status: response.status,
			headers: { 'content-type': 'application/json; charset=UTF-8' }
		});
	};
}
