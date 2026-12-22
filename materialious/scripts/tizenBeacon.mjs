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
	var sentPlayback = 0;
	var sentTrace = { startup: 0, skips: 0, health: 0 };
	window.__tizenBeacon = true;

	function send(kind, message) {
		// Playback samples have a budget of their own (one an interval for an hour), so a
		// long film does not use up the room the other reports need. So do the start-up and
		// skip lines of the first seconds of every video.
		if (kind === 'playback') {
			if (sentPlayback > 720) return;
			sentPlayback += 1;
		} else if (kind === 'startup' || kind === 'skips' || kind === 'health') {
			if (sentTrace[kind] > (kind === 'health' ? 2000 : 300)) return;
			sentTrace[kind] += 1;
		} else {
			if (sent > 400) return;
			sent += 1;
		}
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

	// The player reports the first 30 seconds of each video through this (startupTrace.ts).
	window.__tizenBeaconSend = send;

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
	// What this engine says about each codec, once: the answer decides which one Shaka may pick.
	function codecProbe() {
		var types = [
			'video/mp4; codecs="avc1.640028"',
			'video/mp4; codecs="avc1.64002a"',
			'video/webm; codecs="vp9"',
			'video/webm; codecs="vp09.00.40.08"',
			'video/mp4; codecs="vp09.00.40.08"',
			'video/webm; codecs="av01.0.08M.08"',
			'video/mp4; codecs="av01.0.08M.08"',
			'video/mp4; codecs="hvc1.1.6.L120.B0"',
			'audio/mp4; codecs="mp4a.40.2"',
			'audio/webm; codecs="opus"'
		];
		var probe = document.createElement('video');
		var out = [];
		for (var i = 0; i < types.length; i += 1) {
			var mse = window.MediaSource && MediaSource.isTypeSupported ? MediaSource.isTypeSupported(types[i]) : 'no-mse';
			out.push(types[i].replace('; codecs=', ' ') + ' mse=' + mse + ' can=' + (probe.canPlayType(types[i]) || 'no'));
		}
		var order = '';
		try {
			order = localStorage.getItem('tvCodecOrder') || 'default';
		} catch (e) {
			order = 'unreadable';
		}
		send('codecs', 'order=' + order + ' | ' + out.join(' | '));
	}
	// The picture the set is decoding, every five seconds while a video is up: the active
	// variant (codecs, size, frame rate, bitrate) and the decoder's dropped frames since the
	// last sample. fps is what reached the compositor, so a 60 fps variant that shows 30 here
	// is a decoder or compositor limit, not the stream.
	var lastQuality = null;
	var lastAt = 0;
	// Every quality decision of a player, with the clock: which rung, what the estimate was and
	// the ABR floor in force, so a dip right after the start can be told from a late floor.
	var watched = null;
	function watch(player) {
		watched = player;
		var born = Date.now();
		var names = ['manifestparsed', 'loaded', 'adaptation', 'variantchanged'];
		names.forEach(function (name) {
			player.addEventListener(name, function () {
				try {
					var active = null;
					var tracks = player.getVariantTracks();
					for (var i = 0; i < tracks.length; i += 1) if (tracks[i].active) active = tracks[i];
					var video = document.querySelector('.tv-watch video');
					send('abrevent', name + ' +' + (Date.now() - born) + 'ms t=' + (video ? video.currentTime.toFixed(1) : '?') + ' rung=' + (active ? active.height + 'p' + active.frameRate : 'none') + ' tracks=' + tracks.length + ' minHeight=' + player.getConfiguration().abr.restrictions.minHeight + ' est=' + Math.round(player.getStats().estimatedBandwidth / 1000) + 'k');
				} catch (e) {
					send('abrevent', name + ' ' + text(e));
				}
			});
		});
	}
	function playback() {
		var video = document.querySelector('.tv-watch video');
		if (!video) {
			lastQuality = null;
			return;
		}
		var parts = [];
		var now = Date.now();
		var q = video.getVideoPlaybackQuality ? video.getVideoPlaybackQuality() : null;
		if (q) {
			var dropped = q.droppedVideoFrames;
			var total = q.totalVideoFrames;
			if (lastQuality && total >= lastQuality.total && now > lastAt) {
				var frames = total - lastQuality.total;
				var lost = dropped - lastQuality.dropped;
				parts.push('frames +' + frames + ' dropped +' + lost + ' fps=' + Math.round((frames * 1000) / (now - lastAt)));
			}
			parts.push('totals ' + dropped + ' dropped of ' + total);
			lastQuality = { dropped: dropped, total: total };
			lastAt = now;
		}
		parts.push('picture=' + video.videoWidth + 'x' + video.videoHeight + ' t=' + video.currentTime.toFixed(1) + (video.paused ? ' paused' : ' playing') + ' rate=' + video.playbackRate);
		var player = window.__tvShaka;
		if (player && player !== watched) watch(player);
		if (player) {
			try {
				var tracks = player.getVariantTracks();
				var active = null;
				for (var i = 0; i < tracks.length; i += 1) if (tracks[i].active) active = tracks[i];
				if (active) {
					parts.push('variant video=' + active.videoCodec + ' audio=' + active.audioCodec + ' ' + active.width + 'x' + active.height + ' fps=' + active.frameRate + ' bw=' + Math.round(active.videoBandwidth / 1000) + 'k');
				}
				var codecs = {};
				var rates = {};
				for (var j = 0; j < tracks.length; j += 1) {
					codecs[String(tracks[j].videoCodec).split('.')[0]] = 1;
					rates[String(tracks[j].frameRate)] = 1;
				}
				parts.push('offered codecs=' + Object.keys(codecs).join('/') + ' fps=' + Object.keys(rates).join('/'));
				var stats = player.getStats();
				parts.push('abr ' + (player.getConfiguration().abr.enabled ? 'auto' : 'manual') + ' est=' + Math.round(stats.estimatedBandwidth / 1000) + 'k buffer=' + Math.round(video.buffered.length ? video.buffered.end(video.buffered.length - 1) - video.currentTime : 0) + 's');
			} catch (e) {
				parts.push('shaka ' + text(e));
			}
		}
		send('playback', location.hash.slice(0, 40) + ' | ' + parts.join(' | '));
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
	// The set's health, every five seconds: free memory of the whole TV, the page's heap, what
	// the media buffers hold, images and nodes in the page, and the longest time the main thread
	// was blocked since the last line. A set that locks up leaves its last lines here.
	var lastBeat = Date.now();
	var longest = 0;
	setInterval(function () {
		var now = Date.now();
		longest = Math.max(longest, now - lastBeat - 100);
		lastBeat = now;
	}, 100);
	// Calls that hold the main thread: which one, and for how long.
	function timed(owner, name, label) {
		var original = owner && owner[name];
		if (typeof original !== 'function') return;
		owner[name] = function () {
			var from = performance.now();
			try {
				return original.apply(this, arguments);
			} finally {
				var took = performance.now() - from;
				if (took > 150) send('health', 'slow ' + label + ' ' + Math.round(took) + 'ms');
			}
		};
	}
	timed(JSON, 'parse', 'JSON.parse');
	timed(window.DOMParser && DOMParser.prototype, 'parseFromString', 'DOMParser');
	timed(window.MediaSource && MediaSource.prototype, 'addSourceBuffer', 'addSourceBuffer');
	timed(window.SourceBuffer && SourceBuffer.prototype, 'appendBuffer', 'appendBuffer');
	timed(HTMLMediaElement.prototype, 'load', 'media.load');
	timed(HTMLMediaElement.prototype, 'play', 'media.play');
	timed(HTMLMediaElement.prototype, 'pause', 'media.pause');
	timed(HTMLMediaElement.prototype, 'canPlayType', 'canPlayType');
	timed(window.MediaSource, 'isTypeSupported', 'isTypeSupported');
	['src', 'currentTime'].forEach(function (name) {
		var own = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, name);
		if (!own || !own.set) return;
		Object.defineProperty(HTMLMediaElement.prototype, name, {
			configurable: true, enumerable: own.enumerable, get: own.get,
			set: function (value) {
				var from = performance.now();
				own.set.call(this, value);
				var took = performance.now() - from;
				if (took > 150) send('health', 'slow set ' + name + ' ' + Math.round(took) + 'ms');
			}
		});
	});
	function health(why) {
		var parts = [why];
		try {
			var info = window.tizen && tizen.systeminfo;
			if (info && info.getAvailableMemory) parts.push('free=' + Math.round(info.getAvailableMemory() / 1048576) + 'M of ' + Math.round(info.getTotalMemory() / 1048576) + 'M');
		} catch (e) {
			parts.push('systeminfo ' + e.name);
		}
		if (performance.memory) parts.push('heap=' + Math.round(performance.memory.usedJSHeapSize / 1048576) + 'M');
		var video = document.querySelector('.tv-watch video');
		if (video) {
			var ranges = [];
			for (var i = 0; i < video.buffered.length; i += 1) ranges.push(Math.round(video.buffered.start(i)) + '-' + Math.round(video.buffered.end(i)));
			parts.push('t=' + video.currentTime.toFixed(0) + ' ready=' + video.readyState + (video.paused ? ' paused' : '') + ' buffered=' + ranges.join(','));
		}
		parts.push('videos=' + document.getElementsByTagName('video').length + ' img=' + document.images.length + ' nodes=' + document.getElementsByTagName('*').length);
		parts.push('blocked=' + longest + 'ms');
		longest = 0;
		send('health', parts.join(' | '));
	}
	setInterval(function () { health('tick'); }, 5000);
	document.addEventListener('visibilitychange', function () { health('visibility ' + document.visibilityState); });
	window.addEventListener('pagehide', function () { health('pagehide'); });
	setInterval(poll, 1000);
	setInterval(layout, 2000);
	setTimeout(probes, 7000);
	setTimeout(codecProbe, 8000);
	setInterval(playback, 5000);
	setTimeout(snapshot, 6000);
	setInterval(snapshot, 10000);
})();
`;
}
