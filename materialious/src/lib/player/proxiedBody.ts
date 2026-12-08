// A request body a player hands to its fetch, read as bytes.
//
// A library may give a fetch a body as a stream, a JSON string, bytes or a
// blob; a proxy must send the same bytes it was given, so it reads them once
// here and sends them as they are (src/lib/fetchProxy.ts). A request body is
// bytes, not text: a body read as text would be sent re-encoded (UTF-8), and
// a protobuf would not survive it.
export async function readRequestBody(
	body: BodyInit | null | undefined
): Promise<Uint8Array | undefined> {
	if (body === undefined || body === null) return undefined;
	if (body instanceof Uint8Array) return body;
	if (body instanceof ArrayBuffer) return new Uint8Array(body);
	if (typeof body === 'string') return new TextEncoder().encode(body);
	if (body instanceof Blob) return new Uint8Array(await body.arrayBuffer());
	if (body instanceof ReadableStream) return new Uint8Array(await new Response(body).arrayBuffer());
	return undefined;
}
