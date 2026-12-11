// Telling YouTube's bot wall from a video that is simply unavailable, and
// backing off when it is up.
//
// The detection and the back-off policy follow TubeHaus
// (https://github.com/tubehaus, AGPL-3.0, server/parts/warp.py `yt_blocked`
// and server/parts/engine_video.py): every extra request while an address is
// flagged keeps it flagged, so after a wall nothing optional is asked of
// YouTube for a while, and a video just refused is answered from memory.
//
// Pure: the clock is an argument, unit tested with `node --test`
// (test/bot-wall.test.ts).

export interface PlayabilityLike {
	playabilityStatus?: { status?: string; reason?: string; subreason?: string; messages?: unknown };
}

/**
 * True when YouTube refused as a bot check, not because of the video:
 * LOGIN_REQUIRED that talks about bots or protecting the community, or that
 * gives no reason at all, or any status whose text says "protect our community".
 */
export function isBotWall(data: PlayabilityLike | undefined): boolean {
	const status = data?.playabilityStatus;
	if (!status) return false;
	const text = JSON.stringify(status).toLowerCase();
	if (text.includes('protect our community')) return true;
	if (status.status !== 'LOGIN_REQUIRED') return false;
	return text.includes('bot') || !status.reason;
}

/** True when an address (a redirect target, a response URL) is Google's "sorry" check. */
export function isSorryUrl(url: string | undefined | null): boolean {
	if (!url) return false;
	return /google\.[a-z.]+\/sorry\b/i.test(url) || /\/sorry\/(index|image)/i.test(url);
}

/** True when a response body is the bot-check page. */
export function isBotWallBody(body: string): boolean {
	const text = body.toLowerCase();
	return (
		text.includes('protect our community') ||
		text.includes('not a bot') ||
		text.includes('google.com/sorry')
	);
}

export const COOLDOWN_BASE_SECONDS = 60;
export const COOLDOWN_MAX_SECONDS = 1800;
const COOLDOWN_MAX_EXPONENT = 5;

/**
 * The global pause after a wall: `min(1800, 60 * 2^n)` seconds, n counting the
 * walls in a row. One answer that gets through resets it. While it is active,
 * plain-client lookups and every prefetch stay silent.
 */
export class WallCooldown {
	private until = 0;
	private strikes = 0;

	private readonly now: () => number;

	constructor(now: () => number = Date.now) {
		this.now = now;
	}

	active(): boolean {
		return this.now() < this.until;
	}

	remainingSeconds(): number {
		return Math.max(0, Math.ceil((this.until - this.now()) / 1000));
	}

	/** Records a wall; returns the pause in seconds. */
	trip(): number {
		const seconds = Math.min(
			COOLDOWN_MAX_SECONDS,
			COOLDOWN_BASE_SECONDS * 2 ** Math.min(this.strikes, COOLDOWN_MAX_EXPONENT)
		);
		this.strikes++;
		this.until = Math.max(this.until, this.now() + seconds * 1000);
		return seconds;
	}

	/** An answer got through: the next wall starts again at the base pause. */
	clear(): void {
		this.until = 0;
		this.strikes = 0;
	}
}

export const WALLED_MEMO_MS = 90_000;
const WALLED_MEMO_MAX = 500;

/** Videos just refused: asked again within 90 s they are answered from memory, not from YouTube. */
export class WalledMemo {
	private readonly entries = new Map<string, number>();

	private readonly now: () => number;

	constructor(now: () => number = Date.now) {
		this.now = now;
	}

	has(videoId: string): boolean {
		const at = this.entries.get(videoId);
		if (at === undefined) return false;
		if (this.now() - at >= WALLED_MEMO_MS) {
			this.entries.delete(videoId);
			return false;
		}
		return true;
	}

	add(videoId: string): void {
		if (this.entries.size >= WALLED_MEMO_MAX) this.entries.clear();
		this.entries.set(videoId, this.now());
	}

	delete(videoId: string): void {
		this.entries.delete(videoId);
	}
}
