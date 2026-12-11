// The InnerTube clients whose /player answer carries plain stream URLs (no
// PO token, no SABR), tried in order. The list is data: the defaults below
// can be replaced without a release by pointing `PLAIN_CLIENTS_FILE` at a JSON
// file (re-read whenever the file changes) or by setting `PLAIN_CLIENTS_JSON`.
// See docs/PLAYBACK-CLIENTS.md.
//
// Which clients work, and with which versions, is the approach of TubeHaus
// (https://github.com/tubehaus, AGPL-3.0, server/parts/engine.py): VISIONOS
// and the YouTube Studio iPhone client (IOS_PRODUCER) answer with plain URLs
// that play to the end. The values below are what that project sends.
//
// Pure: no SvelteKit imports, unit tested with `node --test`
// (test/plain-clients.test.ts).

export interface PlainClient {
	/** `context.client.clientName`, also the name logged. */
	name: string;
	/** `X-YouTube-Client-Name`. */
	id: number;
	userAgent: string;
	/** The rest of `context.client` (version, device, OS). */
	context: Record<string, string | number | boolean> & { clientVersion: string };
}

export const DEFAULT_PLAIN_CLIENTS: PlainClient[] = [
	{
		name: 'VISIONOS',
		id: 101,
		userAgent:
			'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
		context: {
			clientVersion: '1.02',
			deviceMake: 'Apple',
			deviceModel: 'RealityDevice17,1',
			osName: 'visionOS',
			osVersion: '26.5.23O471'
		}
	},
	{
		name: 'IOS_PRODUCER',
		id: 92,
		userAgent:
			'com.google.ios.youtubeproducer/0.147.945 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
		context: {
			clientVersion: '0.147.945',
			deviceMake: 'Apple',
			deviceModel: 'iPhone16,2',
			osName: 'iPhone',
			osVersion: '18.3.2.22D82'
		}
	}
];

export class PlainClientsError extends Error {}

/** A list of clients, checked. Throws `PlainClientsError` naming the entry at fault. */
export function parsePlainClients(raw: unknown): PlainClient[] {
	const list = Array.isArray(raw)
		? raw
		: raw && typeof raw === 'object' && Array.isArray((raw as { clients?: unknown }).clients)
			? (raw as { clients: unknown[] }).clients
			: undefined;
	if (!list) throw new PlainClientsError('Expected an array of clients or {"clients": [...]}');

	const clients: PlainClient[] = [];
	list.forEach((entry, index) => {
		const where = `client #${index + 1}`;
		if (!entry || typeof entry !== 'object') throw new PlainClientsError(`${where} is not an object`);
		const c = entry as Record<string, unknown>;
		if (c.enabled === false) return;
		if (typeof c.name !== 'string' || !c.name) throw new PlainClientsError(`${where} has no name`);
		if (typeof c.id !== 'number' || !Number.isInteger(c.id) || c.id <= 0) {
			throw new PlainClientsError(`${where} (${c.name}) has no numeric id`);
		}
		if (typeof c.userAgent !== 'string' || !c.userAgent) {
			throw new PlainClientsError(`${where} (${c.name}) has no userAgent`);
		}
		const context = c.context as Record<string, unknown> | undefined;
		if (!context || typeof context !== 'object' || typeof context.clientVersion !== 'string') {
			throw new PlainClientsError(`${where} (${c.name}) has no context.clientVersion`);
		}
		for (const [key, value] of Object.entries(context)) {
			if (!['string', 'number', 'boolean'].includes(typeof value)) {
				throw new PlainClientsError(`${where} (${c.name}) context.${key} must be a scalar`);
			}
		}
		clients.push({
			name: c.name,
			id: c.id,
			userAgent: c.userAgent,
			context: context as PlainClient['context']
		});
	});
	if (clients.length === 0) throw new PlainClientsError('The list has no enabled client');
	return clients;
}

export interface PlainClientsSource {
	env: Record<string, string | undefined>;
	/** Reads a file; `mtimeMs` lets the registry skip a file that did not change. */
	readFile(path: string): { text: string; mtimeMs: number };
	log?: (message: string) => void;
}

/**
 * The client list in force: the file named by `PLAIN_CLIENTS_FILE` (re-read
 * when its modification time moves), else `PLAIN_CLIENTS_JSON`, else the
 * defaults. A list that does not parse is logged and the last good one kept,
 * so a typo in the file never takes playback down.
 */
export class PlainClientRegistry {
	private current: PlainClient[] = DEFAULT_PLAIN_CLIENTS;
	private lastMtime = -1;
	private lastInline: string | undefined;

	private readonly source: PlainClientsSource;

	constructor(source: PlainClientsSource) {
		this.source = source;
	}

	get(): PlainClient[] {
		const { env, readFile, log } = this.source;
		try {
			const file = env.PLAIN_CLIENTS_FILE;
			if (file) {
				const { text, mtimeMs } = readFile(file);
				if (mtimeMs !== this.lastMtime) {
					this.lastMtime = mtimeMs;
					this.current = parsePlainClients(JSON.parse(text));
					log?.(`Loaded ${this.current.length} plain clients from ${file}`);
				}
			} else if (env.PLAIN_CLIENTS_JSON) {
				if (env.PLAIN_CLIENTS_JSON !== this.lastInline) {
					this.lastInline = env.PLAIN_CLIENTS_JSON;
					this.current = parsePlainClients(JSON.parse(env.PLAIN_CLIENTS_JSON));
					log?.(`Loaded ${this.current.length} plain clients from PLAIN_CLIENTS_JSON`);
				}
			}
		} catch (error) {
			log?.(
				`Plain client list rejected, keeping the previous one: ${error instanceof Error ? error.message : String(error)}`
			);
		}
		return this.current;
	}
}
