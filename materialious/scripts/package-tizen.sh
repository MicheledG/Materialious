#!/usr/bin/env bash
# Packs the Tizen build into a .wgt for a Samsung TV.
#
#   TIZEN_PROFILE=<certificate profile> npm run package:tizen
#
# The profile is one made with the Tizen Studio certificate manager (`tizen
# certificate`); the package is signed with it. Needs `npm run build:tizen` first.
#
# The remote's media keys and the red button are registered by the app itself at
# run time (src/lib/tizen/keys.ts); a .wgt has no other way to ask for them.
set -euo pipefail

cd "$(dirname "$0")/.."

: "${TIZEN_PROFILE:?set TIZEN_PROFILE to the name of a Tizen signing profile (tizen certificate --name <profile>)}"

if ! command -v tizen >/dev/null 2>&1; then
	echo "tizen: not found. Install the Tizen Studio CLI (see docs/FORK.md, \"Tizen TV\")." >&2
	exit 1
fi

if [ ! -f build-tizen/index.html ]; then
	echo "build-tizen/index.html is missing: run npm run build:tizen first." >&2
	exit 1
fi

STAGING="tizen/package"
rm -rf "$STAGING"
mkdir -p "$STAGING"
cp tizen/config.xml tizen/icon.png "$STAGING/"
mkdir -p "$STAGING/res/www"
cp -R build-tizen/. "$STAGING/res/www/"

tizen package --type wgt --sign "$TIZEN_PROFILE" -- "$STAGING"

echo "Package: $(ls tizen/package/*.wgt)"
