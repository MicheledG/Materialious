// The backend's PoToken route, named once (src/routes/api/poToken/+server.ts).
//
// It is the route that mints playback tokens in a clean server-side
// environment: a backend-served page reaches it on this origin with its
// session cookie, the TV app's `file://` page cross-origin with the session's
// bearer token (the backend answers that origin for this route only,
// src/lib/server/corsPolicy.ts).
//
// No trailing slash: SvelteKit answers `/api/poToken/` with a 308 redirect to
// `/api/poToken`, and a `POST` cannot follow one — on the web it costs a
// round trip, and in the app the redirect cannot be traversed at all.
//
// Pure, so it is unit tested with `node --test` (test/po-token-route.test.ts).

export const PO_TOKEN_ROUTE = '/api/poToken';
