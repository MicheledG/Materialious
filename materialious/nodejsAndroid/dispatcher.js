// undici dispatchers for all outbound requests (proxy and PoToken fetches),
// honouring the TLS verification setting from the Capacitor bridge.

const { Agent } = require('undici');

// Upstream (e.g. YouTube's connection-allowlist-report-only) can exceed Node's 16 KB default.
const MAX_RESPONSE_HEADER_BYTES = 128 * 1024;

// Node's dual-stack connect gives each address 250 ms before it tries the next
// family. A phone on a slow mobile link or a busy device misses that, every
// attempt is abandoned, and the request fails with an AggregateError that has
// no message. Give each address a realistic time to connect.
const CONNECT_ATTEMPT_TIMEOUT_MS = 2500;

const createAgent = (verifyTls) =>
	new Agent({
		connections: 12,
		maxHeaderSize: MAX_RESPONSE_HEADER_BYTES,
		connect: {
			rejectUnauthorized: verifyTls,
			autoSelectFamily: true,
			autoSelectFamilyAttemptTimeout: CONNECT_ATTEMPT_TIMEOUT_MS
		}
	});

/**
 * Creates the dispatchers. `envAllowsInsecureTls` comes from the native launch
 * configuration for development and can never be turned off at runtime.
 */
function createDispatchers({ envAllowsInsecureTls = false } = {}) {
	let rejectUnauthorized = !envAllowsInsecureTls;
	const secureAgent = createAgent(true);
	let insecureAgent = null;

	return {
		/** The dispatcher for the current TLS verification setting. */
		getDispatcher() {
			if (rejectUnauthorized) return secureAgent;
			insecureAgent ??= createAgent(false);
			return insecureAgent;
		},
		setAllowInsecureTls(isAllowed) {
			rejectUnauthorized = !(isAllowed === true || envAllowsInsecureTls);
		},
		destroy() {
			void secureAgent.destroy();
			void insecureAgent?.destroy();
		}
	};
}

module.exports = { createDispatchers };
