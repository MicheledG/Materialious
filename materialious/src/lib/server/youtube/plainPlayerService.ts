// The plain-player machinery wired to the real world: the process's
// environment, the disk, YouTube. One instance per server process. The logic
// lives in plainPlayer.ts and its neighbours (unit tested); this file only
// connects them. Nothing in here is secret: visitor data identifies an
// anonymous browser session, not an account.
//
// Settings (docs/PLAYBACK-CLIENTS.md):
//   PLAIN_CLIENTS_DISABLE=1       kill switch: every video goes to SABR as before
//   PLAIN_CLIENTS_FILE=<path>     client list override (JSON, re-read on change)
//   PLAIN_CLIENTS_JSON=<json>     the same, inline
//   PLAIN_CLIENTS_STATE_DIR=<dir> where the visitor identity is kept
//   PLAIN_WEB_CLIENT_VERSION      the WEB client version used to ask for an identity

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { WallCooldown, WalledMemo } from '../../youtube/botWall';
import { PlainClientRegistry, type PlainClient } from './plainClients';
import {
	reportCutOff,
	reportWall,
	resolvePlainPlayer,
	type PlainPlayerDeps,
	type PlainPlayerResult,
	type PlayerCallResult
} from './plainPlayer';
import { SabrPreference } from './sabrPreference';
import { VisitorStore } from './visitorStore';

const INNERTUBE = 'https://www.youtube.com/youtubei/v1';
const DEFAULT_WEB_VERSION = '2.20260708.00.00';
const REQUEST_TIMEOUT_MS = 20_000;

function log(message: string): void {
	console.info(`[PlainPlayer] ${message}`);
}

export function plainPlayerEnabled(env: Record<string, string | undefined> = process.env): boolean {
	const off = env.PLAIN_CLIENTS_DISABLE;
	if (off && !['0', 'false', 'no', ''].includes(off.toLowerCase())) return false;
	return env.PLAIN_CLIENTS_ENABLED?.toLowerCase() !== 'false' && env.PLAIN_CLIENTS_ENABLED !== '0';
}

/** Where the visitor identity is kept: an explicit directory, else beside a SQLite database, else the temp dir. */
export function stateDirectory(env: Record<string, string | undefined> = process.env): string {
	if (env.PLAIN_CLIENTS_STATE_DIR) return env.PLAIN_CLIENTS_STATE_DIR;
	const uri = env.DATABASE_CONNECTION_URI ?? '';
	const sqlite = /^sqlite:(?:\/\/)?(.+)$/i.exec(uri);
	if (sqlite && sqlite[1] !== ':memory:') return path.dirname(path.resolve(sqlite[1]));
	return path.join(os.tmpdir(), 'materialious');
}

async function innertube(
	endpoint: string,
	client: Record<string, unknown>,
	clientId: number,
	userAgent: string,
	visitorData: string | undefined,
	body: Record<string, unknown>
): Promise<PlayerCallResult> {
	const context = { ...client, hl: 'en', gl: 'US', userAgent, ...(visitorData ? { visitorData } : {}) };
	const response = await fetch(`${INNERTUBE}/${endpoint}?prettyPrint=false`, {
		method: 'POST',
		redirect: 'follow',
		signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
		headers: {
			'Content-Type': 'application/json',
			'User-Agent': userAgent,
			'X-YouTube-Client-Name': String(clientId),
			'X-YouTube-Client-Version': String(client.clientVersion),
			Origin: 'https://www.youtube.com',
			Referer: 'https://www.youtube.com/',
			...(visitorData ? { 'X-Goog-Visitor-Id': visitorData } : {})
		},
		body: JSON.stringify({ context: { client: context }, ...body })
	});
	let json: unknown;
	try {
		json = await response.json();
	} catch {
		json = undefined;
	}
	return { status: response.status, url: response.url, json };
}

function createDeps(): PlainPlayerDeps {
	const registry = new PlainClientRegistry({
		env: process.env,
		readFile: (file) => ({
			text: fs.readFileSync(file, 'utf8'),
			mtimeMs: fs.statSync(file).mtimeMs
		}),
		log
	});
	const visitorFile = path.join(stateDirectory(), 'youtube-visitor.json');

	const visitor = new VisitorStore({
		storage: {
			read: () => {
				try {
					return JSON.parse(fs.readFileSync(visitorFile, 'utf8'));
				} catch {
					return undefined;
				}
			},
			write: (value) => {
				fs.mkdirSync(path.dirname(visitorFile), { recursive: true });
				fs.writeFileSync(visitorFile, JSON.stringify(value), { mode: 0o600 });
			}
		},
		fetchVisitor: async () => {
			const result = await innertube(
				'visitor_id',
				{
					clientName: 'WEB',
					clientVersion: process.env.PLAIN_WEB_CLIENT_VERSION || DEFAULT_WEB_VERSION
				},
				1,
				'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
				undefined,
				{}
			);
			const data = result.json as { responseContext?: { visitorData?: string } } | undefined;
			return data?.responseContext?.visitorData;
		},
		log
	});

	return {
		enabled: () => plainPlayerEnabled(),
		clients: () => registry.get(),
		visitor,
		cooldown: new WallCooldown(),
		walled: new WalledMemo(),
		sabrPrefer: new SabrPreference(),
		callPlayer: (client: PlainClient, videoId, visitorData) =>
			innertube(
				'player',
				{ clientName: client.name, ...client.context },
				client.id,
				client.userAgent,
				visitorData,
				{ videoId, contentCheckOk: true, racyCheckOk: true }
			),
		log
	};
}

let deps: PlainPlayerDeps | undefined;
const shared = (): PlainPlayerDeps => (deps ??= createDeps());

// One lookup per video at a time: two tabs opening the same video share it.
const inFlight = new Map<string, Promise<PlainPlayerResult>>();

export function lookupPlainPlayer(videoId: string): Promise<PlainPlayerResult> {
	let pending = inFlight.get(videoId);
	if (!pending) {
		pending = resolvePlainPlayer(shared(), videoId).finally(() => inFlight.delete(videoId));
		inFlight.set(videoId, pending);
	}
	return pending;
}

export function noteCutOff(videoId: string): void {
	reportCutOff(shared(), videoId);
}

export function noteWall(videoId: string | undefined): number {
	return reportWall(shared(), videoId);
}

/**
 * Whether optional requests to YouTube (prefetching a video's formats, say)
 * must stay quiet because a wall was met a moment ago. Nothing on the server
 * prefetches today; anything added later asks this first.
 */
export function plainPrefetchPaused(): boolean {
	return shared().cooldown.active();
}
