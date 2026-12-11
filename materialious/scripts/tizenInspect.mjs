// Drives the app on the real TV through its remote web inspector (a debug launch:
// `sdb.exe -s <tv>:26101 shell 0 debug <app id>` from Windows prints the port).
//
//   node scripts/tizenInspect.mjs <host:port> <out-dir> [steps]
//
// `steps` is a list separated by ;; of: shot[:name], key:<up|down|left|right|back|ok>,
// wait:<ms>, eval:<js>. Prints the layout numbers after each step. Never press
// `ok` on a card: that opens a video.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [target, outDir = '/tmp/tizen-tv', steps = 'shot:home'] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const pages = await (await fetch(`http://${target}/json`)).json();
const socket = new WebSocket(pages.find((p) => p.type === 'page').webSocketDebuggerUrl);
await new Promise((resolve, reject) => ((socket.onopen = resolve), (socket.onerror = reject)));
let id = 0;
const waiting = new Map();
socket.onmessage = (m) => {
	const d = JSON.parse(m.data);
	if (d.id && waiting.has(d.id)) {
		waiting.get(d.id)(d);
		waiting.delete(d.id);
	}
};
const cdp = (method, params = {}) =>
	new Promise((resolve, reject) => {
		const n = ++id;
		waiting.set(n, (d) => (d.error ? reject(new Error(d.error.message)) : resolve(d.result)));
		socket.send(JSON.stringify({ id: n, method, params }));
	});
const evaluate = async (expression) =>
	(await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result
		.value;
const T = (ms) => new Promise((r) => setTimeout(r, ms));
const KEYS = {
	up: ['ArrowUp', 38],
	down: ['ArrowDown', 40],
	left: ['ArrowLeft', 37],
	right: ['ArrowRight', 39],
	ok: ['Enter', 13],
	back: ['XF86Back', 10009]
};

const LAYOUT = `(function () {
	function r(e) { if (!e) return null; var b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; }
	var f = document.activeElement, c = f && f.closest ? f.closest('.tv-card') : null;
	var rows = [].slice.call(document.querySelectorAll('.tv-row')).map(r), titles = [].slice.call(document.querySelectorAll('.tv-row-title')).map(r);
	return JSON.stringify({ win: innerWidth + 'x' + innerHeight, dpr: devicePixelRatio, font: getComputedStyle(document.querySelector('.tv-root')).fontSize,
		family: getComputedStyle(document.querySelector('.tv-root')).fontFamily,
		hero: r(document.querySelector('.tv-hero')), titles: titles, rows: rows,
		card: r(c), thumb: c && r(c.querySelector('.tv-thumb')), cardTitle: c && r(c.querySelector('.tv-card-title')), cardMeta: c && r(c.querySelector('.tv-card-meta')),
		focus: f && f !== document.body ? String(f.className).slice(0, 40) + ' ' + JSON.stringify(r(f)) : null });
})()`;

let n = 0;
for (const step of steps.split(';;')) {
	const [kind, ...rest] = step.split(':');
	const arg = rest.join(':');
	if (kind === 'key') {
		const [key, code] = KEYS[arg];
		const e = { key, code: key, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code };
		await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...e });
		await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...e });
		await T(500);
	} else if (kind === 'wait') await T(Number(arg));
	else if (kind === 'eval') console.log('eval', await evaluate(arg));
	else if (kind === 'wire') {
		// The inspector's screenshot never answers on the TV's engine, so the page is
		// rebuilt from the rectangles, text and colours of what is on screen and drawn
		// by a modern Chromium: the geometry is the TV's, the glyphs are not.
		const boxes = JSON.parse(
			await evaluate(`(function(){var out=[];[].forEach.call(document.querySelectorAll('.tv-root *'),function(e){var b=e.getBoundingClientRect();if(b.width<1||b.height<1||b.bottom<0||b.top>1080||b.right<0||b.left>1920)return;var s=getComputedStyle(e);
				var own='';for(var c=e.firstChild;c;c=c.nextSibling)if(c.nodeType===3)own+=c.nodeValue;own=own.replace(/\\s+/g,' ').trim();
				out.push({x:b.left,y:b.top,w:b.width,h:b.height,bg:s.backgroundColor,color:s.color,fs:s.fontSize,fw:s.fontWeight,t:own,ov:s.overflow,img:e.tagName==='IMG'});});return JSON.stringify(out);})()`)
		);
		const html = `<body style="margin:0;background:#0f0f0f;width:1920px;height:1080px;position:relative;overflow:hidden;font-family:sans-serif">${boxes
			.map(
				(b) =>
					`<div style="position:absolute;left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;background:${b.img ? '#445' : b.bg};color:${b.color};font-size:${b.fs};font-weight:${b.fw};line-height:1.2;overflow:hidden;white-space:nowrap;outline:1px solid rgba(255,0,0,.18)">${b.t.replace(/</g, '&lt;')}</div>`
			)
			.join('')}</body>`;
		const file = path.join(outDir, `${String(++n).padStart(2, '0')}-${arg || 'wire'}`);
		writeFileSync(`${file}.html`, html);
		const { createRequire } = await import('node:module');
		const { chromium } = createRequire(import.meta.url)(
			process.env.PLAYWRIGHT_CORE ?? '/tmp/pw/node_modules/playwright-core'
		);
		const { homedir } = await import('node:os');
		const { readdirSync } = await import('node:fs');
		const root = path.join(homedir(), '.cache/ms-playwright');
		const exe = path.join(
			root,
			readdirSync(root)
				.filter((x) => x.startsWith('chromium-'))
				.sort()
				.at(-1),
			'chrome-linux64/chrome'
		);
		const browser = await chromium.launch({ executablePath: exe });
		const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
		await page.setContent(html);
		await page.screenshot({ path: `${file}.png` });
		await browser.close();
		console.log(`${file}.png`, boxes.length, 'boxes');
	} else if (kind === 'layout') console.log(await evaluate(LAYOUT));
	else if (kind === 'shot') {
		await T(400);
		const shot = await cdp('Page.captureScreenshot', { format: 'png' });
		const file = path.join(outDir, `${String(++n).padStart(2, '0')}-${arg || 'shot'}.png`);
		writeFileSync(file, Buffer.from(shot.data, 'base64'));
		console.log(file, await evaluate(LAYOUT));
	}
}
socket.close();
process.exit(0);
