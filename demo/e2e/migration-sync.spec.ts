import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { type BrowserContext, type Page, type Worker, expect, test } from "@playwright/test";
import { openSettings } from "../src/lib/library-actions";
import { type DriveMock, type MockDriveFile, installDriveMock } from "./fixtures/drive-mock";
import {
    bootExtension,
    closeStrayTabs,
    openSidePanel,
    waitForLibraryVersion,
} from "./fixtures/extension";

const LOCAL_ID = "11111111-1111-4111-8111-111111111111";
const DRIVE_ID = "22222222-2222-4222-8222-222222222222";
const FUTURE_ID = "33333333-3333-4333-8333-333333333333";

type Shelf = {
    id: string;
    title: string;
    items: [];
    createdAt: number;
    updatedAt: number;
    orderUpdatedAt: number;
};

const shelf = (id: string, title: string): Shelf => ({
    id,
    title,
    items: [],
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    orderUpdatedAt: 1_700_000_000_000,
});

const driveBody = (collections: Shelf[], libraryVersion?: number): MockDriveFile => ({
    ...(libraryVersion === undefined ? {} : { libraryVersion }),
    collectionData: collections,
    deletedCollectionData: [],
    timestamp: 1_700_000_000_000,
});

const signedIn = () => ({
    accessToken: "e2e-access-token",
    refreshToken: "e2e-refresh-token",
    tokenExpiry: Date.now() + 24 * 60 * 60 * 1000,
    syncState: { status: "unsynced" as const, lastSynced: null },
});

/**
 * Replaces the empty migrated library with one version-1 blob and a signed-in profile.
 * Does not restart the browser, so this blob stays authoritative until a later launch.
 */
const installLegacyBlob = async (worker: Worker, collection: Shelf): Promise<void> => {
    await worker.evaluate(
        async (payload) => {
            const storage = (
                globalThis as unknown as {
                    chrome: {
                        storage: {
                            local: {
                                remove: (keys: string[]) => Promise<void>;
                                set: (items: Record<string, unknown>) => Promise<void>;
                            };
                        };
                    };
                }
            ).chrome.storage.local;
            await storage.remove(["storageVersion", "collectionIndex"]);
            await storage.set({
                collectionData: [payload.collection],
                deletedCollectionData: [],
                accessToken: payload.accessToken,
                refreshToken: payload.refreshToken,
                tokenExpiry: payload.tokenExpiry,
                syncState: payload.syncState,
            });
        },
        { collection, ...signedIn() }
    );
};

const readKeys = async (
    context: BrowserContext,
    keys: string[]
): Promise<Record<string, unknown>> => {
    const worker = context.serviceWorkers()[0];
    if (!worker) throw new Error("No extension service worker");
    return worker.evaluate(async (storageKeys) => {
        const storage = (
            globalThis as unknown as {
                chrome: {
                    storage: {
                        local: { get: (keys: string[]) => Promise<Record<string, unknown>> };
                    };
                };
            }
        ).chrome.storage.local;
        return storage.get(storageKeys);
    }, keys);
};

const syncFromSettings = async (page: Page, context: BrowserContext): Promise<void> => {
    const worker = context.serviceWorkers()[0];
    if (!worker) throw new Error("No extension service worker");
    await worker.evaluate(async () => {
        const storage = (
            globalThis as unknown as {
                chrome: {
                    storage: {
                        local: { set: (items: Record<string, unknown>) => Promise<void> };
                    };
                };
            }
        ).chrome.storage.local;
        await storage.set({ syncState: { status: "unsynced", lastSynced: null } });
    });
    await openSettings(page);
    await expect(page.getByText("Drive Tester")).toBeVisible();
    await page.getByRole("button", { name: "Sync Now" }).click();
};

/**
 * Writes the version 1 blob, then opens that same profile again.
 * The new browser start is what runs migration. Reloading the worker from the
 * test does not give Playwright a new service worker.
 */
const bootMigratedProfile = async (collection: Shelf) => {
    const userDataDir = await mkdtemp(path.join(os.tmpdir(), "collection-e2e-"));
    try {
        const first = await bootExtension(userDataDir);
        try {
            await waitForLibraryVersion(first.context, 2);
            await installLegacyBlob(first.worker, collection);
        } finally {
            await first.context.close();
        }
        const booted = await bootExtension(userDataDir);
        return { ...booted, userDataDir };
    } catch (error) {
        await rm(userDataDir, { recursive: true, force: true });
        throw error;
    }
};

const closeProfile = async (userDataDir: string, context: BrowserContext) => {
    await context.close();
    await rm(userDataDir, { recursive: true, force: true });
};

test.describe("migration and drive sync", () => {
    test.describe.configure({ timeout: 60_000 });

    test("migrates a version 1 library and merges an unversioned Drive file", async () => {
        const local = shelf(LOCAL_ID, "Local Shelf");
        const remote = shelf(DRIVE_ID, "Drive Shelf");
        const drive: DriveMock = {
            file: driveBody([remote]),
            uploads: [],
        };
        const booted = await bootMigratedProfile(local);
        try {
            await installDriveMock(booted.context, drive);
            await waitForLibraryVersion(booted.context, 2);
            const stored = await readKeys(booted.context, [
                "storageVersion",
                "collectionData",
                `collection:${LOCAL_ID}`,
            ]);
            expect(stored.storageVersion).toBe(2);
            expect(stored.collectionData).toBeUndefined();
            expect(stored[`collection:${LOCAL_ID}`]).toMatchObject({ title: "Local Shelf" });

            await closeStrayTabs(booted.context);
            const page = await openSidePanel(booted.context, booted.extensionId, "Local Shelf");
            await syncFromSettings(page, booted.context);
            await expect
                .poll(async () => (await readKeys(booted.context, ["syncState"])).syncState)
                .toMatchObject({ status: "synced" });
            await page.keyboard.press("Escape");
            await expect(page.getByText("Drive Shelf")).toBeVisible();
            expect(drive.uploads).toHaveLength(1);
            expect(drive.uploads[0]?.libraryVersion).toBe(2);
            const titles = (drive.uploads[0]?.collectionData as Shelf[]).map((item) => item.title);
            expect(titles).toEqual(expect.arrayContaining(["Local Shelf", "Drive Shelf"]));
        } finally {
            await closeProfile(booted.userDataDir, booted.context);
        }
    });

    test("merges a Drive file already stamped with the committed version", async () => {
        const local = shelf(LOCAL_ID, "Local Shelf");
        const remote = shelf(DRIVE_ID, "Drive Shelf");
        const drive: DriveMock = {
            file: driveBody([remote], 2),
            uploads: [],
        };
        const booted = await bootMigratedProfile(local);
        try {
            await installDriveMock(booted.context, drive);
            await waitForLibraryVersion(booted.context, 2);
            await closeStrayTabs(booted.context);
            const page = await openSidePanel(booted.context, booted.extensionId, "Local Shelf");
            await syncFromSettings(page, booted.context);
            await expect
                .poll(async () => (await readKeys(booted.context, ["syncState"])).syncState)
                .toMatchObject({ status: "synced" });
            await page.keyboard.press("Escape");
            await expect(page.getByText("Local Shelf")).toBeVisible();
            await expect(page.getByText("Drive Shelf")).toBeVisible();
            expect(drive.uploads[0]?.libraryVersion).toBe(2);
        } finally {
            await closeProfile(booted.userDataDir, booted.context);
        }
    });

    test("does not sync a Drive file stamped with a different version", async () => {
        const local = shelf(LOCAL_ID, "Local Shelf");
        const remote = shelf(FUTURE_ID, "Future Shelf");
        const drive: DriveMock = {
            file: driveBody([remote], 3),
            uploads: [],
        };
        const booted = await bootMigratedProfile(local);
        try {
            await installDriveMock(booted.context, drive);
            await waitForLibraryVersion(booted.context, 2);
            await closeStrayTabs(booted.context);
            const page = await openSidePanel(booted.context, booted.extensionId, "Local Shelf");
            await syncFromSettings(page, booted.context);
            await expect
                .poll(async () => (await readKeys(booted.context, ["syncState"])).syncState)
                .toMatchObject({ status: "error" });
            const syncState = (await readKeys(booted.context, ["syncState"])).syncState as {
                error?: string;
            };
            expect(syncState.error).toBe("library-version-mismatch");
            await page.keyboard.press("Escape");
            await expect(page.getByText("Local Shelf")).toBeVisible();
            await expect(page.getByText("Future Shelf")).toHaveCount(0);
            expect(drive.uploads).toHaveLength(0);
            expect(drive.file?.libraryVersion).toBe(3);
        } finally {
            await closeProfile(booted.userDataDir, booted.context);
        }
    });

    test("does not apply a versioned Drive file while local storage is still the version 1 blob", async () => {
        const local = shelf(LOCAL_ID, "Local Shelf");
        const remote = shelf(DRIVE_ID, "Drive Shelf");
        const drive: DriveMock = {
            file: driveBody([remote], 2),
            uploads: [],
        };
        const booted = await bootExtension();
        try {
            await installDriveMock(booted.context, drive);
            await waitForLibraryVersion(booted.context, 2);
            await installLegacyBlob(booted.worker, local);
            await closeStrayTabs(booted.context);
            const page = await openSidePanel(booted.context, booted.extensionId, "Local Shelf");
            await syncFromSettings(page, booted.context);
            await expect
                .poll(async () => (await readKeys(booted.context, ["syncState"])).syncState)
                .toMatchObject({ status: "error", error: "library-not-updated" });
            const stored = await readKeys(booted.context, ["storageVersion", "collectionData"]);
            expect(stored.storageVersion).toBeUndefined();
            expect(stored.collectionData).toMatchObject([{ title: "Local Shelf" }]);
            await page.keyboard.press("Escape");
            await expect(page.getByText("Drive Shelf")).toHaveCount(0);
            expect(drive.uploads).toHaveLength(0);
            expect(drive.file?.libraryVersion).toBe(2);
        } finally {
            await booted.context.close();
        }
    });
});
