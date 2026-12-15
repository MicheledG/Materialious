// A description with every time in it turned into a seek link, as on YouTube. Pure string work, so
// it runs under `node --test`. The chapter list keeps being built by `parseDescription`, which
// pulls the chapter lines out of the text; this keeps them in.

const TAG = /(<[^>]*>)/;
// 1:05, 12:30 and 1:02:03, not 10:30:45:12 and not inside a longer number.
const CLOCK = /(?<![\d:.])(?:(\d{1,2}):)?([0-5]?\d):([0-5]\d)(?![\d:])/g;

/** Seconds of a `h:mm:ss` / `m:ss` text, or null when it is not one. */
export function clockSeconds(text: string): number | null {
	const match = /^(?:(\d{1,2}):)?([0-5]?\d):([0-5]\d)$/.exec(text.trim());
	if (!match) return null;
	return Number(match[1] ?? 0) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

function seekLink(seconds: number, label: string): string {
	return `<a href="#t=${seconds}" data-seek="${seconds}" class="link">${label}</a>`;
}

function attribute(tag: string, name: string): string | null {
	const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
	return match ? (match[1] ?? match[2] ?? '') : null;
}

/** Seconds an `<a>` points at (Invidious jump link or a watch link of this video), or null. */
function anchorSeconds(tag: string, videoId: string): number | null {
	const jump = attribute(tag, 'data-jump-time');
	if (jump !== null && Number.isFinite(Number(jump)) && jump.trim() !== '') return Number(jump);
	const href = attribute(tag, 'href')?.replace(/&amp;/g, '&');
	if (!href || !href.includes(`v=${videoId}`)) return null;
	const raw = /[?&]t=([^&]+)/.exec(href)?.[1];
	if (!raw) return null;
	if (/^\d+$/.test(raw)) return Number(raw);
	const parts = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(raw);
	if (!parts || !parts[0]) return null;
	return Number(parts[1] ?? 0) * 3600 + Number(parts[2] ?? 0) * 60 + Number(parts[3] ?? 0);
}

/**
 * The description html with each time link rewritten to `<a data-seek="seconds">` and each bare
 * time (`12:30`) in the text linked too. Times past the video's length stay text ("10:30 PM"
 * rarely fits, and a link that cannot seek is worse than none). Other tags pass through.
 */
export function seekableDescription(html: string, videoId: string, lengthSeconds: number): string {
	const limit = lengthSeconds > 0 ? lengthSeconds : Number.POSITIVE_INFINITY;
	const out: string[] = [];
	let anchor: 'seek' | 'other' | null = null;
	for (const part of html.split(TAG)) {
		if (part.startsWith('<')) {
			const name = /^<\/?\s*([a-z0-9]+)/i.exec(part)?.[1]?.toLowerCase();
			if (name === 'a') {
				if (part.startsWith('</')) {
					out.push(part);
					anchor = null;
				} else {
					const seconds = anchorSeconds(part, videoId);
					if (seconds !== null && seconds <= limit) {
						anchor = 'seek';
						out.push(`<a href="#t=${seconds}" data-seek="${seconds}" class="link">`);
					} else {
						anchor = 'other';
						out.push(part);
					}
				}
			} else out.push(part);
			continue;
		}
		if (anchor) {
			out.push(part);
			continue;
		}
		out.push(
			part.replace(CLOCK, (text, hours, minutes, seconds) => {
				const total = Number(hours ?? 0) * 3600 + Number(minutes) * 60 + Number(seconds);
				return total <= limit ? seekLink(total, text) : text;
			})
		);
	}
	return out.join('');
}
