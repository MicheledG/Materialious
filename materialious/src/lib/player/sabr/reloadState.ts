// What a SABR session must forget when the server asks for a player reload.
//
// A reload hands the session a new player response: a new streaming address
// and ustreamer config, which is a new playback as far as the server is
// concerned. googlevideo's SabrStream drops the playback state of the old one
// on a reload (SABR contexts, send policies); its adapter replaces only the
// address and the config, and keeps sending the `playback_cookie` the old
// playback was given. The reference player (LuanRT/yt-sabr-shaka-demo) starts
// a reloaded playback with no cookie; a cookie from the old one is what a
// `sabr.media_serving_enforcement_id_error` answer would be about.
//
// Pure, so it is unit tested with `node --test` (test/sabr-reload-state.test.ts).

/** The adapter's playback state that belongs to one player response. */
export interface SabrPlaybackState {
	lastPlaybackCookie?: unknown;
	sabrContexts?: { clear(): void };
	activeSabrContextTypes?: { clear(): void };
}

export function resetSabrPlaybackState(adapter: unknown): void {
	const state = adapter as SabrPlaybackState;
	state.lastPlaybackCookie = undefined;
	state.sabrContexts?.clear();
	state.activeSabrContextTypes?.clear();
}
