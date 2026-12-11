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
	setInterval(layout, 2000);
	setTimeout(probes, 7000);
	setTimeout(snapshot, 6000);
	setInterval(snapshot, 10000);
})();
`;
}
