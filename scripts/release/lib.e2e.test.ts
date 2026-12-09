import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
    CHROME_API,
    CHROME_TOKEN_URL,
    EDGE_API,
    type ReleaseDeps,
    type ReleaseSkips,
    assertReleaseEnv,
    hasEdgeCredentials,
    needsChromiumZip,
    parseReleaseSkips,
    publishChromeExtension,
    publishEdgeExtension,
    runRelease,
} from "./lib";

const baseEnv = {
    CHROME_CLIENT_ID: "chrome-client",
    CHROME_CLIENT_SECRET: "chrome-secret",
    CHROME_REFRESH_TOKEN: "chrome-refresh",
    CHROME_PUBLISHER_ID: "pub-id",
    CHROME_EXTENSION_ID: "chrome-ext-id",
    AMO_JWT_ISSUER: "amo-issuer",
    AMO_JWT_SECRET: "amo-secret",
};

const edgeEnv = {
    EDGE_CLIENT_ID: "edge-client",
    EDGE_API_KEY: "edge-key",
    EDGE_PRODUCT_ID: "edge-product",
};

const CHROME_ITEM = "publishers/pub-id/items/chrome-ext-id";
const CHROME_UPLOAD_URL = `${CHROME_API}/upload/v2/${CHROME_ITEM}:upload`;
const CHROME_STATUS_URL = `${CHROME_API}/v2/${CHROME_ITEM}:fetchStatus`;
const CHROME_PUBLISH_URL = `${CHROME_API}/v2/${CHROME_ITEM}:publish`;
const EDGE_PRODUCT = `${EDGE_API}/v1/products/edge-product`;

const jsonResponse = (body: unknown, status = 200, headers = new Headers()) =>
    ({
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
        text: async () => JSON.stringify(body),
        headers,
    }) as Response;

/** Edge answers upload/publish with 202 and the operation id in `Location`. */
const accepted = (operationId: string) =>
    jsonResponse({}, 202, new Headers({ Location: operationId }));

/** Fake Chrome v2 + Edge servers where every call succeeds immediately. */
const happyStores = (url: string): Response => {
    if (url === CHROME_TOKEN_URL) return jsonResponse({ access_token: "tok" });
    if (url === CHROME_UPLOAD_URL) return jsonResponse({ uploadState: "SUCCEEDED" });
    if (url === CHROME_STATUS_URL) return jsonResponse({ lastAsyncUploadState: "SUCCEEDED" });
    if (url === CHROME_PUBLISH_URL) return jsonResponse({ state: "PENDING_REVIEW" });
    if (url === `${EDGE_PRODUCT}/submissions/draft/package`) return accepted("op-upload");
    if (url === `${EDGE_PRODUCT}/submissions`) return accepted("op-publish");
    if (url.includes("/operations/")) return jsonResponse({ status: "Succeeded" });
    throw new Error(`unexpected fetch ${url}`);
};

/** Overrides specific store responses; anything returning undefined falls back to {@link happyStores}. */
type StoreOverride = (url: string, init?: RequestInit) => Response | undefined;

const tempDirs: string[] = [];

afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

const makeCwd = (withZip = true): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "release-e2e-"));
    tempDirs.push(dir);
    if (withZip) fs.writeFileSync(path.join(dir, "build.zip"), "fake-zip");
    return dir;
};

const makeDeps = (
    options: {
        env?: NodeJS.ProcessEnv;
        stores?: StoreOverride;
        cwd?: string;
    } & Partial<Pick<ReleaseDeps, "tagAndPush" | "buildFirefoxDist" | "signFirefoxAddon">> & {
            skips?: ReleaseSkips;
        } = {}
) => {
    const calls = { steps: [] as string[], logs: [] as string[], fetchUrls: [] as string[] };
    const { env, stores, cwd, skips, ...steps } = options;

    const deps: ReleaseDeps & { skips?: ReleaseSkips } = {
        env: env ?? baseEnv,
        version: "2.6.1",
        cwd: cwd ?? makeCwd(),
        sleep: async () => undefined,
        log: (...args) => {
            calls.logs.push(args.join(" "));
        },
        fetch: async (input, init) => {
            const url = String(input);
            calls.fetchUrls.push(url);
            return stores?.(url, init) ?? happyStores(url);
        },
        tagAndPush: async () => {
            calls.steps.push("tag");
        },
        buildFirefoxDist: async () => {
            calls.steps.push("firefox-build");
        },
        signFirefoxAddon: async () => {
            calls.steps.push("firefox-sign");
        },
        skips,
        ...steps,
    };

    return { deps, calls };
};

describe("assertReleaseEnv", () => {
    it("passes when Chrome and Firefox env are set", () => {
        expect(() => assertReleaseEnv(baseEnv)).not.toThrow();
    });

    it("fails when Chrome env is missing", () => {
        expect(() => assertReleaseEnv({ ...baseEnv, CHROME_CLIENT_ID: "" })).toThrow(/Chrome/);
    });

    it("requires the Chrome publisher id for API v2", () => {
        expect(() => assertReleaseEnv({ ...baseEnv, CHROME_PUBLISHER_ID: undefined })).toThrow(
            /CHROME_PUBLISHER_ID/
        );
    });

    it("fails when Firefox env is missing", () => {
        expect(() => assertReleaseEnv({ ...baseEnv, AMO_JWT_SECRET: undefined })).toThrow(
            /Firefox/
        );
    });

    it("does not require credentials for a skipped store", () => {
        expect(() =>
            assertReleaseEnv({}, { chrome: true, edge: true, firefox: true, tag: false })
        ).not.toThrow();
    });
});

describe("parseReleaseSkips", () => {
    it("leaves every step on when no flags are passed", () => {
        expect(parseReleaseSkips([])).toEqual({
            chrome: false,
            edge: false,
            firefox: false,
            tag: false,
        });
    });

    it("turns on one skip per flag", () => {
        expect(parseReleaseSkips(["-c", "-f", "-t"])).toEqual({
            chrome: true,
            edge: false,
            firefox: true,
            tag: true,
        });
    });

    it("rejects an unknown flag", () => {
        expect(() => parseReleaseSkips(["-x"])).toThrow(/Unknown release flag/);
    });
});

describe("needsChromiumZip", () => {
    const none = { chrome: false, edge: false, firefox: false, tag: false };

    it("builds the zip when Chrome or a configured Edge store will upload", () => {
        expect(needsChromiumZip(none, baseEnv)).toBe(true);
        expect(needsChromiumZip({ ...none, chrome: true }, { ...baseEnv, ...edgeEnv })).toBe(true);
    });

    it("skips the zip when Chrome is skipped and Edge will not upload", () => {
        expect(needsChromiumZip({ ...none, chrome: true, edge: true }, edgeEnv)).toBe(false);
        expect(needsChromiumZip({ ...none, chrome: true }, baseEnv)).toBe(false);
    });
});

describe("hasEdgeCredentials", () => {
    it("is true only when all three Edge keys are set", () => {
        expect(hasEdgeCredentials({ ...baseEnv, ...edgeEnv })).toBe(true);
        expect(hasEdgeCredentials(baseEnv)).toBe(false);
        expect(hasEdgeCredentials({ ...baseEnv, EDGE_CLIENT_ID: "x" })).toBe(false);
    });
});

describe("publishChromeExtension", () => {
    it("uploads via API v2 and publishes when the upload succeeds synchronously", async () => {
        const { deps, calls } = makeDeps();

        await publishChromeExtension(deps);

        expect(calls.fetchUrls).toEqual([CHROME_TOKEN_URL, CHROME_UPLOAD_URL, CHROME_PUBLISH_URL]);
        expect(calls.logs.some((l) => l.includes("PENDING_REVIEW"))).toBe(true);
    });

    it("waits for an IN_PROGRESS upload to finish before publishing", async () => {
        let statusPolls = 0;
        const { deps, calls } = makeDeps({
            stores: (url) => {
                if (url === CHROME_UPLOAD_URL) return jsonResponse({ uploadState: "IN_PROGRESS" });
                if (url === CHROME_STATUS_URL) {
                    statusPolls += 1;
                    return jsonResponse({
                        lastAsyncUploadState: statusPolls < 3 ? "IN_PROGRESS" : "SUCCEEDED",
                    });
                }
            },
        });

        await publishChromeExtension(deps);

        expect(statusPolls).toBe(3);
        expect(calls.fetchUrls.at(-1)).toBe(CHROME_PUBLISH_URL);
    });

    it("does not publish when async processing fails", async () => {
        const { deps, calls } = makeDeps({
            stores: (url) => {
                if (url === CHROME_UPLOAD_URL) return jsonResponse({ uploadState: "IN_PROGRESS" });
                if (url === CHROME_STATUS_URL)
                    return jsonResponse({ lastAsyncUploadState: "FAILED" });
            },
        });

        await expect(publishChromeExtension(deps)).rejects.toThrow(/failed during processing/);
        expect(calls.fetchUrls).not.toContain(CHROME_PUBLISH_URL);
    });

    it("does not publish when the upload reports FAILED with HTTP 200", async () => {
        const { deps, calls } = makeDeps({
            stores: (url) =>
                url === CHROME_UPLOAD_URL ? jsonResponse({ uploadState: "FAILED" }) : undefined,
        });

        await expect(publishChromeExtension(deps)).rejects.toThrow(/Chrome upload failed/);
        expect(calls.fetchUrls).not.toContain(CHROME_PUBLISH_URL);
    });

    it("fails when the token request fails", async () => {
        const { deps } = makeDeps({
            stores: () => jsonResponse({ error: "invalid_grant" }, 400),
        });
        await expect(publishChromeExtension(deps)).rejects.toThrow(
            /Chrome token request failed \(400\).*invalid_grant/
        );
    });

    it("fails when access_token is missing", async () => {
        const { deps } = makeDeps({
            stores: (url) => (url === CHROME_TOKEN_URL ? jsonResponse({}) : undefined),
        });
        await expect(publishChromeExtension(deps)).rejects.toThrow(/access token not found/);
    });

    it("fails with the store error body when upload is rejected", async () => {
        const { deps } = makeDeps({
            stores: (url) =>
                url === CHROME_UPLOAD_URL
                    ? jsonResponse({ error: { message: "version not increased" } }, 400)
                    : undefined,
        });
        await expect(publishChromeExtension(deps)).rejects.toThrow(/version not increased/);
    });

    it("fails when publish is rejected", async () => {
        const { deps } = makeDeps({
            stores: (url) =>
                url === CHROME_PUBLISH_URL
                    ? jsonResponse({ error: { message: "already in review" } }, 400)
                    : undefined,
        });
        await expect(publishChromeExtension(deps)).rejects.toThrow(
            /Chrome publish failed \(400\).*already in review/
        );
    });

    it("logs non-blocking publish warnings", async () => {
        const { deps, calls } = makeDeps({
            stores: (url) =>
                url === CHROME_PUBLISH_URL
                    ? jsonResponse({
                          state: "PENDING_REVIEW",
                          warningInfo: {
                              warnings: [{ reason: "PERM", description: "broad host" }],
                          },
                      })
                    : undefined,
        });

        await publishChromeExtension(deps);

        expect(calls.logs).toContain("Chrome warning: PERM - broad host");
    });

    it("fails before uploading when build.zip is missing", async () => {
        const { deps, calls } = makeDeps({ cwd: makeCwd(false) });
        await expect(publishChromeExtension(deps)).rejects.toThrow(/build\.zip/);
        expect(calls.fetchUrls).not.toContain(CHROME_UPLOAD_URL);
    });
});

describe("publishEdgeExtension", () => {
    const edgeDeps = (stores?: StoreOverride, env: NodeJS.ProcessEnv = {}) =>
        makeDeps({ env: { ...baseEnv, ...edgeEnv, ...env }, stores });

    it("skips when Edge env is not set", async () => {
        const { deps, calls } = makeDeps();
        await publishEdgeExtension(deps);
        expect(calls.fetchUrls).toHaveLength(0);
        expect(calls.logs.some((l) => l.includes("Skipping Edge"))).toBe(true);
    });

    it("skips when Edge env is partial", async () => {
        const { deps, calls } = makeDeps({ env: { ...baseEnv, EDGE_CLIENT_ID: "only-one" } });
        await publishEdgeExtension(deps);
        expect(calls.fetchUrls).toHaveLength(0);
    });

    it("uploads, waits for the upload, publishes, then waits for the publish", async () => {
        let uploadPolls = 0;
        const { deps, calls } = edgeDeps((url) => {
            if (url.endsWith("/draft/package/operations/op-upload")) {
                uploadPolls += 1;
                return jsonResponse({ status: uploadPolls < 2 ? "InProgress" : "Succeeded" });
            }
        });

        await publishEdgeExtension(deps);

        expect(calls.fetchUrls).toEqual([
            `${EDGE_PRODUCT}/submissions/draft/package`,
            `${EDGE_PRODUCT}/submissions/draft/package/operations/op-upload`,
            `${EDGE_PRODUCT}/submissions/draft/package/operations/op-upload`,
            `${EDGE_PRODUCT}/submissions`,
            `${EDGE_PRODUCT}/submissions/operations/op-publish`,
        ]);
        expect(calls.logs.some((l) => l.includes("submitted for review"))).toBe(true);
    });

    it("sends the API key and client id headers", async () => {
        let uploadHeaders: HeadersInit | undefined;
        const { deps } = edgeDeps((url, init) => {
            if (url.endsWith("/draft/package")) uploadHeaders = init?.headers;
            return undefined;
        });

        await publishEdgeExtension(deps);

        expect(uploadHeaders).toMatchObject({
            Authorization: "ApiKey edge-key",
            "X-ClientID": "edge-client",
            "Content-Type": "application/zip",
        });
    });

    it("fails when upload returns non-202", async () => {
        const { deps } = edgeDeps(() => jsonResponse({ error: "nope" }, 400));
        await expect(publishEdgeExtension(deps)).rejects.toThrow(/Edge upload failed \(400\)/);
    });

    it("fails when the Location header is missing", async () => {
        const { deps } = edgeDeps((url) =>
            url.endsWith("/draft/package") ? jsonResponse({}, 202) : undefined
        );
        await expect(publishEdgeExtension(deps)).rejects.toThrow(/missing operation id/);
    });

    it("does not publish when the upload operation fails", async () => {
        const { deps, calls } = edgeDeps((url) =>
            url.includes("/package/operations/")
                ? jsonResponse({ status: "Failed", message: "Package invalid" })
                : undefined
        );

        await expect(publishEdgeExtension(deps)).rejects.toThrow(
            /Edge upload failed: Package invalid/
        );
        expect(calls.fetchUrls).not.toContain(`${EDGE_PRODUCT}/submissions`);
    });

    it("fails when a status poll returns an HTTP error", async () => {
        const { deps } = edgeDeps((url) =>
            url.includes("/operations/") ? jsonResponse({ error: "unauthorized" }, 401) : undefined
        );
        await expect(publishEdgeExtension(deps)).rejects.toThrow(
            /Edge upload status failed \(401\)/
        );
    });

    it("fails when publish returns non-202", async () => {
        const { deps } = edgeDeps((url) =>
            url === `${EDGE_PRODUCT}/submissions`
                ? jsonResponse({ errorCode: "InProgressSubmission" }, 409)
                : undefined
        );
        await expect(publishEdgeExtension(deps)).rejects.toThrow(
            /Edge publish failed \(409\).*InProgressSubmission/
        );
    });

    it("surfaces validation errors reported by the publish operation", async () => {
        const { deps, calls } = edgeDeps((url) =>
            url.endsWith("/submissions/operations/op-publish")
                ? jsonResponse({
                      status: "Failed",
                      errorCode: "SubmissionValidationError",
                      message: null,
                      errors: [{ message: "background.scripts not allowed" }],
                  })
                : undefined
        );

        await expect(publishEdgeExtension(deps)).rejects.toThrow(
            /SubmissionValidationError.*background\.scripts not allowed/
        );
        expect(calls.logs.some((l) => l.includes("submitted for review"))).toBe(false);
    });

    it("times out when an operation never finishes", async () => {
        const { deps } = edgeDeps((url) =>
            url.includes("/operations/") ? jsonResponse({ status: "InProgress" }) : undefined
        );
        await expect(publishEdgeExtension(deps)).rejects.toThrow(/Edge upload timed out/);
    });

    it("uses EDGE_PUBLISH_NOTES when set", async () => {
        let publishBody = "";
        const { deps } = edgeDeps(
            (url, init) => {
                if (url === `${EDGE_PRODUCT}/submissions`) publishBody = String(init?.body);
                return undefined;
            },
            { EDGE_PUBLISH_NOTES: "cert notes" }
        );

        await publishEdgeExtension(deps);

        expect(JSON.parse(publishBody)).toEqual({ notes: "cert notes" });
    });
});

describe("runRelease e2e", () => {
    it("tags first, then submits to every store", async () => {
        const { deps, calls } = makeDeps({ env: { ...baseEnv, ...edgeEnv } });

        await runRelease(deps);

        expect(calls.steps).toEqual(["tag", "firefox-build", "firefox-sign"]);
        expect(calls.fetchUrls).toContain(CHROME_PUBLISH_URL);
        expect(calls.fetchUrls).toContain(`${EDGE_PRODUCT}/submissions/operations/op-publish`);
        expect(calls.logs).toEqual(
            expect.arrayContaining([
                "Chrome: submitted for review",
                "Edge: submitted for review",
                "Firefox: submitted for review",
            ])
        );
    });

    it("starts every store before any of them finishes", async () => {
        const started: string[] = [];
        let releaseFirefox: () => void = () => undefined;
        const { deps } = makeDeps({
            env: { ...baseEnv, ...edgeEnv },
            buildFirefoxDist: () =>
                new Promise((resolve) => {
                    started.push("firefox");
                    releaseFirefox = resolve;
                }),
            stores: (url) => {
                if (url === CHROME_TOKEN_URL) started.push("chrome");
                if (url.endsWith("/draft/package")) started.push("edge");
                return undefined;
            },
        });

        const release = runRelease(deps);
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(started.sort()).toEqual(["chrome", "edge", "firefox"]);
        releaseFirefox();
        await release;
    });

    it("skips Edge API calls when Edge env is absent", async () => {
        const { deps, calls } = makeDeps();

        await runRelease(deps);

        expect(calls.fetchUrls.every((u) => !u.includes("microsoftedge"))).toBe(true);
        expect(calls.logs.some((l) => l.includes("Skipping Edge"))).toBe(true);
    });

    it("still publishes Chrome and Edge when Firefox signing fails", async () => {
        const { deps, calls } = makeDeps({
            env: { ...baseEnv, ...edgeEnv },
            signFirefoxAddon: async () => {
                throw new Error("web-ext failed");
            },
        });

        await expect(runRelease(deps)).rejects.toThrow("Release failed for: Firefox");
        expect(calls.fetchUrls).toContain(CHROME_PUBLISH_URL);
        expect(calls.fetchUrls).toContain(`${EDGE_PRODUCT}/submissions`);
        expect(calls.logs).toContain("Firefox: FAILED - web-ext failed");
    });

    it("still publishes Edge and Firefox when Chrome fails", async () => {
        const { deps, calls } = makeDeps({
            env: { ...baseEnv, ...edgeEnv },
            stores: (url) =>
                url === CHROME_TOKEN_URL ? jsonResponse({ error: "nope" }, 400) : undefined,
        });

        await expect(runRelease(deps)).rejects.toThrow("Release failed for: Chrome");
        expect(calls.steps).toEqual(["tag", "firefox-build", "firefox-sign"]);
        expect(calls.fetchUrls).toContain(`${EDGE_PRODUCT}/submissions`);
    });

    it("names every failed store", async () => {
        const { deps } = makeDeps({
            env: { ...baseEnv, ...edgeEnv },
            buildFirefoxDist: async () => {
                throw new Error("vite failed");
            },
            stores: (url) =>
                url.includes("microsoftedge") || url === CHROME_TOKEN_URL
                    ? jsonResponse({ error: "down" }, 503)
                    : undefined,
        });

        await expect(runRelease(deps)).rejects.toThrow("Release failed for: Chrome, Edge, Firefox");
    });

    it("does not build or submit a skipped store", async () => {
        const { deps, calls } = makeDeps({
            env: { ...baseEnv, ...edgeEnv },
            skips: { chrome: true, edge: false, firefox: true, tag: true },
        });

        await runRelease(deps);

        expect(calls.steps).toEqual([]);
        expect(calls.fetchUrls).not.toContain(CHROME_TOKEN_URL);
        expect(calls.fetchUrls).not.toContain(CHROME_UPLOAD_URL);
        expect(calls.fetchUrls).toContain(`${EDGE_PRODUCT}/submissions`);
        expect(calls.logs).toEqual(
            expect.arrayContaining([
                "Skipping tag (-t).",
                "Skipping Chrome (-c).",
                "Skipping Firefox (-f).",
            ])
        );
    });

    it("submits nothing when tagging fails", async () => {
        const { deps, calls } = makeDeps({
            tagAndPush: async () => {
                throw new Error("push rejected");
            },
        });

        await expect(runRelease(deps)).rejects.toThrow(/push rejected/);
        expect(calls.fetchUrls).toHaveLength(0);
        expect(calls.steps).toHaveLength(0);
    });

    it("fails on missing env before tagging", async () => {
        const { deps, calls } = makeDeps({ env: { CHROME_CLIENT_ID: "only" } });

        await expect(runRelease(deps)).rejects.toThrow(/Chrome/);
        expect(calls.steps).toHaveLength(0);
    });
});
