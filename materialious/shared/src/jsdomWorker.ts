// The process that mints PO tokens for the web server (see jsdomOffThread.ts). It runs
// BotGuard in JSDOM, which is CPU work the server's own event loop cannot afford: while it
// ran, every other request on the server waited.
import { mintPoTokenInJSDOM } from './jsdom.js';

interface MintRequest {
	id: number;
	requestKey: string;
	contentBinding: string;
	forceRefresh: boolean;
}

process.on('message', (message: MintRequest) => {
	const { id, requestKey, contentBinding, forceRefresh } = message;
	mintPoTokenInJSDOM(requestKey, contentBinding, forceRefresh).then(
		(token) => process.send?.({ id, token }),
		(error: unknown) =>
			process.send?.({
				id,
				error: {
					message: error instanceof Error ? error.message : String(error),
					diagnostics:
						error && typeof error === 'object' && 'diagnostics' in error
							? (error as { diagnostics: unknown }).diagnostics
							: undefined
				}
			})
	);
});

// The server is gone: so is the reason to stay.
process.on('disconnect', () => process.exit(0));

process.send?.({ ready: true });
