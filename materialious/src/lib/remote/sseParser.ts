// Incremental parser for a text/event-stream body, free of browser imports so
// it is unit tested with the plain node runner. Only `data:` lines matter to
// this protocol; comments (`: ping`), `retry:` and `event:` are skipped. Lines
// end in "\n" or "\r\n", which is all this server writes.

export interface SseParser {
	/** Feeds decoded text; returns the data payload of every event it completed. */
	push(chunk: string): string[];
}

export function createSseParser(): SseParser {
	let buffer = '';
	let data: string[] = [];

	return {
		push(chunk: string): string[] {
			buffer += chunk;
			const events: string[] = [];
			let end = buffer.indexOf('\n');
			while (end !== -1) {
				let line = buffer.slice(0, end);
				buffer = buffer.slice(end + 1);
				if (line.charAt(line.length - 1) === '\r') line = line.slice(0, -1);

				if (line === '') {
					if (data.length > 0) events.push(data.join('\n'));
					data = [];
				} else if (line.charAt(0) !== ':') {
					const colon = line.indexOf(':');
					const field = colon === -1 ? line : line.slice(0, colon);
					let value = colon === -1 ? '' : line.slice(colon + 1);
					if (value.charAt(0) === ' ') value = value.slice(1);
					if (field === 'data') data.push(value);
				}
				end = buffer.indexOf('\n');
			}
			return events;
		}
	};
}
