// Synthetic Takeout HTML mimicking the structure of YouTube's Italian export.
// Contains no real data; used by the vector generator and the tests.

const IT_MONTHS = [
	'gen',
	'feb',
	'mar',
	'apr',
	'mag',
	'giu',
	'lug',
	'ago',
	'set',
	'ott',
	'nov',
	'dic'
];

/** "13 dic 2026, 20:16:28 CET" for a UTC instant, shown at a fixed offset. */
export function itDate(ms: number, zone: 'CET' | 'CEST' = 'CET'): string {
	const d = new Date(ms + (zone === 'CET' ? 3_600_000 : 7_200_000));
	const p = (n: number) => String(n).padStart(2, '0');
	return `${d.getUTCDate()} ${IT_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} ${zone}`;
}

export function escapeHtml(s: string): string {
	return s
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/'/g, '&#39;');
}

export function block(opts: { cell: string; header?: string; details?: string }): string {
	const details = opts.details ? `<b>Dettagli:</b><br>${opts.details}<br>` : '';
	return (
		'<div class="outer-cell mdl-cell mdl-cell--12-col mdl-shadow--2dp"><div class="mdl-grid">' +
		`<div class="header-cell mdl-cell mdl-cell--12-col"><p class="mdl-typography--title">${opts.header ?? 'YouTube'}<br></p></div>` +
		`<div class="content-cell mdl-cell mdl-cell--6-col mdl-typography--body-1">${opts.cell}</div>` +
		'<div class="content-cell mdl-cell mdl-cell--6-col mdl-typography--body-1 mdl-typography--text-right"></div>' +
		`<div class="content-cell mdl-cell mdl-cell--12-col mdl-typography--caption"><b>Prodotti:</b><br>&emsp;YouTube<br>${details}<b>Perché vedo questa attività?</b><br>Testo di esempio.<a href="https://myaccount.google.com/activitycontrols">qui</a>.</div>` +
		'</div></div>'
	);
}

export function page(blocks: string[]): string {
	return (
		'<html><head><title>Cronologia</title><style type="text/css">.outer-cell{padding:1em}.mdl-grid{display:flex}</style></head>' +
		`<body><div class="mdl-grid">${blocks.join('')}</div></body></html>`
	);
}

export const watched = (
	id: string,
	title: string,
	ch: string,
	name: string,
	date: string,
	extra = ''
) =>
	block({
		cell: `Hai guardato <a href="https://www.youtube.com/watch?v=${id}">${escapeHtml(title)}</a><br><a href="https://www.youtube.com/channel/${ch}">${escapeHtml(name)}</a><br>${extra}${date}<br>`
	});

export const searched = (query: string, date: string) =>
	block({
		cell: `Hai cercato <a href="https://www.youtube.com/results?search_query=${encodeURIComponent(query).replace(/%20/g, '+')}">${escapeHtml(query)}</a><br>${date}<br>`
	});
