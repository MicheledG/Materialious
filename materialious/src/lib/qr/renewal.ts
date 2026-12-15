// Keeps a short-lived code on screen: mints one, waits until it runs out, mints
// the next, with no action from the person looking at it. It pauses while the
// page is hidden (nobody is looking) and resumes on `wake`, and it backs off
// when minting fails instead of hammering the server.
//
// Plain TypeScript with no framework imports, so a TV (Chromium 69) and the
// unit tests run the same code. No optional chaining on purpose.

export interface Renewable {
	/** Epoch milliseconds the minted code stops working. */
	expires: number;
}

export interface RenewalOptions<T extends Renewable> {
	mint: () => Promise<T | null>;
	/** A new code is ready to show. */
	onCode: (minted: T) => void;
	/** A minted code that arrived after `stop`; it was never shown. */
	onDiscard?: (minted: T) => void;
	/** Minting failed; `attempt` counts consecutive failures from 1. */
	onFail?: (attempt: number) => void;
	hidden?: () => boolean;
	now?: () => number;
	/** First retry delay; doubles per failure up to `maxBackoffMs`. */
	baseBackoffMs?: number;
	maxBackoffMs?: number;
	/** Mint this long before the code runs out, so there is no gap on screen. */
	leadMs?: number;
	/** Shortest wait before the next code, whatever the clock says. */
	minLifeMs?: number;
}

export interface Renewal {
	stop: () => void;
	/** The page became visible again. */
	wake: () => void;
	/** Throw the current code away and mint another now. */
	renewNow: () => void;
}

export function startRenewal<T extends Renewable>(options: RenewalOptions<T>): Renewal {
	const now = options.now || Date.now;
	const base = options.baseBackoffMs || 2000;
	const max = options.maxBackoffMs || 60000;
	const lead = options.leadMs || 0;
	const floor = options.minLifeMs || 10000;
	const isHidden = options.hidden || (() => false);

	let timer: ReturnType<typeof setTimeout> | undefined;
	let stopped = false;
	let waiting = false;
	let minting = false;
	let failures = 0;
	let generation = 0;

	function schedule(delay: number) {
		clearTimeout(timer);
		timer = setTimeout(() => void run(), Math.max(0, delay));
	}

	async function run() {
		timer = undefined;
		if (stopped || minting) return;
		if (isHidden()) {
			waiting = true;
			return;
		}
		waiting = false;
		minting = true;
		const mine = ++generation;
		let minted: T | null;
		try {
			minted = await options.mint();
		} catch {
			minted = null;
		}
		if (mine === generation) minting = false;
		if (stopped || mine !== generation) {
			if (minted && options.onDiscard) options.onDiscard(minted);
			return;
		}
		if (!minted) {
			failures += 1;
			if (options.onFail) options.onFail(failures);
			schedule(Math.min(max, base * Math.pow(2, failures - 1)));
			return;
		}
		failures = 0;
		options.onCode(minted);
		// Never sooner than `floor`: a clock far ahead of the server's must not
		// turn into a request per second.
		schedule(Math.max(floor, minted.expires - now() - lead));
	}

	void run();

	return {
		stop() {
			stopped = true;
			clearTimeout(timer);
			timer = undefined;
		},
		wake() {
			if (stopped || !waiting) return;
			void run();
		},
		renewNow() {
			if (stopped) return;
			clearTimeout(timer);
			// A mint already in flight is superseded by the one started here.
			generation += 1;
			minting = false;
			void run();
		}
	};
}

/** Whole seconds left until `expires`, never negative. */
export function secondsLeft(expires: number, now: number): number {
	return Math.max(0, Math.ceil((expires - now) / 1000));
}

/** `4:07` */
export function clock(seconds: number): string {
	const s = Math.max(0, Math.floor(seconds));
	return `${Math.floor(s / 60)}:${s % 60 < 10 ? '0' : ''}${s % 60}`;
}
