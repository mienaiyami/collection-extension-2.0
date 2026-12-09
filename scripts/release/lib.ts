import fs from "node:fs";
import path from "node:path";

/** Chrome Web Store API v2 root; v1.1 stopped being supported on 2026-10-15. */
export const CHROME_API = "https://chromewebstore.googleapis.com";
export const CHROME_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const EDGE_API = "https://api.addons.microsoftedge.microsoft.com";

/*
 * Polls cover only the stores' short async steps (package processing, Edge submission
 * validation), never store review, which takes hours to days and is not awaited.
 * The ceiling is POLL_INTERVAL_MS x POLL_MAX_ATTEMPTS; raise the cap if those steps slow down.
 */
const POLL_INTERVAL_MS = 5000;
const POLL_MAX_ATTEMPTS = 60;

export const CHROME_ENV_KEYS = [
    "CHROME_CLIENT_ID",
    "CHROME_CLIENT_SECRET",
    "CHROME_REFRESH_TOKEN",
    "CHROME_PUBLISHER_ID",
    "CHROME_EXTENSION_ID",
] as const;

export const FIREFOX_ENV_KEYS = ["AMO_JWT_ISSUER", "AMO_JWT_SECRET"] as const;

export const EDGE_ENV_KEYS = ["EDGE_CLIENT_ID", "EDGE_API_KEY", "EDGE_PRODUCT_ID"] as const;

export type ReleaseDeps = {
    env: NodeJS.ProcessEnv;
    version: string;
    cwd: string;
    fetch: typeof fetch;
    /** Wait between store status polls (inject no-op sleep in tests). */
    sleep: (ms: number) => Promise<void>;
    log: (...args: string[]) => void;
    tagAndPush: () => Promise<void>;
    buildFirefoxDist: () => Promise<void>;
    signFirefoxAddon: () => Promise<void>;
};

type EdgeOperation = {
    status: "InProgress" | "Succeeded" | "Failed";
    message?: string | null;
    errorCode?: string | null;
    errors?: unknown;
};

export type ReleaseSkips = {
    chrome: boolean;
    edge: boolean;
    firefox: boolean;
    tag: boolean;
};

/*
 * -c Chrome, -e Edge, -f Firefox, -t the version tag.
 * A skipped Firefox store skips its build. The Chromium zip is skipped when
 * neither Chrome nor a configured Edge upload needs it.
 */
const SKIP_FLAGS: Record<string, keyof ReleaseSkips> = {
    "-c": "chrome",
    "-e": "edge",
    "-f": "firefox",
    "-t": "tag",
};

/**
 * Which release steps to omit. See {@link SKIP_FLAGS}.
 *
 * @throws {Error} When an argument is not one of those flags
 */
export const parseReleaseSkips = (argv: string[]): ReleaseSkips => {
    const skips: ReleaseSkips = { chrome: false, edge: false, firefox: false, tag: false };
    for (const arg of argv) {
        const key = SKIP_FLAGS[arg];
        if (!key) throw new Error(`Unknown release flag: ${arg}`);
        skips[key] = true;
    }
    return skips;
};

export const hasEdgeCredentials = (env: NodeJS.ProcessEnv): boolean =>
    EDGE_ENV_KEYS.every((key) => Boolean(env[key]));

/**
 * Chrome and Edge upload the Chromium zip. Firefox uses its own build.
 * Edge without credentials is already omitted, so it does not need a zip.
 */
export const needsChromiumZip = (skips: ReleaseSkips, env: NodeJS.ProcessEnv): boolean =>
    !skips.chrome || (!skips.edge && hasEdgeCredentials(env));

/**
 * @throws {Error} When a store that will be submitted is missing its credentials
 */
export const assertReleaseEnv = (
    env: NodeJS.ProcessEnv,
    skips: ReleaseSkips = { chrome: false, edge: false, firefox: false, tag: false }
): void => {
    if (!skips.chrome) {
        const missingChrome = CHROME_ENV_KEYS.filter((key) => !env[key]);
        if (missingChrome.length > 0) {
            throw new Error(`Missing Chrome env variables: ${missingChrome.join(", ")}`);
        }
    }
    if (!skips.firefox) {
        const missingFirefox = FIREFOX_ENV_KEYS.filter((key) => !env[key]);
        if (missingFirefox.length > 0) {
            throw new Error(`Missing Firefox env variables: ${missingFirefox.join(", ")}`);
        }
    }
};

const readBuildZip = (deps: ReleaseDeps) =>
    fs.readFileSync(path.join(deps.cwd, "build.zip")) as BodyInit;

/** @throws {Error} When the response is not 2xx, with the store's error body */
const readOkJson = async <T>(response: Response, label: string): Promise<T> => {
    if (!response.ok) {
        throw new Error(`${label} failed (${response.status}): ${await response.text()}`);
    }
    return (await response.json()) as T;
};

/**
 * Calls `isDone` until it returns true, sleeping before each attempt.
 * `isDone` throws to stop early when the store reports a failure.
 *
 * @throws {Error} When the attempt cap is reached
 */
const pollUntilDone = async (
    deps: ReleaseDeps,
    label: string,
    isDone: () => Promise<boolean>
): Promise<void> => {
    for (let attempt = 1; attempt <= POLL_MAX_ATTEMPTS; attempt++) {
        await deps.sleep(POLL_INTERVAL_MS);
        if (await isDone()) return;
        deps.log(`${label} in progress (${attempt}/${POLL_MAX_ATTEMPTS})...`);
    }
    throw new Error(`${label} timed out`);
};

/**
 * Uploads `build.zip`, waits for package processing, then submits for review and
 * returns without waiting for the review itself. Submitting before processing
 * finishes would submit the previous draft.
 *
 * https://developer.chrome.com/docs/webstore/using-api
 */
export const publishChromeExtension = async (deps: ReleaseDeps): Promise<void> => {
    deps.log("Submitting Chrome extension...");
    const token = await readOkJson<{ access_token?: string }>(
        await deps.fetch(CHROME_TOKEN_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                client_id: deps.env.CHROME_CLIENT_ID,
                client_secret: deps.env.CHROME_CLIENT_SECRET,
                refresh_token: deps.env.CHROME_REFRESH_TOKEN,
                grant_type: "refresh_token",
            }),
        }),
        "Chrome token request"
    );
    if (!token.access_token) {
        throw new Error("Chrome access token not found in response");
    }

    const headers = { Authorization: `Bearer ${token.access_token}` };
    const itemPath = `publishers/${deps.env.CHROME_PUBLISHER_ID}/items/${deps.env.CHROME_EXTENSION_ID}`;

    const upload = await readOkJson<{ uploadState?: string }>(
        await deps.fetch(`${CHROME_API}/upload/v2/${itemPath}:upload`, {
            method: "POST",
            headers,
            body: readBuildZip(deps),
        }),
        "Chrome upload"
    );
    if (upload.uploadState === "IN_PROGRESS") {
        await pollUntilDone(deps, "Chrome upload", async () => {
            const status = await readOkJson<{ lastAsyncUploadState?: string }>(
                await deps.fetch(`${CHROME_API}/v2/${itemPath}:fetchStatus`, { headers }),
                "Chrome upload status"
            );
            if (status.lastAsyncUploadState === "FAILED") {
                throw new Error("Chrome upload failed during processing");
            }
            return status.lastAsyncUploadState === "SUCCEEDED";
        });
    } else if (upload.uploadState !== "SUCCEEDED") {
        throw new Error(`Chrome upload failed: ${JSON.stringify(upload)}`);
    }

    const publish = await readOkJson<{
        state?: string;
        warningInfo?: { warnings?: { reason: string; description: string }[] };
    }>(
        await deps.fetch(`${CHROME_API}/v2/${itemPath}:publish`, {
            method: "POST",
            headers: { ...headers, "Content-Type": "application/json" },
            body: "{}",
        }),
        "Chrome publish"
    );
    for (const warning of publish.warningInfo?.warnings ?? []) {
        deps.log(`Chrome warning: ${warning.reason} - ${warning.description}`);
    }
    deps.log(
        `Chrome extension submitted for review (state: ${publish.state ?? "unknown"}); goes live after store review.`
    );
};

/** Reads the operation id the Edge API returns in the `Location` header of a 202. */
const acceptedEdgeOperationId = async (response: Response, label: string): Promise<string> => {
    if (response.status !== 202) {
        throw new Error(`${label} failed (${response.status}): ${await response.text()}`);
    }
    const operationId = response.headers.get("Location")?.trim().split("/").at(-1);
    if (!operationId) throw new Error(`${label}: missing operation id`);
    return operationId;
};

/** @throws {Error} When the Edge operation reports `Failed` or never finishes */
const pollEdgeOperation = (
    deps: ReleaseDeps,
    label: string,
    url: string,
    headers: Record<string, string>
): Promise<void> =>
    pollUntilDone(deps, label, async () => {
        const operation = await readOkJson<EdgeOperation>(
            await deps.fetch(url, { headers }),
            `${label} status`
        );
        if (operation.status === "Failed") {
            const details = operation.errors ? ` ${JSON.stringify(operation.errors)}` : "";
            throw new Error(
                `${label} failed: ${operation.message ?? operation.errorCode ?? "unknown"}${details}`
            );
        }
        return operation.status === "Succeeded";
    });

/**
 * Uploads `build.zip` to the Edge draft, then submits it for review. Both API calls
 * return an operation that finishes asynchronously; manifest validation errors only
 * surface in the publish operation status, so both are polled. A succeeded publish
 * operation means the submission entered review, not that it is live; review is not awaited.
 * Skipped when the Edge credentials are not configured.
 *
 * https://learn.microsoft.com/en-us/microsoft-edge/extensions/update/api/using-addons-api
 */
export const publishEdgeExtension = async (deps: ReleaseDeps): Promise<void> => {
    if (!hasEdgeCredentials(deps.env)) {
        deps.log("Skipping Edge (set EDGE_CLIENT_ID, EDGE_API_KEY, EDGE_PRODUCT_ID to enable).");
        return;
    }

    deps.log("Submitting Edge extension...");
    const productUrl = `${EDGE_API}/v1/products/${deps.env.EDGE_PRODUCT_ID}`;
    const headers = {
        Authorization: `ApiKey ${deps.env.EDGE_API_KEY}`,
        "X-ClientID": deps.env.EDGE_CLIENT_ID as string,
    };

    const uploadOperationId = await acceptedEdgeOperationId(
        await deps.fetch(`${productUrl}/submissions/draft/package`, {
            method: "POST",
            headers: { ...headers, "Content-Type": "application/zip" },
            body: readBuildZip(deps),
        }),
        "Edge upload"
    );
    await pollEdgeOperation(
        deps,
        "Edge upload",
        `${productUrl}/submissions/draft/package/operations/${uploadOperationId}`,
        headers
    );

    const publishOperationId = await acceptedEdgeOperationId(
        await deps.fetch(`${productUrl}/submissions`, {
            method: "POST",
            headers: { ...headers, "Content-Type": "application/json" },
            body: JSON.stringify({
                notes: deps.env.EDGE_PUBLISH_NOTES ?? `Release v${deps.version}`,
            }),
        }),
        "Edge publish"
    );
    await pollEdgeOperation(
        deps,
        "Edge publish",
        `${productUrl}/submissions/operations/${publishOperationId}`,
        headers
    );

    deps.log("Edge extension submitted for review; goes live after store review.");
};

/**
 * Tags the version, then submits to every store that {@link ReleaseSkips} leaves on.
 * A skipped Firefox store does not run its build or sign step. Finishes once each
 * selected store has accepted the submission; store review happens afterwards.
 * Stores are independent: Chrome and Edge read `build.zip` while Firefox rebuilds
 * `dist/`, so one store failing must not block or abort the others.
 *
 * @throws {Error} After all stores settle, naming each store that failed
 */
export const runRelease = async (deps: ReleaseDeps & { skips?: ReleaseSkips }): Promise<void> => {
    const skips = deps.skips ?? {
        chrome: false,
        edge: false,
        firefox: false,
        tag: false,
    };
    assertReleaseEnv(deps.env, skips);
    if (skips.tag) deps.log("Skipping tag (-t).");
    else await deps.tagAndPush();

    const stores: [name: string, submit: () => Promise<void>][] = [];
    if (skips.chrome) deps.log("Skipping Chrome (-c).");
    else stores.push(["Chrome", () => publishChromeExtension(deps)]);
    if (skips.edge) deps.log("Skipping Edge (-e).");
    else stores.push(["Edge", () => publishEdgeExtension(deps)]);
    if (skips.firefox) deps.log("Skipping Firefox (-f).");
    else {
        stores.push([
            "Firefox",
            async () => {
                await deps.buildFirefoxDist();
                await deps.signFirefoxAddon();
            },
        ]);
    }
    const results = await Promise.allSettled(stores.map(([, submit]) => submit()));

    deps.log("--------------------");
    const failedStores: string[] = [];
    results.forEach((result, index) => {
        const [name] = stores[index];
        if (result.status === "fulfilled") {
            deps.log(`${name}: submitted for review`);
            return;
        }
        failedStores.push(name);
        const reason =
            result.reason instanceof Error ? result.reason.message : String(result.reason);
        deps.log(`${name}: FAILED - ${reason}`);
    });

    if (failedStores.length > 0) {
        throw new Error(`Release failed for: ${failedStores.join(", ")}`);
    }
};
