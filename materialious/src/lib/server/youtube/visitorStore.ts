// The visitor identity every plain-client request carries, as a browser's
// cookie would. YouTube's bot wall is tied to it, so it is kept across
// restarts for a week and replaced only when every client is walled, at most
// twice in six hours (a walled network must not loop). Policy from TubeHaus
// (https://github.com/tubehaus, AGPL-3.0, server/parts/engine.py `eng_visitor`
// and `eng_reroll`).
//
// Pure: storage, clock and the fetch of a new identity are arguments, unit
// tested with `node --test` (test/visitor-store.test.ts).

export const VISITOR_MAX_AGE_MS = 7 * 24 * 3600 * 1000;
export const REROLL_WINDOW_MS = 6 * 3600 * 1000;
export const REROLL_LIMIT = 2;

export interface VisitorStorage {
	read(): { visitorData?: string; at?: number } | undefined;
	write(value: { visitorData: string; at: number }): void;
}

export interface VisitorStoreOptions {
	storage: VisitorStorage;
	/** Asks YouTube for a new identity; undefined when it could not. */
	fetchVisitor: () => Promise<string | undefined>;
	now?: () => number;
	log?: (message: string) => void;
}

export class VisitorStore {
	private visitor: string | undefined;
	private pending: Promise<string | undefined> | undefined;
	private rerolls: number[] = [];
	private readonly now: () => number;
	private readonly options: VisitorStoreOptions;

	constructor(options: VisitorStoreOptions) {
		this.options = options;
		this.now = options.now ?? Date.now;
	}

	/** The identity in use: memory, else the saved one under a week old, else a new one. */
	async get(): Promise<string | undefined> {
		if (this.visitor) return this.visitor;
		const saved = this.options.storage.read();
		const age = this.now() - (saved?.at ?? 0);
		if (saved?.visitorData && age >= 0 && age < VISITOR_MAX_AGE_MS) {
			this.visitor = saved.visitorData;
			return this.visitor;
		}
		return this.renew();
	}

	/** A new identity for a walled one. False when two were made in the last six hours or none came. */
	async reroll(): Promise<boolean> {
		const now = this.now();
		this.rerolls = this.rerolls.filter((at) => now - at < REROLL_WINDOW_MS);
		if (this.rerolls.length >= REROLL_LIMIT) {
			this.options.log?.('Visitor reroll refused: limit reached');
			return false;
		}
		const fresh = await this.renew();
		if (!fresh) return false;
		this.rerolls.push(now);
		this.options.log?.('New visitor identity');
		return true;
	}

	private renew(): Promise<string | undefined> {
		// Concurrent lookups share one request.
		this.pending ??= (async () => {
			try {
				const fresh = await this.options.fetchVisitor();
				if (fresh) {
					this.visitor = fresh;
					try {
						this.options.storage.write({ visitorData: fresh, at: this.now() });
					} catch (error) {
						this.options.log?.(
							`Visitor identity not saved: ${error instanceof Error ? error.message : String(error)}`
						);
					}
				}
				return fresh;
			} catch (error) {
				this.options.log?.(
					`Visitor identity request failed: ${error instanceof Error ? error.message : String(error)}`
				);
				return undefined;
			} finally {
				this.pending = undefined;
			}
		})();
		return this.pending;
	}
}
