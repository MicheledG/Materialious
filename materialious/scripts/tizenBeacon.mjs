// The opt-in diagnostics beacon of the Tizen build (`TIZEN_DEBUG_BEACON=1 npm run
// build:tizen`): the TV's inspector is out of reach on a locked-down set, so a
// build made with it posts what the page reports to a listener on the LAN
// (scripts/tizenBeaconListener.mjs). Off unless that variable is `1`: a build
// made without it contains no beacon and no address.
//
// The script is plain ES5, written by hand, not lowered: it must run even when
// the application's own bundle does not parse.

/** The default address of the listener: this workstation on the home LAN. */
export const defaultBeaconUrl = 'http://192.168.1.17:6769/log';

export function beaconEnabled(env) {
	return env.TIZEN_DEBUG_BEACON === '1';
}

export function beaconUrl(env) {
	return env.TIZEN_BEACON_URL || defaultBeaconUrl;
}

/** The text of `beacon.js` for a listener at `url`. */
export function beaconScript(url, build = 'unknown') {
	return `(function () {
	var url = ${JSON.stringify(url)};
	var build = ${JSON.stringify(build)};
	var sent = 0;

	function send(kind, message) {
		if (sent > 400) return;
		sent += 1;
		try {
			var image = new Image();
			image.src =
				url +
				'?k=' + encodeURIComponent(kind) +
				'&t=' + Date.now() +
				'&m=' + encodeURIComponent(String(message).slice(0, 1500));
		} catch (e) {
			/* nothing left to report to */
		}
	}

	function text(value) {
		if (value && value.stack) return value.stack;
		try {
			return typeof value === 'string' ? value : JSON.stringify(value);
		} catch (e) {
			return String(value);
		}
	}

	send('boot', 'build ' + build + ' | ' + navigator.userAgent + ' | ' + location.href);

	window.addEventListener('error', function (event) {
		send('error', event.message + ' @ ' + event.filename + ':' + event.lineno + ':' + event.colno);
	});
	window.addEventListener('unhandledrejection', function (event) {
		send('rejection', text(event.reason));
	});

	['error', 'warn'].forEach(function (level) {
		var original = console[level];
		console[level] = function () {
			var parts = [];
			for (var i = 0; i < arguments.length; i += 1) parts.push(text(arguments[i]));
			send('console.' + level, parts.join(' '));
			return original.apply(console, arguments);
		};
	});

	if (window.fetch) {
		var originalFetch = window.fetch;
		window.fetch = function (input) {
			var target = typeof input === 'string' ? input : input && input.url;
			return originalFetch.apply(this, arguments).then(
				function (response) {
					if (!response.ok) send('fetch', response.status + ' ' + target);
					return response;
				},
				function (reason) {
					send('fetch', 'failed ' + target + ' ' + text(reason));
					throw reason;
				}
			);
		};
	}

	window.addEventListener('hashchange', function () {
		send('route', location.hash);
	});

	// What the page shows, a few seconds in and then every ten: the stand-in for
	// a screenshot.
	function snapshot() {
		var body = document.body ? document.body.innerText.replace(/\\s+/g, ' ') : '';
		send('screen', location.hash + ' | ' + body.slice(0, 500));
	}
	// Storage and style probes: which keys the app holds (a value only for the
	// addresses, never for a credential) and what the layout engine understood.
	function probes() {
		var keys = [];
		try {
			for (var i = 0; i < localStorage.length; i += 1) {
				var key = localStorage.key(i);
				var value = localStorage.getItem(key);
				keys.push(key + (/backend|instance/i.test(key) ? '=' + value : ':' + value.length));
			}
		} catch (e) {
			keys.push('storage ' + e);
		}
		send('storage', keys.join(' ; '));

		var support = [];
		[
			'display:grid',
			'gap:1px',
			'inset:0',
			'aspect-ratio:1',
			'width:min(1px,2px)',
			'width:clamp(1px,2px,3px)',
			'color:color-mix(in srgb,red,blue)',
			'margin-inline-start:1px',
			'height:100dvh',
			'backdrop-filter:blur(1px)',
			'overflow:clip',
			'position:sticky',
			'--a:1'
		].forEach(function (declaration) {
			var pair = declaration.split(':');
			support.push(declaration + '=' + (window.CSS && CSS.supports(pair[0], pair[1])));
		});
		['a:is(a)', ':has(a)'].forEach(function (selector) {
			try {
				document.querySelector(selector);
				support.push(selector + '=true');
			} catch (e) {
				support.push(selector + '=false');
			}
		});
		send('css', support.join(' '));

		var styled = [];
		['body', 'nav', 'nav.left', 'nav.top', 'main', 'header', 'article'].forEach(function (selector) {
			var element = document.querySelector(selector);
			if (!element) return styled.push(selector + '=none');
			var style = getComputedStyle(element);
			var box = element.getBoundingClientRect();
			styled.push(
				selector + '{display:' + style.display + ',position:' + style.position +
				',bg:' + style.backgroundColor + ',color:' + style.color +
				',w:' + Math.round(box.width) + ',h:' + Math.round(box.height) +
				',x:' + Math.round(box.left) + ',y:' + Math.round(box.top) + '}'
			);
		});
		var root = getComputedStyle(document.documentElement);
		styled.push('--surface=' + root.getPropertyValue('--surface') + ' --primary=' + root.getPropertyValue('--primary'));
		styled.push('window=' + window.innerWidth + 'x' + window.innerHeight + ' dpr=' + window.devicePixelRatio + ' sheets=' + document.styleSheets.length);
		send('style', styled.join(' | '));
	}
	// The TV interface's layout as the TV's engine lays it out: the rectangles of
	// the hero, the rows, the focused card and its text, sent whenever focus or the
	// scroll moves (the app is driven by a remote, so a change is a key press).
	var lastLayout = '';
	function rect(element) {
		if (!element) return 'none';
		var box = element.getBoundingClientRect();
		return Math.round(box.left) + ',' + Math.round(box.top) + ' ' + Math.round(box.width) + 'x' + Math.round(box.height);
	}
	function layout() {
		var root = document.querySelector('.tv-root');
		if (!root) return;
		var parts = [
			'win=' + window.innerWidth + 'x' + window.innerHeight + ' dpr=' + window.devicePixelRatio,
			'font=' + getComputedStyle(root).fontSize
		];
		var home = root.querySelector('.tv-home');
		if (home) parts.push('scrollTop=' + home.scrollTop + ' scrollH=' + home.scrollHeight);
		parts.push('hero=' + rect(root.querySelector('.tv-hero')));
		var titles = root.querySelectorAll('.tv-row-title');
		var rows = root.querySelectorAll('.tv-row');
		for (var i = 0; i < rows.length; i += 1) {
			parts.push('title' + i + '=' + rect(titles[i]) + ' row' + i + '=' + rect(rows[i]));
		}
		var focused = document.activeElement;
		var card = focused && focused.closest ? focused.closest('.tv-card') : null;
		if (card) {
			parts.push('card=' + rect(card));
			parts.push('thumb=' + rect(card.querySelector('.tv-thumb')));
			var title = card.querySelector('.tv-card-title');
			var meta = card.querySelector('.tv-card-meta');
			parts.push('cardTitle=' + rect(title) + ' scrollH=' + (title ? title.scrollHeight : 0));
			parts.push('cardMeta=' + rect(meta));
		} else {
			parts.push('focus=' + (focused ? focused.tagName + '.' + focused.className : 'none'));
		}
		var text = parts.join(' | ');
		if (text !== lastLayout) {
			lastLayout = text;
			send('layout', location.hash + ' | ' + text);
		}
	}

	// Remote control of the beacon (debug builds only): the listener queues a
	// command, this page polls for it, runs it and posts the answer back. dump
	// reports the focused element, every scrollable box and every element that
	// spills out of the 1920x1080 safe area; shot renders the DOM with
	// html2canvas (video frames come out blank) and posts it as a JPEG.
	var base = url.replace(/\\/log$/, '');
	function post(path, body) {
		try {
			var request = new XMLHttpRequest();
			request.open('POST', base + path, true);
			request.setRequestHeader('Content-Type', 'text/plain');
			request.send(body);
		} catch (e) {
			send('post', text(e));
		}
	}
	function describe(element) {
		if (!element || !element.getBoundingClientRect) return null;
		var box = element.getBoundingClientRect();
		return {
			tag: element.tagName,
			cls: String(element.className && element.className.baseVal !== undefined ? element.className.baseVal : element.className).slice(0, 80),
			id: element.id || '',
			text: (element.innerText || element.textContent || '').replace(/\\s+/g, ' ').slice(0, 60),
			x: Math.round(box.left), y: Math.round(box.top), w: Math.round(box.width), h: Math.round(box.height)
		};
	}
	function dump(name) {
		var out = { name: name, href: location.href, win: window.innerWidth + 'x' + window.innerHeight };
		out.focus = describe(document.activeElement);
		out.scrollers = [];
		out.overflow = [];
		out.small = [];
		var all = document.body ? document.body.getElementsByTagName('*') : [];
		for (var i = 0; i < all.length && i < 4000; i += 1) {
			var element = all[i];
			var style = getComputedStyle(element);
			if (style.display === 'none' || style.visibility === 'hidden') continue;
			var box = element.getBoundingClientRect();
			if (!box.width || !box.height) continue;
			if (element.scrollHeight > element.clientHeight + 2 && /(auto|scroll)/.test(style.overflowY)) {
				var d = describe(element);
				d.scrollTop = element.scrollTop;
				d.scrollHeight = element.scrollHeight;
				out.scrollers.push(d);
			}
			if (element.scrollWidth > element.clientWidth + 2 && /(auto|scroll)/.test(style.overflowX)) {
				var e = describe(element);
				e.scrollLeft = element.scrollLeft;
				e.scrollWidth = element.scrollWidth;
				out.scrollers.push(e);
			}
			var own = element.children.length === 0 && (element.textContent || '').replace(/\\s/g, '').length > 0;
			if (own) {
				var fontSize = parseFloat(style.fontSize);
				if (fontSize < 20 && out.small.length < 30) {
					var s2 = describe(element);
					s2.font = fontSize;
					out.small.push(s2);
				}
				// The painted text, not its box, sits outside the 5% safe area while
				// still being on screen (a card scrolled out of a row is not a defect).
				var range = document.createRange();
				range.selectNodeContents(element);
				var t = range.getBoundingClientRect();
				var onScreen = t.right > 0 && t.left < 1920 && t.bottom > 0 && t.top < 1080;
				if (
					onScreen &&
					(t.left < 48 || t.top < 27 || t.right > 1872 || t.bottom > 1053) &&
					out.overflow.length < 30
				) {
					var o = describe(element);
					o.reason = 'outside safe area';
					out.overflow.push(o);
				}
			}
		}
		post('/state?name=' + encodeURIComponent(name || 'dump'), JSON.stringify(out));
	}
	function shot(name) {
		function run() {
			try {
				window.html2canvas(document.body, {
					width: window.innerWidth, height: window.innerHeight,
					windowWidth: window.innerWidth, windowHeight: window.innerHeight,
					foreignObjectRendering: true, useCORS: true, allowTaint: false, logging: false, scale: 1, backgroundColor: '#000'
				}).then(function (canvas) {
					post('/shot?name=' + encodeURIComponent(name || 'shot'), canvas.toDataURL('image/jpeg', 0.75));
				}, function (reason) {
					send('shot', 'failed ' + text(reason));
				});
			} catch (e) {
				send('shot', 'threw ' + text(e));
			}
		}
		if (window.html2canvas) return run();
		var script = document.createElement('script');
		script.src = './html2canvas.min.js';
		script.onload = run;
		script.onerror = function () {
			send('shot', 'html2canvas.min.js did not load');
		};
		document.head.appendChild(script);
	}
	var busy = false;
	function poll() {
		if (busy) return;
		busy = true;
		var request = new XMLHttpRequest();
		request.open('GET', base + '/cmd?t=' + Date.now(), true);
		request.timeout = 4000;
		request.onload = function () {
			busy = false;
			try {
				var command = JSON.parse(request.responseText);
				if (command.op === 'dump') dump(command.name);
				else if (command.op === 'shot') shot(command.name);
				else if (command.op === 'both') { dump(command.name); shot(command.name); }
				else if (command.op === 'eval') send('eval', text(window.eval(command.js)));
			} catch (e) {
				if (request.responseText) send('cmd', text(e));
			}
		};
		request.onerror = request.ontimeout = function () {
			busy = false;
		};
		request.send();
	}
	setInterval(poll, 1000);
	setInterval(layout, 2000);
	setTimeout(probes, 7000);
	setTimeout(snapshot, 6000);
	setInterval(snapshot, 10000);
})();
`;
}
