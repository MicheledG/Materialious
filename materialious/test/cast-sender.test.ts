import assert from 'node:assert/strict';
import { test } from 'node:test';
import { castTo, loadSdk, senderSupported } from '../src/lib/player/castSender.ts';

function fakeSdk(options: { reject?: boolean; loadFails?: boolean } = {}) {
	const calls: { options?: unknown; request?: Record<string, any> } = {};
	class MediaInfo {
		contentId: string;
		contentType: string;
		constructor(contentId: string, contentType: string) {
			this.contentId = contentId;
			this.contentType = contentType;
		}
	}
	class LoadRequest {
		media: unknown;
		constructor(media: unknown) {
			this.media = media;
		}
	}
	const session = {
		async loadMedia(request: Record<string, any>) {
			if (options.loadFails) throw new Error('load');
			calls.request = request;
		}
	};
	const context = {
		setOptions(o: unknown) {
			calls.options = o;
		},
		async requestSession() {
			if (options.reject) throw 'cancel';
		},
		getCurrentSession: () => session
	};
	const scope = {
		cast: { framework: { CastContext: { getInstance: () => context } } },
		chrome: {
			cast: {
				AutoJoinPolicy: { ORIGIN_SCOPED: 'origin_scoped' },
				media: {
					DEFAULT_MEDIA_RECEIVER_APP_ID: 'CC1AD845',
					StreamType: { BUFFERED: 'BUFFERED', LIVE: 'LIVE' },
					MediaInfo,
					GenericMediaMetadata: class {},
					LoadRequest
				},
				Image: class {
					url: string;
					constructor(url: string) {
						this.url = url;
					}
				}
			}
		}
	};
	return { scope: scope as never, calls };
}

const source = { url: 'https://tv.example/api/castMedia/manifest/abc/t?u=x&o=y', mimeType: 'application/dash+xml' };
const meta = { title: 'Clip', subtitle: 'Author', startTime: 42, live: false };

test('castTo asks for a device and loads the ticketed manifest on the default receiver', async () => {
	const { scope, calls } = fakeSdk();
	assert.equal(await castTo(source, meta, scope), 'started');
	assert.deepEqual(calls.options, { receiverApplicationId: 'CC1AD845', autoJoinPolicy: 'origin_scoped' });
	const request = calls.request!;
	assert.equal(request.media.contentId, source.url);
	assert.equal(request.media.contentType, 'application/dash+xml');
	assert.equal(request.media.streamType, 'BUFFERED');
	assert.equal(request.media.metadata.title, 'Clip');
	assert.equal(request.currentTime, 42);
	assert.equal(request.autoplay, true);
});

test('a live video has no start time', async () => {
	const { scope, calls } = fakeSdk();
	await castTo(source, { ...meta, live: true }, scope);
	assert.equal(calls.request!.media.streamType, 'LIVE');
	assert.equal(calls.request!.currentTime, undefined);
});

test('a dismissed picker is cancelled, a failed load or a missing SDK unavailable', async () => {
	assert.equal(await castTo(source, meta, fakeSdk({ reject: true }).scope), 'cancelled');
	assert.equal(await castTo(source, meta, fakeSdk({ loadFails: true }).scope), 'unavailable');
	assert.equal(await castTo(source, meta, {} as never), 'unavailable');
});

test('loadSdk resolves true when the SDK calls back, false when the script fails', async () => {
	const scope: any = {};
	const head: any[] = [];
	const doc: any = {
		createElement: () => ({}),
		head: { appendChild: (el: any) => head.push(el) }
	};
	const pending = loadSdk(doc, scope);
	scope.cast = { framework: {} };
	scope.__onGCastApiAvailable(true);
	assert.equal(await pending, true);
	assert.match(head[0].src, /cast_sender\.js\?loadCastFramework=1$/);

	const failing = loadSdk(doc, {} as never);
	head[1].onerror();
	assert.equal(await failing, false);
});

test('the sender runs in Chrome only, not in the app or other engines', () => {
	const chrome = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36';
	assert.equal(senderSupported(chrome, false), true);
	assert.equal(senderSupported(chrome, true), false);
	assert.equal(senderSupported(chrome + ' Edg/140', false), false);
	assert.equal(senderSupported('Mozilla/5.0 Firefox/140.0', false), false);
});
