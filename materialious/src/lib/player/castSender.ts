import type { CastableSource } from './cast';

// The Google Cast sender SDK (Chrome): asks the browser's Cast picker for a
// device, then has the default media receiver play a ticketed manifest. The
// script is fetched only when somebody taps Cast, never with the page.

const SDK_URL = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';
const LOAD_TIMEOUT_MS = 8000;

export interface CastMeta {
	title: string;
	subtitle: string;
	poster?: string;
	/** Seconds into the video the receiver starts at. */
	startTime: number;
	live: boolean;
}

export type CastOutcome = 'started' | 'cancelled' | 'unavailable';

/** The slice of the sender SDK this module uses, so a test can stand one in. */
interface SdkGlobals {
	cast?: {
		framework?: {
			CastContext: { getInstance(): CastContextLike };
		};
	};
	chrome?: {
		cast?: {
			AutoJoinPolicy: { ORIGIN_SCOPED: string };
			media: {
				DEFAULT_MEDIA_RECEIVER_APP_ID: string;
				StreamType: { BUFFERED: string; LIVE: string };
				MediaInfo: new (url: string, mime: string) => Record<string, unknown>;
				GenericMediaMetadata: new () => Record<string, unknown>;
				LoadRequest: new (info: unknown) => Record<string, unknown>;
			};
			Image: new (url: string) => unknown;
		};
	};
}

interface CastSessionLike {
	loadMedia(request: unknown): Promise<unknown>;
}

interface CastContextLike {
	setOptions(options: unknown): void;
	requestSession(): Promise<unknown>;
	getCurrentSession(): CastSessionLike | null;
}

/** Chrome on a desktop or Android browser: the only place the SDK runs. */
export function senderSupported(
	userAgent: string,
	nativeApp: boolean
): boolean {
	return !nativeApp && /Chrome\//.test(userAgent) && !/Edg\/|OPR\/|Android.*; wv\)/.test(userAgent);
}

/** Loads the SDK script; true once `cast.framework` is there. */
export function loadSdk(
	doc: Document = document,
	scope: SdkGlobals & { __onGCastApiAvailable?: (available: boolean) => void } = globalThis as never
): Promise<boolean> {
	if (scope.cast && scope.cast.framework) return Promise.resolve(true);
	return new Promise((resolve) => {
		const timer = setTimeout(() => resolve(false), LOAD_TIMEOUT_MS);
		scope.__onGCastApiAvailable = (available) => {
			clearTimeout(timer);
			resolve(available && Boolean(scope.cast && scope.cast.framework));
		};
		const script = doc.createElement('script');
		script.src = SDK_URL;
		script.async = true;
		script.onerror = () => {
			clearTimeout(timer);
			resolve(false);
		};
		doc.head.appendChild(script);
	});
}

/**
 * Picks a device and plays `source` on it. 'cancelled' when the picker was
 * dismissed (or the session ended at once), 'unavailable' when the SDK or the
 * default receiver cannot be had.
 */
export async function castTo(
	source: CastableSource,
	meta: CastMeta,
	scope: SdkGlobals = globalThis as never
): Promise<CastOutcome> {
	const framework = scope.cast && scope.cast.framework;
	const api = scope.chrome && scope.chrome.cast;
	if (!framework || !api) return 'unavailable';

	const context = framework.CastContext.getInstance();
	context.setOptions({
		receiverApplicationId: api.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
		autoJoinPolicy: api.AutoJoinPolicy.ORIGIN_SCOPED
	});

	try {
		await context.requestSession();
	} catch {
		// The SDK rejects with an error code string when the picker is dismissed.
		return 'cancelled';
	}
	const session = context.getCurrentSession();
	if (!session) return 'cancelled';

	const info = new api.media.MediaInfo(source.url, source.mimeType);
	info.streamType = meta.live ? api.media.StreamType.LIVE : api.media.StreamType.BUFFERED;
	const metadata = new api.media.GenericMediaMetadata();
	metadata.title = meta.title;
	metadata.subtitle = meta.subtitle;
	if (meta.poster) metadata.images = [new api.Image(meta.poster)];
	info.metadata = metadata;

	const request = new api.media.LoadRequest(info);
	request.autoplay = true;
	if (!meta.live && meta.startTime > 0) request.currentTime = meta.startTime;
	try {
		await session.loadMedia(request);
	} catch {
		return 'unavailable';
	}
	return 'started';
}
