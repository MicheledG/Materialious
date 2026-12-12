// What a key of a Samsung remote means to the TV interface. Pure, so it runs
// under `node --test`.

export type TvKey =
	| 'up'
	| 'down'
	| 'left'
	| 'right'
	| 'ok'
	| 'back'
	| 'playpause'
	| 'play'
	| 'pause'
	| 'forward'
	| 'rewind'
	| 'stop'
	| 'menu';

type KeyLike = { keyCode?: number; key?: string };

const BY_NAME: Record<string, TvKey> = {
	ArrowUp: 'up',
	ArrowDown: 'down',
	ArrowLeft: 'left',
	ArrowRight: 'right',
	Enter: 'ok',
	Select: 'ok',
	XF86Back: 'back',
	BrowserBack: 'back',
	Escape: 'back',
	Backspace: 'back',
	MediaPlayPause: 'playpause',
	MediaPlay: 'play',
	MediaPause: 'pause',
	MediaStop: 'stop',
	MediaFastForward: 'forward',
	MediaRewind: 'rewind',
	ContextMenu: 'menu'
};

const BY_CODE: Record<number, TvKey> = {
	38: 'up',
	40: 'down',
	37: 'left',
	39: 'right',
	13: 'ok',
	29443: 'ok',
	65376: 'ok',
	10009: 'back',
	27: 'back',
	8: 'back',
	10252: 'playpause',
	415: 'play',
	19: 'pause',
	413: 'stop',
	417: 'forward',
	412: 'rewind',
	93: 'menu',
	457: 'menu',
	10133: 'menu',
	10135: 'menu'
};

/** The TV key of a key event, or none for any other key. */
export function tvKey(event: KeyLike): TvKey | undefined {
	if (event.keyCode !== undefined && BY_CODE[event.keyCode]) return BY_CODE[event.keyCode];
	return event.key ? BY_NAME[event.key] : undefined;
}

/** The key code `@bbc/tv-lrud-spatial` takes for an arrow. */
export const ARROW_CODE: Record<'up' | 'down' | 'left' | 'right', number> = {
	left: 37,
	up: 38,
	right: 39,
	down: 40
};
