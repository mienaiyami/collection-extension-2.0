# Release guide

Maintainer notes for shipping a version with `pnpm release` (`scripts/release/`) and the GitHub tag workflow.

## Checklist

1. Update `CHANGELOG.MD` for the new version.
2. Bump `version` in `package.json` and commit.
3. Ensure `.env` has all required keys (see below).
4. Install tools: Node 18+, pnpm, global **`web-ext`** (`npm i -g web-ext`).
5. `pnpm release` builds only the packages the selected stores upload, then asks you to press Enter (any other input aborts).
6. Retry a single store with skip flags, for example `pnpm release -- -f -e -t`. Pass `--` so pnpm forwards the flags.

Skip flags: `-c` Chrome, `-e` Edge, `-f` Firefox, `-t` the version tag. `-f` does not run `pnpm build:firefox`. The Chromium zip is built only when Chrome will upload, or Edge will upload and its credentials are set.

What the release script does:

1. Build `build.zip` when Chrome or Edge will upload it
2. Annotated git tag `v{version}` + `git push --tags`, unless `-t`
3. Then, concurrently (one store failing does not stop the others; failures are listed at the end):
   - Firefox: rebuild `dist/` with `pnpm build:firefox`, then `web-ext sign --approval-timeout=0` (submits without waiting for review)
   - Chrome (API v2): upload `build.zip`, wait for processing, submit for review
   - Edge: upload `build.zip`, wait for processing, submit, wait for validation (skipped unless `EDGE_*` env vars are set)

The waits above cover only package processing and submission validation, which usually take seconds; each is capped at a few minutes. The script never waits for store review. It exits once every store has accepted the submission, and the new version goes live after review (hours for Chrome, up to several business days for Edge).

If one store fails, fix it and re-run with `-c`, `-e`, or `-f` for every store that already accepted this version, plus `-t` when `v{version}` already exists. A store rejects a version it already has.

`build.zip` is Chromium-only (`background.service_worker`). Firefox gets a separate rebuild with `background.scripts` so Edge/Chrome validation stays happy.

Pushing the tag also triggers [`.github/workflows/release.yml`](../.github/workflows/release.yml), which builds and attaches `build.zip` to the GitHub Release.

## Environment variables

Create a root `.env` (never commit it):

| Variable | Used for |
| --- | --- |
| `AMO_JWT_ISSUER` | Firefox AMO API key (JWT issuer) |
| `AMO_JWT_SECRET` | Firefox AMO API key (JWT secret) |
| `CHROME_CLIENT_ID` | Google OAuth client for Web Store API |
| `CHROME_CLIENT_SECRET` | Google OAuth client secret |
| `CHROME_REFRESH_TOKEN` | Long-lived token from OAuth Playground |
| `CHROME_PUBLISHER_ID` | Chrome Web Store publisher id (Developer Dashboard > Publisher > Settings) |
| `CHROME_EXTENSION_ID` | Chrome Web Store item id |
| `EDGE_CLIENT_ID` | *(Optional)* Edge Partner Center Publish API client id |
| `EDGE_API_KEY` | *(Optional)* Edge Publish API key |
| `EDGE_PRODUCT_ID` | *(Optional)* Edge product GUID |

Omit all three `EDGE_*` vars to skip Edge. If set, Edge uses the same `build.zip` as Chrome.

## Firefox (AMO)

### Credentials

1. [Firefox Add-on Developer Hub ÔÇö API credentials](https://addons.mozilla.org/developers/addon/api/key/)  
   Create or regenerate **JWT issuer** + **JWT secret** ÔåÆ `AMO_JWT_ISSUER` / `AMO_JWT_SECRET`.
2. Sign in with the account that owns the listed add-on.

### Docs & tools

- [web-ext sign](https://extensionworkshop.com/documentation/develop/web-ext-command-reference/#web-ext-sign)
- [Signing and distributing your add-on](https://extensionworkshop.com/documentation/publish/signing-and-distributing-your-addon/)
- [AMO developer hub](https://addons.mozilla.org/developers/)
- This product on AMO: [Collections](https://addons.mozilla.org/en-US/firefox/addon/collections/)

### Notes

- Signing runs from `./dist` (unpacked build), not from `build.zip`.
- On Windows, `web-ext` must be on PATH (global install). The release script uses `shell: true` so the `.cmd` shim resolves.
- Exit code `-4058` / ENOENT usually means `web-ext` is not on PATH for Node.

## Chrome Web Store

### Credentials (refresh token)

Follow GoogleÔÇÖs guide end-to-end:

1. **[Use the Chrome Web Store API](https://developer.chrome.com/docs/webstore/using-api)** ÔÇö official setup.
2. [Enable Chrome Web Store API](https://console.cloud.google.com/apis/library/chromewebstore.googleapis.com) on your Google Cloud project.
3. [Credentials](https://console.cloud.google.com/apis/credentials) ÔåÆ Create **OAuth client ID** ÔåÆ type **Web application**.  
   Add authorized redirect URI:  
   `https://developers.google.com/oauthplayground`
4. [OAuth 2.0 Playground](https://developers.google.com/oauthplayground/)  
   - Gear ÔåÆ **Use your own OAuth credentials** ÔåÆ paste client id/secret  
   - Scope: `https://www.googleapis.com/auth/chromewebstore`  
   - Authorize ÔåÆ **Exchange authorization code for tokens**  
   - Copy **Refresh token** ÔåÆ `CHROME_REFRESH_TOKEN`
5. Extension id: [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) ÔåÆ your item ÔåÆ copy id ÔåÆ `CHROME_EXTENSION_ID`  
   Live listing: [Collections on CWS](https://chromewebstore.google.com/detail/collections/kcijpmmfajideceadmcihckmodaiehpm)

Optional helper CLI (same keys): [chrome-webstore-upload-keys](https://github.com/fregante/chrome-webstore-upload-keys)

### Docs

- [Chrome Web Store API reference](https://developer.chrome.com/docs/webstore/api_index)
- [Publish in the Chrome Web Store](https://developer.chrome.com/docs/webstore/publish/)

### Notes

- `invalid_grant` / Bad Request on token refresh ÔåÆ regenerate refresh token (and ensure client id/secret match the same OAuth client).
- Tokens can be revoked if unused for a long time, or if the OAuth client was recreated.
- Upload uses `build.zip` at the repo root.

## GitHub release

- Workflow: [`.github/workflows/release.yml`](../.github/workflows/release.yml) on tag `v*.*.*`
- Releases page: <https://github.com/mienaiyami/collection-extension-2.0/releases>
- Changelog linked from the release body: [CHANGELOG.MD](../CHANGELOG.MD)

## Demo / store assets (optional)

After a feature release, regenerate the changelog walkthrough GIF from `demo/`:

- [demo/README.md](../demo/README.md) ÔÇö tours + ffmpeg GIF promote steps
- Promoted asset: `github/v2.6.0-changelog.gif` (embed in README / CHANGELOG)

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| `sign addon: exited with code -4058` | `web-ext` not found; install globally and retry |
| Firefox sign auth errors | Bad/expired `AMO_JWT_*`; regenerate at AMO API key page |
| Chrome `invalid_grant` | Stale refresh token or mismatched client id/secret; redo OAuth Playground |
| Tag already exists | Version already tagged; bump `package.json` or delete/retag carefully |
| Missing env error at start | Incomplete `.env`; see table above |

## Quick links

| Topic | Link |
| --- | --- |
| Chrome Web Store API (OAuth) | <https://developer.chrome.com/docs/webstore/using-api> |
| OAuth Playground | <https://developers.google.com/oauthplayground> |
| Enable CWS API | <https://console.cloud.google.com/apis/library/chromewebstore.googleapis.com> |
| Google Cloud credentials | <https://console.cloud.google.com/apis/credentials> |
| CWS developer dashboard | <https://chrome.google.com/webstore/devconsole> |
| Firefox AMO API keys | <https://addons.mozilla.org/developers/addon/api/key/> |
| web-ext reference | <https://extensionworkshop.com/documentation/develop/web-ext-command-reference/> |
| Extension Workshop (publish) | <https://extensionworkshop.com/documentation/publish/> |
