import vm from 'node:vm';
import { JsAnalyzer, JsExtractor, JsMatchers, Utils } from 'youtubei.js';

// Solves YouTube's `n` throttling challenge on the server, for clients that
// cannot run the player script themselves (the native Android app). It uses the
// same analysis YouTube.js runs in the web client: the player script is parsed,
// the `n` function and what it needs are extracted, and the result is evaluated.
// The extracted script is YouTube's code, so it runs in a fresh `vm` context with
// no access to the process, and with a time limit.

const PLAYER_ID = /^[0-9a-f]{8}$/;
const NSIG_FUNCTION = 'nsigFunction';
const EVAL_TIMEOUT_MS = 5_000;
// The player script is about 2.7 MB; far above a few MB is not a player script.
const MAX_PLAYER_BYTES = 12 * 1024 * 1024;

export class NsigError extends Error {
	constructor(
		readonly code: 'invalid_player_id' | 'player_fetch' | 'extract' | 'evaluate',
		message: string,
		options?: { cause?: unknown }
	) {
		super(message, options);
		this.name = 'NsigError';
	}
}

export type NsigScript = { output: string; signatureTimestamp: number | null };

export function isPlayerId(value: unknown): value is string {
	return typeof value === 'string' && PLAYER_ID.test(value);
}

export function playerScriptUrl(playerId: string): string {
	return `https://www.youtube.com/s/player/${playerId}/player_es6.vflset/en_US/base.js`;
}

/** Extracts the `n` function and its dependencies from a player script. */
export function buildNsigScript(playerJs: string): NsigScript {
	try {
		const analyzer = new JsAnalyzer(playerJs, {
			extractions: [{ friendlyName: NSIG_FUNCTION, match: JsMatchers.nsigMatcher }]
		});
		const built = new JsExtractor(analyzer).buildScript({
			disallowSideEffectInitializers: true,
			exportRawValues: true
		});
		if (!built.exported.includes(NSIG_FUNCTION)) {
			throw new Error('n function not found in the player script');
		}
		// The timestamp the player request needs; the native client then never downloads the script.
		const timestamp = /signatureTimestamp:(\d+)/.exec(playerJs)?.[1];
		return { output: built.output, signatureTimestamp: timestamp ? Number(timestamp) : null };
	} catch (cause) {
		throw new NsigError('extract', 'Could not extract the n function', { cause });
	}
}

/** Runs the extracted script for each value; one failure does not hide the others. */
export function solveWithScript(
	script: NsigScript,
	values: string[],
	timeoutMs = EVAL_TIMEOUT_MS
): Record<string, string> {
	const solved: Record<string, string> = {};
	for (const value of new Set(values)) {
		const source = `(function(){\n${script.output}\n${Utils.getNsigProcessorFn(value, '', '')}\n})()`;
		let result: unknown;
		try {
			result = vm.runInNewContext(
				source,
				{ URL, URLSearchParams, TextEncoder, TextDecoder },
				{ timeout: timeoutMs }
			);
		} catch (cause) {
			throw new NsigError('evaluate', 'Could not evaluate the n function', { cause });
		}
		const n = (result as { n?: unknown } | null)?.n;
		if (typeof n !== 'string' || n.length === 0) {
			throw new NsigError('evaluate', 'The n function returned no value');
		}
		solved[value] = n;
	}
	return solved;
}

export type NsigServiceOptions = {
	fetch?: typeof fetch;
	/** Player scripts kept in memory, newest last. */
	maxPlayers?: number;
};

/** Fetches player scripts, extracts their `n` function once, and solves values. */
export class NsigService {
	private readonly fetchImpl: typeof fetch;
	private readonly maxPlayers: number;
	private readonly scripts = new Map<string, Promise<NsigScript>>();

	constructor(options: NsigServiceOptions = {}) {
		this.fetchImpl = options.fetch ?? fetch;
		this.maxPlayers = options.maxPlayers ?? 3;
	}

	private async load(playerId: string): Promise<NsigScript> {
		let response: Response;
		try {
			response = await this.fetchImpl(playerScriptUrl(playerId));
		} catch (cause) {
			throw new NsigError('player_fetch', 'Could not fetch the player script', { cause });
		}
		if (!response.ok) {
			throw new NsigError('player_fetch', `Player script answered ${response.status}`);
		}
		const text = await response.text();
		if (text.length > MAX_PLAYER_BYTES) {
			throw new NsigError('player_fetch', 'Player script is too large');
		}
		return buildNsigScript(text);
	}

	script(playerId: string): Promise<NsigScript> {
		if (!isPlayerId(playerId)) {
			return Promise.reject(new NsigError('invalid_player_id', 'Invalid player id'));
		}
		let script = this.scripts.get(playerId);
		if (!script) {
			script = this.load(playerId);
			// A failed load must not be cached.
			script.catch(() => this.scripts.delete(playerId));
			this.scripts.set(playerId, script);
			while (this.scripts.size > this.maxPlayers) {
				this.scripts.delete(this.scripts.keys().next().value as string);
			}
		}
		return script;
	}

	async solve(playerId: string, values: string[]): Promise<Record<string, string>> {
		return solveWithScript(await this.script(playerId), values);
	}
}

export const MAX_NSIG_VALUES = 16;
const N_VALUE = /^[A-Za-z0-9_-]{1,64}$/;

export type NsigAnswer = { status: number; body: { solved: Record<string, string>; signatureTimestamp: number | null } | { error: string } };

/** Validates a `{playerId, n: string[]}` body (n may be empty: only the timestamp is wanted) and answers it; no HTTP framework needed. */
export async function answerNsigRequest(body: unknown, service: NsigService): Promise<NsigAnswer> {
	const { playerId, n } = (body ?? {}) as { playerId?: unknown; n?: unknown };
	if (!isPlayerId(playerId)) return { status: 400, body: { error: 'Invalid player id' } };
	if (
		!Array.isArray(n) ||
		n.length > MAX_NSIG_VALUES ||
		!n.every((value) => typeof value === 'string' && N_VALUE.test(value))
	) {
		return { status: 400, body: { error: 'Invalid n values' } };
	}
	try {
		const script = await service.script(playerId);
		return {
			status: 200,
			body: {
				solved: solveWithScript(script, n as string[]),
				signatureTimestamp: script.signatureTimestamp
			}
		};
	} catch (err) {
		const code = err instanceof NsigError ? err.code : 'evaluate';
		console.error('Failed to solve n:', code, err instanceof Error ? err.message : String(err));
		return { status: code === 'player_fetch' ? 502 : 500, body: { error: code } };
	}
}
