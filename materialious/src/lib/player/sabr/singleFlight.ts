/**
 * Wraps an async function so that calls made while one is running share its
 * result instead of starting another. Once it settles, the next call runs
 * afresh.
 */
export function singleFlight<Args extends unknown[]>(
	run: (...args: Args) => Promise<void>
): (...args: Args) => Promise<void> {
	let inFlight: Promise<void> | null = null;
	return (...args: Args) => {
		if (!inFlight) {
			const current = run(...args).finally(() => {
				if (inFlight === current) inFlight = null;
			});
			inFlight = current;
		}
		return inFlight;
	};
}
