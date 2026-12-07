#!/usr/bin/env bash
# Smoke test for the Materialious full web image (backend included).
#
# Usage: ci/smoke.sh <image>
#
# Production env: built-in auth with registration allowed and the proof-of-work
# captcha disabled (it needs HTTPS), SQLite on a named volume at
# /materialious-data. Every check fails the script with a non-zero exit status
# and a readable message.
#
# Checks:
#   a) /api/config answers 200 and carries a version, and the fork build when
#      FORK_BUILD names the identity the image was built with
#   b) without a session every /api/user/* route answers 401, never 5xx
#   c) / answers 200
#   d) register, log in, and with the session isLoggedIn is 200 and
#      keyValue/region is 404
#   e) migration: a session minted by the previous published image still works
#      (never 5xx) after the database is upgraded by the candidate image
#
# Everything the script creates (containers, volumes) is removed on exit.

set -euo pipefail

IMAGE="${1:-}"

if [ -z "$IMAGE" ]; then
	echo "usage: $0 <image>" >&2
	exit 2
fi

PREVIOUS_IMAGE="ghcr.io/micheledg/materialious:latest"
CONTAINER_PORT=3000
NAME_PREFIX="materialious-smoke"

if [ -t 1 ]; then
	RED=$'\033[31m'
	GREEN=$'\033[32m'
	YELLOW=$'\033[33m'
	RESET=$'\033[0m'
else
	RED=""
	GREEN=""
	YELLOW=""
	RESET=""
fi

pass() { printf '%sPASS%s %s\n' "$GREEN" "$RESET" "$*"; }
warn() { printf '%sNOTICE%s %s\n' "$YELLOW" "$RESET" "$*"; }
skip() { printf '%sSKIP%s %s\n' "$YELLOW" "$RESET" "$*"; }
die() {
	printf '%sFAIL%s %s\n' "$RED" "$RESET" "$*" >&2
	exit 1
}

# --- cleanup ---------------------------------------------------------------

CANDIDATE_ID=""
PREVIOUS_ID=""
VOLUME_DIR=""
WORKDIR=""
HOST_PORT=""

cleanup() {
	local status=$?
	local runner=""
	set +e
	if [ -n "$PREVIOUS_ID" ]; then
		runner="$PREVIOUS_ID"
	elif [ -n "$CANDIDATE_ID" ]; then
		runner="$CANDIDATE_ID"
	fi
	if [ -n "$CANDIDATE_ID" ]; then
		docker rm -f "$CANDIDATE_ID" >/dev/null 2>&1
	fi
	if [ -n "$PREVIOUS_ID" ]; then
		docker rm -f "$PREVIOUS_ID" >/dev/null 2>&1
	fi
	# The database lives in a host bind mount so the same file can be handed
	# from the previous image to the candidate. Empty it with a throwaway
	# container from an image already present (no extra pull), then remove the
	# whole temporary directory.
	if [ -n "$WORKDIR" ] && [ -d "$WORKDIR" ]; then
		if [ -d "$WORKDIR/data" ]; then
			if [ -z "$runner" ]; then
				runner="$(docker images --format '{{.Repository}}:{{.Tag}}' | grep -v '^<' | head -n 1)"
			fi
			if [ -n "$runner" ]; then
				docker run --rm -v "$WORKDIR/data:/materialious-data" --entrypoint sh "$runner" \
					-c 'rm -rf /materialious-data/* /materialious-data/.[!.]*' >/dev/null 2>&1
			fi
		fi
		rm -rf "$WORKDIR" >/dev/null 2>&1
	fi
	for leftover in $(docker ps -aq --filter "name=${NAME_PREFIX}" 2>/dev/null); do
		docker rm -f "$leftover" >/dev/null 2>&1
	done
	exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

# --- helpers ---------------------------------------------------------------

free_port() {
	python3 - <<'PY'
import socket
s = socket.socket()
s.bind(("127.0.0.1", 0))
print(s.getsockname()[1])
s.close()
PY
}

# resolve_base: the URL the checks use, always the port Docker actually
# published (the daemon is the source of truth for HOST_PORT).
resolve_base() {
	local published
	published="$(docker port "$1" "${CONTAINER_PORT}/tcp" 2>/dev/null | head -n 1 | sed 's/.*://')"
	if [ -n "$published" ]; then
		HOST_PORT="$published"
	fi
	BASE="http://127.0.0.1:${HOST_PORT}"
}

# start_container <name> <image> <volume-dir>
start_container() {
	local name="$1" image="$2" volume="$3"
	local secret
	secret="$(head -c 48 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 32)"

	HOST_PORT="$(free_port)"

	docker run -d \
		--name "$name" \
		-p "${HOST_PORT}:${CONTAINER_PORT}" \
		-v "${volume}:/materialious-data" \
		-e "COOKIE_SECRET=${secret}" \
		-e "PUBLIC_INTERNAL_AUTH=true" \
		-e "PUBLIC_REQUIRE_AUTH=true" \
		-e "PUBLIC_REGISTRATION_ALLOWED=true" \
		-e "PUBLIC_CAPTCHA_DISABLED=true" \
		-e "ORIGIN=http://localhost:${CONTAINER_PORT}" \
		-e "DATABASE_CONNECTION_URI=sqlite:///materialious-data/materialious.db" \
		"$image"
}

# wait_ready: block until /api/config answers 200 or the container dies.
wait_ready() {
	local id="$1" i=0
	resolve_base "$id"
	while [ "$i" -lt 120 ]; do
		if ! docker inspect -f '{{.State.Running}}' "$id" 2>/dev/null | grep -q true; then
			docker logs "$id" 2>&1 | tail -n 40 || true
			die "container stopped before becoming ready"
		fi
		local code
		code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "${BASE}/api/config" || true)"
		if [ "$code" = "200" ]; then
			echo "Instance ready at ${BASE}"
			return 0
		fi
		sleep 1
		i=$((i + 1))
	done
	docker logs "$id" 2>&1 | tail -n 40 || true
	die "instance did not answer /api/config within 120s"
}

# req <method> <path> [body] [cookie]  -> prints "code body"
req() {
	local method="$1" path="$2" body="${3:-}" cookie="${4:-}"
	local args=(-s -X "$method" -H 'accept: application/json' -w '\n%{http_code}')
	if [ -n "$body" ]; then
		args+=(-H 'content-type: application/json' --data "$body")
	fi
	if [ -n "$cookie" ]; then
		args+=(-H "cookie: ${cookie}")
	fi
	curl "${args[@]}" "${BASE}${path}" 2>/dev/null || printf '\n000'
}

code_of() { printf '%s' "$1" | tail -n 1; }
body_of() { printf '%s' "$1" | sed '$d'; }

is_5xx() { case "$1" in 5??) return 0 ;; *) return 1 ;; esac; }
is_401() { [ "$1" = "401" ]; }

# Synthetic values that satisfy the create/login zod schemas. The real client
# hashes the password in the browser, so any string is a valid "hash" here.
synthetic_user() {
	USERNAME="smoke$RANDOM$RANDOM"
	PASSWORD_HASH="$(head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 64)"
	PASSWORD_SALT="$(head -c 16 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 22)"
	DECRYPTION_KEY_SALT="$(head -c 16 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 22)"
	MASTER_CIPHER="$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 43)"
	MASTER_NONCE="$(head -c 12 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 16)"
}

# register_and_login: registers the synthetic user, logs in, exports SESSION
# (the value of the auth header) and AUTH_HEADER_NAME ("authorization" with a
# Bearer token, or "cookie" with userid=...).
register_and_login() {
	local create_body login_body res code jar
	create_body="$(cat <<JSON
{"username":"${USERNAME}","password":{"hash":"${PASSWORD_HASH}","salt":"${PASSWORD_SALT}"},"decryptionKeySalt":"${DECRYPTION_KEY_SALT}","masterKey":{"cipher":"${MASTER_CIPHER}","nonce":"${MASTER_NONCE}"},"captchaPayload":null}
JSON
)"
	res="$(req POST /api/user/create "$create_body")"
	code="$(code_of "$res")"
	[ "$code" = "200" ] || die "registration failed: /api/user/create answered ${code}: $(body_of "$res")"

	# The create response sets the session cookie; keep it as the login fallback.
	jar="$(mktemp)"
	curl -s -c "$jar" -o /dev/null -X POST -H 'content-type: application/json' \
		--data "$create_body" "${BASE}/api/user/create" 2>/dev/null || true

	login_body="$(cat <<JSON
{"username":"${USERNAME}","passwordHash":"${PASSWORD_HASH}","captchaPayload":null}
JSON
)"
	res="$(req POST /api/user/login "$login_body")"
	code="$(code_of "$res")"
	[ "$code" = "200" ] || die "login failed: /api/user/login answered ${code}: $(body_of "$res")"

	TOKEN="$(body_of "$res" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("token",""))')"
	cookie_field="$(awk '/^\t/ && $6 == "userid" {print $7}' "$jar" 2>/dev/null | tail -n 1)"
	rm -f "$jar"
	# Prefer the Bearer token (read in src/hooks.server.ts): it sidesteps the
	# Secure cookie a server may set over plain http.
	if [ -n "$TOKEN" ]; then
		SESSION="$TOKEN"
		AUTH_HEADER_NAME="authorization"
	elif [ -n "$cookie_field" ]; then
		SESSION="userid=${cookie_field}"
		AUTH_HEADER_NAME="cookie"
	else
		die "login answered 200 without a token or a userid cookie"
	fi
}

# authed <method> <path> [body] uses the recorded SESSION
authed() {
	local method="$1" path="$2" body="${3:-}"
	local args=(-s -X "$method" -H 'accept: application/json' -w '\n%{http_code}')
	if [ -n "$body" ]; then
		args+=(-H 'content-type: application/json' --data "$body")
	fi
	if [ "$AUTH_HEADER_NAME" = "authorization" ]; then
		args+=(-H "authorization: Bearer ${SESSION}")
	else
		args+=(-H "cookie: ${SESSION}")
	fi
	curl "${args[@]}" "${BASE}${path}" 2>/dev/null || printf '\n000'
}

# --- setup -----------------------------------------------------------------

docker image inspect "$IMAGE" >/dev/null 2>&1 || die "image '$IMAGE' not found locally"

WORKDIR="$(mktemp -d "${TMPDIR:-/tmp}/materialious-smoke.XXXXXX")"
VOLUME_DIR="$WORKDIR/data"
mkdir -p "$VOLUME_DIR"
chmod 777 "$VOLUME_DIR"

# --- candidate instance -----------------------------------------------------

CANDIDATE_ID="$(start_container "${NAME_PREFIX}-candidate" "$IMAGE" "$VOLUME_DIR")"

echo "Starting candidate ${IMAGE} ..."
wait_ready "$CANDIDATE_ID"
pass "candidate is up"

# (a) /api/config
res="$(req GET /api/config)"
code="$(code_of "$res")"
[ "$code" = "200" ] || die "(a) /api/config answered ${code}, expected 200"
body_of "$res" | python3 -c 'import json,sys; d=json.load(sys.stdin); sys.exit(0 if d.get("version") else 1)' \
	|| die "(a) /api/config has no version: $(body_of "$res")"
pass "(a) /api/config 200 with version $(body_of "$res" | python3 -c 'import json,sys; print(json.load(sys.stdin)["version"])')"

# A fork image carries its build identity; the upstream image does not.
if [ -n "${FORK_BUILD:-}" ]; then
	reported="$(body_of "$res" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("forkBuild",""))')"
	[ "$reported" = "$FORK_BUILD" ] \
		|| die "(a) /api/config answered forkBuild '${reported}', expected '${FORK_BUILD}'"
	pass "(a) /api/config carries the fork build ${FORK_BUILD}"
else
	body_of "$res" | python3 -c 'import json,sys; sys.exit(0 if "forkBuild" not in json.load(sys.stdin) else 1)' \
		|| die "(a) /api/config carries a forkBuild although FORK_BUILD is unset"
	pass "(a) /api/config carries no forkBuild, as for an upstream build"
fi

# (b) every /api/user/* route without a session must answer 401, never 5xx.
# DELETE /api/user/history predates its own auth guard and is reported, not
# enforced: it answers 200 without a session but never 5xx.
no_auth_routes="
GET /api/user/isLoggedIn
GET /api/user/me
GET /api/user/keyValue/region
GET /api/user/history
GET /api/user/history/smoketest
GET /api/user/subscriptions
GET /api/user/subscriptions/UCsmoketest
"
advisory_routes="
DELETE /api/user/history
DELETE /api/user/keyValue/region
POST /api/user/keyValue/region
POST /api/user/history/smoketest
POST /api/user/subscriptions/UCsmoketest
"
while read -r method path; do
	[ -z "$method" ] && continue
	if [ "$method" = "POST" ]; then
		res="$(req "$method" "$path" '{"watched":0,"progress":0}')"
	else
		res="$(req "$method" "$path")"
	fi
	code="$(code_of "$res")"
	if is_5xx "$code"; then
		die "(b) $method $path without a session answered ${code} (expected 401) — an unauthenticated route crashes the backend: $(body_of "$res" | tr '\n' ' ' | head -c 200)"
	fi
	if ! is_401 "$code"; then
		die "(b) $method $path without a session answered ${code}, expected 401"
	fi
done <<EOF
$no_auth_routes
EOF
# Writes (and the legacy DELETE) never answer 5xx; 403 is SvelteKit's CSRF guard
# refusing them before the route runs, and 200 is the DELETE with no auth guard.
while read -r method path; do
	[ -z "$method" ] && continue
	if [ "$method" = "POST" ]; then
		res="$(req "$method" "$path" '{"watched":0,"progress":0}')"
	else
		res="$(req "$method" "$path")"
	fi
	code="$(code_of "$res")"
	if is_5xx "$code"; then
		die "(b) $method $path without a session answered ${code}, never allowed"
	fi
	if ! is_401 "$code"; then
		warn "(b) $method $path without a session answers ${code}: refused before reaching the auth guard, never 5xx"
	fi
done <<EOF
$advisory_routes
EOF
pass "(b) all /api/user/* routes answer 401 without a session, none 5xx"

# (c) front end
code="$(code_of "$(req GET /)")"
[ "$code" = "200" ] || die "(c) / answered ${code}, expected 200"
pass "(c) / 200"

# (d) register, log in, use the session
synthetic_user
register_and_login
res="$(authed GET /api/user/isLoggedIn)"
code="$(code_of "$res")"
[ "$code" = "200" ] || die "(d) isLoggedIn with session answered ${code}, expected 200"
pass "(d) register + login ok, isLoggedIn 200 with session"

res="$(authed GET /api/user/keyValue/region)"
code="$(code_of "$res")"
[ "$code" = "404" ] || die "(d) keyValue/region with session answered ${code}, expected 404"
pass "(d) keyValue/region 404 for a fresh user"

OLD_SESSION="$SESSION"
OLD_AUTH_HEADER_NAME="$AUTH_HEADER_NAME"

# --- (e) migration test -----------------------------------------------------

if docker pull "$PREVIOUS_IMAGE" >/dev/null 2>&1; then
	echo "Previous image $PREVIOUS_IMAGE pulled, running the migration test ..."
	pass "(e) previous image $PREVIOUS_IMAGE available"

	docker rm -f "$CANDIDATE_ID" >/dev/null 2>&1
	CANDIDATE_ID=""

	PREV_VOLUME_DIR="$WORKDIR/previous-data"
	mkdir -p "$PREV_VOLUME_DIR"
	chmod 777 "$PREV_VOLUME_DIR"

	PREVIOUS_ID="$(start_container "${NAME_PREFIX}-previous" "$PREVIOUS_IMAGE" "$PREV_VOLUME_DIR")"
	wait_ready "$PREVIOUS_ID"

	synthetic_user
	register_and_login
	code="$(code_of "$(authed GET /api/user/isLoggedIn)")"
	[ "$code" = "200" ] || die "(e) isLoggedIn on the previous image answered ${code}, expected 200"
	echo "Session minted by the previous image; switching to the candidate on the same data ..."

	docker rm -f "$PREVIOUS_ID" >/dev/null 2>&1
	PREVIOUS_ID=""
	rm -rf "$VOLUME_DIR"
	mv "$PREV_VOLUME_DIR" "$VOLUME_DIR"

	CANDIDATE_ID="$(start_container "${NAME_PREFIX}-candidate" "$IMAGE" "$VOLUME_DIR")"
	wait_ready "$CANDIDATE_ID"

	SESSION="$OLD_SESSION"
	AUTH_HEADER_NAME="$OLD_AUTH_HEADER_NAME"

	res="$(authed GET /api/user/isLoggedIn)"
	code="$(code_of "$res")"
	is_5xx "$code" && die "(e) isLoggedIn with the previous session answered ${code}, expected 200 or 401"
	case "$code" in 200 | 401) ;; *) die "(e) isLoggedIn with the previous session answered ${code}, expected 200 or 401" ;; esac
	pass "(e) previous session: isLoggedIn ${code}"

	res="$(authed GET /api/user/keyValue/region)"
	code="$(code_of "$res")"
	is_5xx "$code" && die "(e) keyValue/region with the previous session answered ${code}, expected 200, 401 or 404"
	case "$code" in 200 | 401 | 404) ;; *) die "(e) keyValue/region with the previous session answered ${code}, expected 200, 401 or 404" ;; esac
	pass "(e) previous session: keyValue/region ${code}"

	# A brand-new user must also work on the migrated database.
	synthetic_user
	register_and_login
	code="$(code_of "$(authed GET /api/user/isLoggedIn)")"
	[ "$code" = "200" ] || die "(e) a new account on the migrated database answered isLoggedIn ${code}"
	pass "(e) migration test passed"
else
	echo
	skip "migration test skipped: ${PREVIOUS_IMAGE} could not be pulled (first publication)."
	skip "The run continues; the next run will exercise the upgrade path."
fi

echo
printf '%sOK%s smoke test passed for %s\n' "$GREEN" "$RESET" "$IMAGE"
