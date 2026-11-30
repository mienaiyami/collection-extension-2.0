import path from "node:path";
import { fileURLToPath } from "node:url";
import {
    type BrowserContext,
    type Page,
    type Worker,
    test as base,
    chromium,
    expect,
} from "@playwright/test";
import { LARGE_LIBRARY, buildLargeLibraryStorage } from "./large-library";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const distDir = path.join(root, "dist");

/**
 * Starts Chromium with the built extension loaded.
 * Pass `userDataDir` to reopen the same profile later. An empty dir is temporary.
 * The caller owns `context.close()`.
 */
export const bootExtension = async (
    userDataDir = ""
): Promise<{
    context: BrowserContext;
    worker: Worker;
    extensionId: string;
}> => {
    const context = await chromium.launchPersistentContext(userDataDir, {
        channel: "chromium",
        headless: true,
        viewport: { width: 480, height: 900 },
        args: [
            `--disable-extensions-except=${distDir}`,
            `--load-extension=${distDir}`,
            "--no-first-run",
            "--no-default-browser-check",
        ],
    });
    let [worker] = context.serviceWorkers();
    if (!worker) {
        worker = await context.waitForEvent("serviceworker", { timeout: 30_000 });
    }
    const extensionId = new URL(worker.url()).host;
    return { context, worker, extensionId };
};

/**
 * Polls until `storageVersion` equals `version`.
 * Used after launch, when the worker commits an empty library, and after a reload migrates a blob.
 *
 * @throws {Error} When the version is still different after the wait
 */
export const waitForLibraryVersion = async (
    context: BrowserContext,
    version: number
): Promise<void> => {
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
        const worker = context.serviceWorkers()[0];
        if (worker) {
            const current = await worker
                .evaluate(async (expected) => {
                    const storage = (
                        globalThis as unknown as {
                            chrome: {
                                storage: {
                                    local: {
                                        get: (keys: string[]) => Promise<Record<string, unknown>>;
                                    };
                                };
                            };
                        }
                    ).chrome.storage.local;
                    const stored = await storage.get(["storageVersion"]);
                    return stored.storageVersion === expected;
                }, version)
                .catch(() => false);
            if (current) return;
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`storageVersion did not become ${version}`);
};

/** Writes `storage` from the service worker so the page and the worker share one profile. */
export const writeStorage = async (
    worker: Worker,
    storage: Record<string, unknown>
): Promise<void> => {
    await worker.evaluate(async (payload) => {
        const storage = (
            globalThis as unknown as {
                chrome: {
                    storage: {
                        local: { set: (items: Record<string, unknown>) => Promise<void> };
                    };
                };
            }
        ).chrome.storage.local;
        await storage.set(payload);
    }, storage);
};

/** Closes changelog tabs the install event opens. */
export const closeStrayTabs = async (context: BrowserContext): Promise<void> => {
    for (const openPage of context.pages()) {
        const url = openPage.url();
        if (url.includes("CHANGELOG") || url.includes("github.com")) {
            await openPage.close().catch(() => undefined);
        }
    }
};

/**
 * Opens the side panel. `readyText` is a collection title that must paint
 * before the caller continues, so a seed the page cannot read fails here.
 *
 * @throws {Error} When `readyText` does not appear, including the panel text
 */
export const openSidePanel = async (
    context: BrowserContext,
    extensionId: string,
    readyText: string
): Promise<Page> => {
    const page = await context.newPage();
    await page.setViewportSize({ width: 480, height: 900 });
    await page.goto(`chrome-extension://${extensionId}/side_panel.html`, {
        waitUntil: "domcontentloaded",
    });
    try {
        await page.getByText(readyText).waitFor({ state: "visible", timeout: 15_000 });
    } catch (error) {
        const body = await page
            .locator("body")
            .innerText()
            .catch(() => "");
        throw new Error(`Side panel never showed "${readyText}".\n${body}`, { cause: error });
    }
    return page;
};

/**
 * Loads the built extension, writes `storage` from the service worker, and
 * opens the side panel. `readyText` is a collection title that must paint
 * before tests start, so a seed that the worker has not read yet fails here.
 */
const launchApp = async (
    storage: Record<string, unknown>,
    readyText: string
): Promise<{ context: BrowserContext; page: Page }> => {
    const booted = await bootExtension();
    /* Empty-profile migration commits version 2 on startup. Wait so that write is not applied after the fixture. */
    await waitForLibraryVersion(booted.context, 2);
    await writeStorage(booted.worker, storage);
    await closeStrayTabs(booted.context);
    const page = await openSidePanel(booted.context, booted.extensionId, readyText);
    return { context: booted.context, page };
};

type WorkerFixtures = {
    app: Page;
};

/**
 * One extension window for a spec file. Tests in that file share the page
 * on purpose: later cases continue from the screen the earlier cases left.
 */
export const createExtensionTest = (storage: Record<string, unknown>, readyText: string) =>
    base.extend<object, WorkerFixtures>({
        app: [
            // biome-ignore lint/correctness/noEmptyPattern: Playwright's fixture callback always receives the fixtures object
            async ({}, use) => {
                const { context, page } = await launchApp(storage, readyText);
                await use(page);
                await context.close();
            },
            { scope: "worker" },
        ],
    });

/** Large-library suite. Other suites build their own test with {@link createExtensionTest} or {@link bootExtension}. */
export const test = createExtensionTest(buildLargeLibraryStorage(), LARGE_LIBRARY.bulkTitle);

export { expect };
