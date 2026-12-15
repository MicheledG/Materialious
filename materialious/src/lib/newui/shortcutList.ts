// The keyboard shortcuts the "?" dialog lists. Pure, so it runs under `node --test`. The rebindable
// ones come from the keybind store, the fixed ones (YouTube's own letters) are written out.
import type { Keybinds } from '#lib/stores/keybinds';

export interface ShortcutRow {
	/** Locale key of the label. */
	label: string;
	/** Alternatives, each a Mousetrap combo such as `shift+n`. */
	keys: string[];
}

export interface ShortcutGroup {
	id: 'playback' | 'seeking' | 'navigation';
	rows: ShortcutRow[];
}

const NAMES: Record<string, string> = {
	space: 'Space',
	enter: 'Enter',
	esc: 'Esc',
	up: '↑',
	down: '↓',
	left: '←',
	right: '→',
	ctrl: 'Ctrl',
	alt: 'Alt',
	shift: 'Shift',
	command: '⌘',
	home: 'Home',
	end: 'End'
};

/** The caps of one combo: `shift+left` is Shift and ←, `k` is K. */
export function keyParts(combo: string): string[] {
	return combo
		.split('+')
		.map((part) => part.trim())
		.filter(Boolean)
		.map((part) => NAMES[part.toLowerCase()] ?? (part.length === 1 ? part.toUpperCase() : part));
}

export function shortcutGroups(binds: Keybinds): ShortcutGroup[] {
	return [
		{
			id: 'playback',
			rows: [
				{ label: 'layout.binds.togglePlay', keys: [binds.togglePlay, 'k'] },
				{ label: 'layout.binds.speedDown', keys: [binds.speedDown, '<'] },
				{ label: 'layout.binds.speedUp', keys: [binds.speedUp, '>'] },
				{ label: 'layout.binds.volumeUp', keys: [binds.volumeUp] },
				{ label: 'layout.binds.volumeDown', keys: [binds.volumeDown] },
				{ label: 'newUi.shortcuts.mute', keys: ['m'] },
				{ label: 'layout.binds.toggleSubtitles', keys: [binds.toggleSubtitles] },
				{ label: 'layout.binds.toggleFullscreen', keys: [binds.toggleFullscreen] },
				{ label: 'newUi.shortcuts.theatre', keys: ['t'] },
				{ label: 'newUi.shortcuts.miniplayer', keys: ['i'] },
				{ label: 'newUi.shortcuts.next', keys: ['shift+n'] },
				{ label: 'newUi.shortcuts.previous', keys: ['shift+p'] }
			]
		},
		{
			id: 'seeking',
			rows: [
				{ label: 'newUi.shortcuts.back10', keys: ['j'] },
				{ label: 'newUi.shortcuts.forward10', keys: ['l'] },
				{ label: 'layout.binds.seekBack', keys: [binds.seekBack] },
				{ label: 'layout.binds.seekForward', keys: [binds.seekForward] },
				{ label: 'newUi.shortcuts.digits', keys: ['0-9'] },
				{ label: 'newUi.shortcuts.start', keys: ['home'] },
				{ label: 'newUi.shortcuts.end', keys: ['end'] },
				{ label: 'layout.binds.chapterBack', keys: [binds.chapterBack] },
				{ label: 'layout.binds.chapterForward', keys: [binds.chapterForward] },
				{ label: 'layout.binds.frameBack', keys: [binds.frameBack] },
				{ label: 'layout.binds.frameForward', keys: [binds.frameForward] }
			]
		},
		{
			id: 'navigation',
			rows: [
				{ label: 'layout.binds.search', keys: [binds.search, '/'] },
				{ label: 'layout.binds.pageBack', keys: [binds.pageBack] },
				{ label: 'layout.binds.pageForward', keys: [binds.pageForward] },
				{ label: 'layout.binds.closePlayer', keys: [binds.closePlayer] },
				{ label: 'newUi.shortcuts.help', keys: ['?'] }
			]
		}
	];
}
