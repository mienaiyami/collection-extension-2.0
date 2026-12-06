import i18next from "i18next";
import browser from "webextension-polyfill";
import { z } from "zod";
import {
    type DedupeKeep,
    getDuplicateItemIdsToRemove,
    getOlderDuplicateIdsAfterAdd,
} from "./features/collections/duplicates/dedupe";
import {
    type ItemFieldSnapshot,
    applyItemPatch,
    snapshotItemFields,
} from "./features/collections/item/edit-item";
import { findDeepCollectionHits } from "./features/collections/search-sort/logic";
import { collectionStore } from "./features/collections/storage/collection-store";
import {
    dropTombstonesForImported,
    isCollectionRecordKey,
    planTombstonesAfterReplace,
    selectChangedCollections,
} from "./features/collections/storage/library-shape";
import { GoogleAuthService } from "./services/GoogleAuthService";
import { SyncService } from "./services/SyncService";
import type {
    CollectionMessage,
    CollectionOperationResponse,
    MessageResponse,
} from "./types/messages";
import {
    collectionSchema,
    deletedCollectionItemSchema,
    formatCopyData,
    getDataFromTab,
    initAppSetting,
    normalizeAppSetting,
    wait,
} from "./utils";
import "./i18n/config"; // Import i18n configuration
// import { GoogleDriveService } from "./services/GoogleDriveService";
// import { GoogleAuthService } from "./services/GoogleAuthService";

const CONTEXT_MENU_PARENT_ID_PAGE = "add-page-to-collections";
const CONTEXT_MENU_PARENT_ID_ALL_TABS = "add-all-tabs-to-collections";

const CONTEXT_MENU_ITEMS_LIMIT = 15;

type OpenUrlTarget = "tabs" | "window" | "incognito";

/**
 * Opens URLs after the collection read has left the write queue.
 * The page only sends the message, so this still finishes if the popup closes.
 */
const openStoredUrls = async (urls: string[], target: OpenUrlTarget): Promise<void> => {
    if (urls.length === 0) return;
    if (target === "tabs") {
        for (const url of urls) {
            await browser.tabs.create({ url, active: false });
        }
        return;
    }
    await browser.windows.create({
        url: urls,
        state: target === "incognito" ? "maximized" : "normal",
        incognito: target === "incognito",
    });
};

const setAddPageToCollectionContextMenu = async () => {
    await collectionStore.run(async () => {
        await browser.contextMenus.removeAll();
        const { recentlyUsedCollections, contextMenuItemLimit } = (await browser.storage.local.get([
            "recentlyUsedCollections",
            "contextMenuItemLimit",
        ])) as {
            recentlyUsedCollections: UUID[];
            contextMenuItemLimit: number;
        };
        const collectionIndex = collectionStore.indexEntries();
        if (collectionIndex.length === 0 && !recentlyUsedCollections) {
            console.error("collection index and recentlyUsedCollections not found in storage");
            return;
        }
        browser.contextMenus.create({
            id: CONTEXT_MENU_PARENT_ID_PAGE,
            title: i18next.t("background.contextMenu.addPageToCollections"),
            contexts: ["all"],
        });
        browser.contextMenus.create({
            id: CONTEXT_MENU_PARENT_ID_ALL_TABS,
            title: i18next.t("background.contextMenu.addAllTabsToCollections"),
            contexts: ["all"],
        });

        browser.contextMenus.create({
            id: `collection-new-${CONTEXT_MENU_PARENT_ID_PAGE}`,
            title: i18next.t("background.contextMenu.addToNewCollection"),
            contexts: ["all"],
            parentId: CONTEXT_MENU_PARENT_ID_PAGE,
        });
        browser.contextMenus.create({
            id: `collection-new-${CONTEXT_MENU_PARENT_ID_ALL_TABS}`,
            title: i18next.t("background.contextMenu.addToNewCollection"),
            contexts: ["all"],
            parentId: CONTEXT_MENU_PARENT_ID_ALL_TABS,
        });

        if (Array.isArray(recentlyUsedCollections)) {
            //! can be heavy
            //todo optimize
            const collectionsBasic = new Map(
                collectionIndex.map((entry) => [entry.id, entry.title])
            );
            const collectionsToShow = recentlyUsedCollections
                .map((id) => {
                    if (!collectionsBasic.has(id)) return null;
                    return { id, title: collectionsBasic.get(id) as string };
                })
                .filter((col) => col !== null);
            for (const col of collectionsBasic) {
                if (collectionsToShow.length >= (contextMenuItemLimit || CONTEXT_MENU_ITEMS_LIMIT))
                    break;
                if (!recentlyUsedCollections.includes(col[0])) {
                    collectionsToShow.push({ id: col[0], title: col[1] });
                }
            }
            collectionsToShow.forEach((col) => {
                browser.contextMenus.create({
                    id: `collection-${CONTEXT_MENU_PARENT_ID_PAGE}-${col.id}`,
                    title: col.title,
                    contexts: ["all"],
                    parentId: CONTEXT_MENU_PARENT_ID_PAGE,
                });
                browser.contextMenus.create({
                    id: `collection-${CONTEXT_MENU_PARENT_ID_ALL_TABS}-${col.id}`,
                    title: col.title,
                    contexts: ["all"],
                    parentId: CONTEXT_MENU_PARENT_ID_ALL_TABS,
                });
            });
        }
    });
};

//todo : make better backup system
const createLocalBackup = () =>
    collectionStore.run(async () => {
        const collectionData = await collectionStore.loadAll();
        const { deletedCollectionData = [] } = (await browser.storage.local.get(
            "deletedCollectionData"
        )) as { deletedCollectionData: DeletedCollection[] };
        console.log("Creating local backup...");
        return browser.storage.local
            .set({
                backup: {
                    collectionData,
                    deletedCollectionData,
                },
            })
            .then(() => {
                const date = new Date().toJSON();
                console.log("Local backup created:", date);
                browser.storage.local.set({
                    lastBackup: date,
                });
                return date;
            });
    });

browser.runtime.onInstalled.addListener((e) => {
    if (e.reason === "update") {
        (() => {
            browser.storage.local.get("appSetting").then(({ appSetting }) => {
                if (appSetting) {
                    /* Parse on every update so new defaulted fields are filled even
                     * when version was not bumped (collectionListView, etc.). */
                    const { setting, persist } = normalizeAppSetting(appSetting);
                    if (persist) {
                        browser.storage.local.set({ appSetting: setting });
                    }
                }
            });
            browser.storage.local
                .get("recentlyUsedCollections")
                .then(({ recentlyUsedCollections }) => {
                    if (!recentlyUsedCollections) {
                        browser.storage.local.set({
                            recentlyUsedCollections: [],
                        });
                    }
                });
        })();
        if (e.previousVersion !== browser.runtime.getManifest().version)
            browser.tabs.create({
                active: true,
                url: "https://github.com/mienaiyami/collection-extension-2.0/blob/main/CHANGELOG.MD",
            });
    }
    if (e.reason === "install") {
        browser.tabs.create({
            active: true,
            url: "https://github.com/mienaiyami/collection-extension-2.0/blob/main/CHANGELOG.MD",
        });
        browser.storage.local.set({
            appSetting: initAppSetting,
        });
    }
    (() => {
        browser.storage.local.get("deletedCollectionData").then(({ deletedCollectionData }) => {
            if (deletedCollectionData === undefined) {
                browser.storage.local.set({ deletedCollectionData: [] });
            }
            GoogleAuthService.isLoggedIn().then((isLoggedIn) => {
                if (isLoggedIn) {
                    SyncService.setSyncState((prev) => ({ ...prev, status: "unsynced" }));
                } else {
                    SyncService.setSyncState({
                        status: "error",
                        error: "Not logged in",
                        lastSynced: null,
                    });
                }
            });
        });
    })();
    browser.storage.local.set({ contextMenuItemLimit: CONTEXT_MENU_ITEMS_LIMIT });
    browser.alarms.create("backup", {
        delayInMinutes: 10,
        periodInMinutes: 10,
    });
    setAddPageToCollectionContextMenu();
    // empty task still runs migration before any page message
    void collectionStore.run(async () => {});
});

browser.runtime.onStartup.addListener(() => {
    // empty task still runs migration before any page message
    void collectionStore.run(async () => {});
});

browser.contextMenus.onClicked.addListener(async (info, tab) => {
    // info.frameUrl does not exist in firefox
    // info.linkText does not exist in chromium
    const isLinkFromPage = Boolean(info.linkUrl && info.linkUrl !== info.pageUrl);
    const url = isLinkFromPage ? info.linkUrl : info.pageUrl;
    if (!tab || !url) {
        console.error("tab or url not found");
        return;
    }
    await collectionStore.run(async () => {
        const isPage = info.menuItemId.toString().includes(CONTEXT_MENU_PARENT_ID_PAGE);
        const isAllTabs = info.menuItemId.toString().includes(CONTEXT_MENU_PARENT_ID_ALL_TABS);
        const id = info.menuItemId
            .toString()
            .replace(`-${CONTEXT_MENU_PARENT_ID_PAGE}`, "")
            .replace(`-${CONTEXT_MENU_PARENT_ID_ALL_TABS}`, "");
        if (id === "collection-new") {
            const response = await CollectionManager.makeNewCollection(new Date().toLocaleString());
            if (response.success) {
                // this sometimes does not work in firefox
                // if (info.parentMenuItemId === CONTEXT_MENU_PARENT_ID_PAGE) {
                if (isLinkFromPage) {
                    await CollectionManager.addToCollection(response.data.collection.id, {
                        id: crypto.randomUUID(),
                        title: info.linkText || "No title",
                        url,
                        img: "",
                        createdAt: Date.now(),
                        orderUpdatedAt: Date.now(),
                    });
                } else if (isPage) {
                    await CollectionManager.addToCollection(
                        response.data.collection.id,
                        await getDataFromTab(tab)
                    );
                } else if (isAllTabs) {
                    const window = await browser.windows.getCurrent();
                    if (window?.id)
                        await CollectionManager.addAllTabsToCollection(
                            response.data.collection.id,
                            window.id
                        );
                }
            } else {
                console.error(response.error);
            }
            return;
        }
        if (id.startsWith("collection-")) {
            const collectionId = id.replace("collection-", "") as UUID;
            if (isLinkFromPage) {
                await CollectionManager.addToCollection(collectionId, {
                    id: crypto.randomUUID(),
                    title: info.linkText || "No title",
                    url,
                    img: "",
                    createdAt: Date.now(),
                    orderUpdatedAt: Date.now(),
                });
            } else if (isPage) {
                await CollectionManager.addToCollection(collectionId, await getDataFromTab(tab));
                return;
            } else if (isAllTabs) {
                const window = await browser.windows.getCurrent();
                if (window?.id)
                    await CollectionManager.addAllTabsToCollection(collectionId, window.id);
            }
            return;
        }
    });
});

browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === "backup") {
        browser.storage.local.get("lastBackup").then(({ lastBackup }) => {
            if (lastBackup && typeof lastBackup === "string") {
                const last = new Date(lastBackup);
                const now = new Date();
                if (now.getTime() - last.getTime() >= 1000 * 60 * 60 * 6) {
                    createLocalBackup();
                }
            } else {
                createLocalBackup();
            }
        });
    }
});

// browser keyboard shortcuts
browser.commands.onCommand.addListener((command) => {
    if (command === "add-current-tab-to-active-collection") {
        // need to do this because background do not know about active collection;
        browser.runtime
            .sendMessage({
                type: "add-current-tab-to-active-collection",
            })
            .catch(console.error);
    }
});

//---------------------------------------------------------------

class CollectionManager {
    /** used when operations like rename,new so it need to be called after the item have been updated in store */
    private static WAIT_TIME_BEFORE_UPDATING_RECENTLY_USED = 3000;

    static {
        browser.storage.local.onChanged.addListener(async (change) => {
            try {
                if (change.recentlyUsedCollections) {
                    setAddPageToCollectionContextMenu();
                }
                const libraryChanged =
                    (change.collectionData && change.collectionData.newValue !== undefined) ||
                    change.collectionIndex ||
                    change.deletedCollectionData ||
                    Object.keys(change).some((key) => isCollectionRecordKey(key));
                /*
                 * Record deletes are a second storage call after the index write.
                 * That earlier event already scheduled sync. Scheduling again would
                 * mark a finished sync as unsynced.
                 */
                const recordKeys = Object.keys(change).filter((key) => isCollectionRecordKey(key));
                const onlyRecordRemovals =
                    recordKeys.length > 0 &&
                    recordKeys.every((key) => change[key]?.newValue === undefined) &&
                    !change.collectionIndex &&
                    !(change.collectionData && change.collectionData.newValue !== undefined) &&
                    !change.deletedCollectionData;
                /* Migration writes records before it is ready. Those events are not user edits. */
                if (libraryChanged && collectionStore.isReady() && !onlyRecordRemovals) {
                    // - abort sync if syncing
                    // - ignore sync if recently synced
                    if (
                        change.syncState &&
                        (change.syncState.newValue as SyncState | undefined)?.status === "synced"
                    ) {
                        console.log(
                            "Collection data change was probably triggered by sync. Ignoring sync."
                        );
                        return;
                    }
                    const isSafeToSync = await SyncService.isSafeToSync();
                    if (isSafeToSync.reason.syncingInProgress) {
                        // syncing will merge remote data and then write it to local
                        // which can be a problem if local data is changed after sync started
                        SyncService.abortSync("Local data changed. Aborting sync.");
                    }

                    await SyncService.setSyncState((prev) => ({ ...prev, status: "unsynced" }));

                    await SyncService.syncWithDebounce({
                        rejectIfRecentlySynced: false,
                        rejectIfSyncing: false,
                    });
                }
            } catch (error) {
                console.error("Error in storage change listener:", error);
            }
        });

        // startup sync
        SyncService.syncWithDebounce({
            delay: 1000 * 60 * 1,
            rejectIfRecentlySynced: false,
            rejectIfSyncing: false,
        });
    }

    /** Must run inside {@link collectionStore.run}. */
    static async getCollectionData(): Promise<Collection[]> {
        return collectionStore.loadAll();
    }

    /**
     * Persists `ordered`. Only `write` records and removed ids are stored as their own keys
     * (or the whole blob, when migration could not commit).
     * Tombstones go in the same set as the library write so a sync cannot observe the
     * deletion without the matching deleted-id record.
     */
    static async setCollectionData(
        ordered: Collection[],
        write: Collection[],
        removeIds: UUID[] = [],
        tombstones: DeletedCollection[] = []
    ): Promise<void> {
        let extra: Record<string, unknown> | undefined;
        if (tombstones.length > 0) {
            const existing = await this.getDeletedCollectionData();
            extra = { deletedCollectionData: [...tombstones, ...existing] };
        }
        await collectionStore.persist({ ordered, write, removeIds, extra });
    }
    private static async getDeletedCollectionData(): Promise<DeletedCollection[]> {
        const { deletedCollectionData = [] } = (await browser.storage.local.get(
            "deletedCollectionData"
        )) as {
            deletedCollectionData: DeletedCollection[];
        };
        return deletedCollectionData;
    }
    static async makeNewCollection(
        title: string,
        items: CollectionItem[] = [],
        fillByData = {
            /**pass activeTabId to fill active tab only */
            activeTabId: undefined as number | undefined,
            /** pass activeWindowId to fill with all tabs  */
            activeWindowId: undefined as number | undefined,
        }
    ): CollectionOperationResponse<"MAKE_NEW_COLLECTION"> {
        try {
            const collections = await this.getCollectionData();
            const newCollection: Collection = {
                id: crypto.randomUUID(),
                title,
                items,
                createdAt: new Date().getTime(),
                updatedAt: new Date().getTime(),
                orderUpdatedAt: new Date().getTime(),
            };
            if (fillByData.activeTabId) {
                const tab = await browser.tabs.get(fillByData.activeTabId);
                if (tab) {
                    newCollection.items.push(await getDataFromTab(tab));
                }
            } else if (fillByData.activeWindowId) {
                const tabs = await browser.tabs.query({
                    windowId: fillByData.activeWindowId,
                });
                newCollection.items.push(
                    ...(await Promise.all(
                        tabs.map(async (tab) => {
                            return await getDataFromTab(tab);
                        })
                    ))
                );
            }

            await this.setCollectionData([newCollection, ...collections], [newCollection]);
            this.updateRecentlyUsed(newCollection.id);
            return { success: true, data: { collection: newCollection } };
        } catch (error) {
            return { success: false, error: String(error) };
        }
    }

    static async removeCollections(
        ids: UUID | UUID[]
    ): CollectionOperationResponse<"REMOVE_COLLECTIONS"> {
        try {
            const collections = await this.getCollectionData();
            const idsToRemove = Array.isArray(ids) ? ids : [ids];
            const collectionsRemoved: string[] = [];
            const removed: Collection[] = [];
            const updatedCollections = collections.filter((col) => {
                if (idsToRemove.includes(col.id)) {
                    collectionsRemoved.push(col.title);
                    removed.push(col);
                    return false;
                }
                return true;
            });

            const time = new Date().getTime();
            await this.setCollectionData(
                updatedCollections,
                [],
                idsToRemove,
                idsToRemove.map((id) => ({ id, deletedAt: time }))
            );
            // not awaited coz it make other things slow
            this.updateRecentlyUsed("deleted");

            return {
                success: true,
                data: { removedCollections: collectionsRemoved, removed },
            };
        } catch (error) {
            return { success: false, error: String(error) };
        }
    }

    static async addTabToCollection(
        collectionId: UUID,
        tabId: number
    ): CollectionOperationResponse<"ADD_TAB_TO_COLLECTION"> {
        try {
            const tab = await browser.tabs.get(tabId);
            if (!tab) {
                return { success: false, error: "No active tab found" };
            }
            const data = await getDataFromTab(tab);
            return await this.addToCollection(collectionId, data);
        } catch (error) {
            return { success: false, error: String(error) };
        }
    }
    static async addAllTabsToCollection(
        collectionId: UUID,
        windowId: number
    ): CollectionOperationResponse<"ADD_ALL_TABS_TO_COLLECTION"> {
        try {
            const tabs = await browser.tabs.query({
                windowId,
            });
            if (tabs.length === 0) {
                return { success: false, error: "No active tab found" };
            }
            const data = await Promise.all(
                tabs.map(async (tab) => {
                    return await getDataFromTab(tab);
                })
            );
            return await this.addToCollection(collectionId, data);
        } catch (error) {
            return { success: false, error: String(error) };
        }
    }

    static async addToCollection(
        collectionId: UUID,
        items: CollectionItem | CollectionItem[]
    ): CollectionOperationResponse<"ADD_TO_COLLECTION"> {
        try {
            const collections = await this.getCollectionData();
            const collection = collections.find((e) => e.id === collectionId);
            if (!collection) {
                return { success: false, error: "Collection not found" };
            }

            const itemsToAdd = Array.isArray(items) ? items : [items];
            collection.items.unshift(...itemsToAdd);

            let removedDuplicateCount = 0;
            const { appSetting } = (await browser.storage.local.get("appSetting")) as {
                appSetting?: AppSettingType;
            };
            if (appSetting?.autoRemoveDuplicateUrls) {
                const removeIds = getOlderDuplicateIdsAfterAdd(collection.items);
                if (removeIds.length > 0) {
                    const removeSet = new Set(removeIds);
                    collection.items = collection.items.filter((item) => !removeSet.has(item.id));
                    removedDuplicateCount = removeIds.length;
                    const timestamp = Date.now();
                    collection.updatedAt = timestamp;
                    await this.setCollectionData(
                        collections,
                        [collection],
                        [],
                        removeIds.map((id) => ({ id, deletedAt: timestamp, isItem: true }))
                    );
                }
            }

            if (removedDuplicateCount === 0) {
                await this.setCollectionData(collections, [collection]);
            }
            this.updateRecentlyUsed(collectionId, 0);

            return { success: true, data: { removedDuplicateCount } };
        } catch (error) {
            return { success: false, error: String(error) };
        }
    }

    static async removeFromCollection(
        collectionId: UUID,
        itemId: UUID | UUID[]
    ): CollectionOperationResponse<"REMOVE_FROM_COLLECTION"> {
        try {
            const collections = await this.getCollectionData();
            const collection = collections.find((e) => e.id === collectionId);
            if (!collection) {
                return { success: false, error: "Collection not found." };
            }

            const itemIds = Array.isArray(itemId) ? itemId : [itemId];
            collection.items = collection.items.filter((item) => !itemIds.includes(item.id));

            const timestamp = Date.now();
            await this.setCollectionData(
                collections,
                [collection],
                [],
                itemIds.map((id) => ({ id, deletedAt: timestamp, isItem: true }))
            );
            this.updateRecentlyUsed(collectionId, 0);

            return { success: true };
        } catch (error) {
            return { success: false, error: String(error) };
        }
    }

    /**
     * Updates one item's title, URL, image, note, and row tint.
     * Touches collection `updatedAt` so sync sees the change.
     * Does not change the item's `orderUpdatedAt`, so editing a note does not reorder the row.
     */
    static async updateCollectionItem(
        collectionId: UUID,
        itemId: UUID,
        patch: ItemFieldSnapshot
    ): CollectionOperationResponse<"UPDATE_COLLECTION_ITEM"> {
        try {
            const collections = await this.getCollectionData();
            const collection = collections.find((e) => e.id === collectionId);
            if (!collection) {
                return { success: false, error: "Collection not found." };
            }

            const itemIndex = collection.items.findIndex((entry) => entry.id === itemId);
            const item = collection.items[itemIndex];
            if (!item) {
                return { success: false, error: "Item not found." };
            }

            const previous = snapshotItemFields(item);
            collection.items[itemIndex] = applyItemPatch(item, patch);
            collection.updatedAt = Date.now();

            await this.setCollectionData(collections, [collection]);
            this.updateRecentlyUsed(collectionId, 0);

            return { success: true, data: { previous } };
        } catch (error) {
            return { success: false, error: String(error) };
        }
    }

    /**
     * Removes same-URL duplicates within each listed collection (collections are independent).
     */
    static async removeCollectionDuplicates(
        collectionIds: UUID[],
        keep: DedupeKeep
    ): CollectionOperationResponse<"REMOVE_COLLECTION_DUPLICATES"> {
        try {
            const collections = await this.getCollectionData();
            const idSet = new Set(collectionIds);
            const allRemoveIds: UUID[] = [];
            const written: Collection[] = [];
            let collectionCount = 0;
            const timestamp = Date.now();

            for (const collection of collections) {
                if (!idSet.has(collection.id)) continue;
                const removeIds = getDuplicateItemIdsToRemove(collection.items, keep);
                if (removeIds.length === 0) continue;
                const removeSet = new Set(removeIds);
                collection.items = collection.items.filter((item) => !removeSet.has(item.id));
                collection.updatedAt = timestamp;
                allRemoveIds.push(...removeIds);
                written.push(collection);
                collectionCount += 1;
            }

            if (allRemoveIds.length > 0) {
                await this.setCollectionData(
                    collections,
                    written,
                    [],
                    allRemoveIds.map((id) => ({ id, deletedAt: timestamp, isItem: true }))
                );
                this.updateRecentlyUsed("update");
            }

            return {
                success: true,
                data: { removedCount: allRemoveIds.length, collectionCount },
            };
        } catch (error) {
            return { success: false, error: String(error) };
        }
    }

    static async renameCollection(
        id: UUID,
        newName: string
    ): CollectionOperationResponse<"RENAME_COLLECTION"> {
        try {
            const collections = await this.getCollectionData();
            const collection = collections.find((e) => e.id === id);
            if (!collection) {
                return { success: false, error: "Collection not found" };
            }
            const oldName = collection.title;

            collection.title = newName;
            collection.updatedAt = Date.now();

            await this.setCollectionData(collections, [collection]);
            this.updateRecentlyUsed("update");

            return {
                success: true,
                data: {
                    oldName,
                    newName,
                },
            };
        } catch (error) {
            return { success: false, error: String(error) };
        }
    }

    static async changeCollectionOrder(
        newOrder: UUID[]
    ): CollectionOperationResponse<"CHANGE_COLLECTION_ORDER"> {
        try {
            const collections = await this.getCollectionData();
            const newOrderMap = new Map(newOrder.map((id, index) => [id, index]));
            const timestamp = Date.now();
            const reordered: Collection[] = new Array(collections.length);
            const touched: Collection[] = [];
            collections.forEach((collection, idx) => {
                const index = newOrderMap.get(collection.id);
                if (index !== undefined) {
                    if (idx !== index) {
                        collection.orderUpdatedAt = timestamp;
                        touched.push(collection);
                    }
                    reordered[index] = collection;
                }
            });
            await this.setCollectionData(
                reordered.filter((collection): collection is Collection => Boolean(collection)),
                touched
            );
            return { success: true };
        } catch (error) {
            return { success: false, error: String(error) };
        }
    }

    static async changeCollectionItemOrder(
        colID: UUID,
        newOrder: UUID[]
    ): CollectionOperationResponse<"CHANGE_COLLECTION_ITEM_ORDER"> {
        try {
            const collections = await this.getCollectionData();
            const collection = collections.find((e) => e.id === colID);
            if (!collection) {
                return { success: false, error: "Collection not found." };
            }
            const newOrderMap = new Map(newOrder.map((id, index) => [id, index]));
            const timestamp = Date.now();
            const reorderedItems = new Array(collection.items.length);

            collection.items.forEach((item, idx) => {
                const index = newOrderMap.get(item.id);
                if (index !== undefined) {
                    if (idx !== index) item.orderUpdatedAt = timestamp;
                    reorderedItems[index] = item;
                }
            });
            collection.items = reorderedItems.filter(Boolean);
            await this.setCollectionData(collections, [collection]);
            this.updateRecentlyUsed(colID, 0);

            return { success: true };
        } catch (error) {
            return { success: false, error: String(error) };
        }
    }

    static async deleteAllLocalCollectionsData(): CollectionOperationResponse<"DELETE_ALL_LOCAL_COLLECTIONS_DATA"> {
        try {
            const existing = await this.getCollectionData();
            await collectionStore.persist({
                ordered: [],
                write: [],
                removeIds: existing.map((collection) => collection.id),
                extra: { deletedCollectionData: [] },
            });
            this.updateRecentlyUsed("deleted");
            return { success: true };
        } catch (error) {
            return { success: false, error: String(error) };
        }
    }

    /** Item URLs for the given collections, in library order. Optional item id filter. */
    static async collectCollectionUrls(collectionIds: UUID[], itemIds?: UUID[]): Promise<string[]> {
        const wantCollections = new Set(collectionIds);
        const wantItems = itemIds ? new Set(itemIds) : null;
        const collections = await this.getCollectionData();
        const urls: string[] = [];
        for (const collection of collections) {
            if (!wantCollections.has(collection.id)) continue;
            for (const item of collection.items) {
                if (wantItems && !wantItems.has(item.id)) continue;
                if (item.url) urls.push(item.url);
            }
        }
        return urls;
    }

    /** Copy text for the given collections, in library order. */
    static async formatCollectionsCopy(collectionIds: UUID[], format: string): Promise<string> {
        const wantCollections = new Set(collectionIds);
        const collections = await this.getCollectionData();
        return collections
            .filter((collection) => wantCollections.has(collection.id))
            .map((collection) => formatCopyData(format, collection.items, collection.title))
            .filter(Boolean)
            .join("\n\n");
    }

    static async exportData(): CollectionOperationResponse<"EXPORT_DATA"> {
        try {
            const collections = await this.getCollectionData();
            return { success: true, data: { data: collections } };
        } catch (error) {
            return { success: false, error: String(error) };
        }
    }

    static async importData(data: Collection[]): CollectionOperationResponse<"IMPORT_DATA"> {
        try {
            const collections = await this.getCollectionData();
            const previous = collections.map((collection) => structuredClone(collection));
            const deletedCollectionData = await this.getDeletedCollectionData();
            const parsedData = z.array(collectionSchema).parse(data);
            parsedData.reverse().forEach((newCol) => {
                const existingIndex = collections.findIndex((col) => col.id === newCol.id);
                if (existingIndex >= 0) {
                    const existingItemIds = collections[existingIndex].items.map((e) => e.id);
                    newCol.items.forEach((item) => {
                        if (!existingItemIds.includes(item.id)) {
                            collections[existingIndex].items.unshift(item);
                        }
                    });
                } else {
                    collections.unshift(newCol);
                }
            });
            const { write, removeIds } = selectChangedCollections(previous, collections);
            await collectionStore.persist({
                ordered: collections,
                write,
                removeIds,
                extra: {
                    deletedCollectionData: dropTombstonesForImported(
                        deletedCollectionData,
                        parsedData
                    ),
                },
            });
            this.updateRecentlyUsed("update");
            return { success: true };
        } catch (error) {
            console.error(error);
            return { success: false, error: String(error) };
        }
    }

    static async restoreBackup(): CollectionOperationResponse<"RESTORE_BACKUP"> {
        try {
            const { backup } = (await browser.storage.local.get("backup")) as {
                backup:
                    | Collection[]
                    | { collectionData: Collection[]; deletedCollectionData: DeletedCollection[] }
                    | undefined;
            };
            if (!backup) {
                return { success: false, error: "No backup found" };
            }
            // <= v2.4.2 backup = Collection[];
            // >= v2.4.3 backup = {collectionData: Collection[], deletedCollectionData: DeletedCollection[]
            let parsedCollection: Collection[];
            let parsedDeletedCollection: DeletedCollection[] = [];
            if (Array.isArray(backup)) {
                parsedCollection = z.array(collectionSchema).parse(backup);
            } else {
                parsedCollection = z.array(collectionSchema).parse(backup.collectionData);
                parsedDeletedCollection = z
                    .array(deletedCollectionItemSchema)
                    .parse(backup.deletedCollectionData);
            }
            const previous = await this.getCollectionData();
            const { write, removeIds } = selectChangedCollections(previous, parsedCollection);
            await collectionStore.persist({
                ordered: parsedCollection,
                write,
                removeIds,
                extra: { deletedCollectionData: parsedDeletedCollection },
            });
            this.updateRecentlyUsed("update");
            return { success: true };
        } catch (error) {
            return { success: false, error: String(error) };
        }
    }
    static async createLocalBackup(): CollectionOperationResponse<"CREATE_LOCAL_BACKUP"> {
        try {
            // not member of this class
            const date = await createLocalBackup();
            if (!date) return { success: false, error: "Backup failed" };
            return { success: true, data: { date } };
        } catch (error) {
            return { success: false, error: String(error) };
        }
    }

    /**
     * The delay stays outside the write queue so a recent-list refresh cannot block edits.
     */
    private static updateRecentlyUsed(
        id: UUID | "deleted" | "update",
        delay = this.WAIT_TIME_BEFORE_UPDATING_RECENTLY_USED
    ): void {
        void (async () => {
            if (delay) await wait(delay);
            await collectionStore.run(() => this.applyRecentlyUsed(id));
        })();
    }

    private static async applyRecentlyUsed(id: UUID | "deleted" | "update"): Promise<void> {
        const { recentlyUsedCollections = [] } = (await browser.storage.local.get(
            "recentlyUsedCollections"
        )) as {
            recentlyUsedCollections: UUID[];
        };

        if (id === "deleted") {
            const validIds = new Set(collectionStore.indexEntries().map((entry) => entry.id));
            const updatedList = recentlyUsedCollections.filter((recentId) =>
                validIds.has(recentId)
            );
            await browser.storage.local.set({
                recentlyUsedCollections: updatedList,
            });
            return;
        }
        if (id === "update") {
            // its not called from listener coz UUID value stays same
            // need to call this manually to reflect new name;
            await setAddPageToCollectionContextMenu();
            return;
        }

        const updatedList = [
            id,
            ...recentlyUsedCollections.filter((existingId) => existingId !== id),
        ].slice(0, CONTEXT_MENU_ITEMS_LIMIT);

        await browser.storage.local.set({
            recentlyUsedCollections: updatedList,
        });
    }

    static async updateAppSetting(
        update: Partial<AppSettingType>
    ): CollectionOperationResponse<"SET_APP_SETTING"> {
        const { appSetting } = await browser.storage.local.get("appSetting");
        if (!appSetting) {
            return { success: false, error: "App setting not found" };
        }
        /* Normalize after shallow merge so nested patches never persist a half-object. */
        const { setting } = normalizeAppSetting({
            ...(appSetting as AppSettingType),
            ...update,
        });
        await browser.storage.local.set({ appSetting: setting });
        return { success: true };
    }
}

const isCollectionOperation = (message: unknown): message is CollectionMessage => {
    return typeof message === "object" && message !== null && "type" in message;
};

// something i was trying to do when i had brain issues
// const handleCollectionOperation = async<T extends CollectionOperation["type"]>(
//     message:Extract<CollectionMessage,{type:T}>
// ):Promise<CollectionResponse<Extract<CollectionMessage,{type:T}>>> =>{
//     if(message.type==="RENAME_COLLECTION"){
//     }
//     return {success:false,error:"Unknown operation type"};
// }

browser.runtime.onMessage.addListener(
    async (message: unknown): Promise<MessageResponse<CollectionMessage>> => {
        if (!isCollectionOperation(message)) {
            return { success: false, error: "Invalid message format" };
        }
        try {
            const respond = async (): Promise<MessageResponse<CollectionMessage>> => {
                switch (message.type) {
                    case "MAKE_NEW_COLLECTION":
                        return await CollectionManager.makeNewCollection(
                            message.payload.title,
                            message.payload.items,
                            {
                                activeTabId: message.payload.fillByData?.activeTabId,
                                activeWindowId: message.payload.fillByData?.activeWindowId,
                            }
                        );
                    case "REMOVE_COLLECTIONS":
                        return await CollectionManager.removeCollections(message.payload);
                    case "ADD_TO_COLLECTION":
                        return await CollectionManager.addToCollection(
                            message.payload.collectionId,
                            message.payload.items
                        );
                    case "ADD_TAB_TO_COLLECTION":
                        return await CollectionManager.addTabToCollection(
                            message.payload.collectionId,
                            message.payload.tabId
                        );
                    case "ADD_ALL_TABS_TO_COLLECTION":
                        return await CollectionManager.addAllTabsToCollection(
                            message.payload.collectionId,
                            message.payload.windowId
                        );
                    case "REMOVE_FROM_COLLECTION":
                        return await CollectionManager.removeFromCollection(
                            message.payload.collectionId,
                            message.payload.itemId
                        );
                    case "UPDATE_COLLECTION_ITEM":
                        return await CollectionManager.updateCollectionItem(
                            message.payload.collectionId,
                            message.payload.itemId,
                            {
                                title: message.payload.title,
                                url: message.payload.url,
                                img: message.payload.img,
                                content: message.payload.content,
                                color: message.payload.color,
                            }
                        );
                    case "REMOVE_COLLECTION_DUPLICATES":
                        return await CollectionManager.removeCollectionDuplicates(
                            message.payload.collectionIds,
                            message.payload.keep
                        );
                    case "RENAME_COLLECTION":
                        return await CollectionManager.renameCollection(
                            message.payload.id,
                            message.payload.newName
                        );
                    case "CHANGE_COLLECTION_ORDER":
                        return await CollectionManager.changeCollectionOrder(message.payload);
                    case "CHANGE_COLLECTION_ITEM_ORDER":
                        return await CollectionManager.changeCollectionItemOrder(
                            message.payload.colID,
                            message.payload.newOrder
                        );
                    case "SEARCH_COLLECTIONS": {
                        /* Clone under the queue, then scan outside it so an add is not blocked on the scan. */
                        const collections = await collectionStore.run(async () =>
                            structuredClone(await CollectionManager.getCollectionData())
                        );
                        return {
                            success: true,
                            data: {
                                hits: findDeepCollectionHits(collections, message.payload.query),
                            },
                        };
                    }
                    case "OPEN_COLLECTION_URLS": {
                        const urls = await collectionStore.run(() =>
                            CollectionManager.collectCollectionUrls(
                                message.payload.collectionIds,
                                message.payload.itemIds
                            )
                        );
                        await openStoredUrls(urls, message.payload.target);
                        return { success: true, data: { urlCount: urls.length } };
                    }
                    case "COPY_COLLECTIONS": {
                        const text = await collectionStore.run(() =>
                            CollectionManager.formatCollectionsCopy(
                                message.payload.collectionIds,
                                message.payload.format
                            )
                        );
                        return { success: true, data: { text } };
                    }
                    case "EXPORT_DATA":
                        return await CollectionManager.exportData();
                    case "IMPORT_DATA":
                        return await CollectionManager.importData(message.payload);
                    case "RESTORE_BACKUP":
                        return await CollectionManager.restoreBackup();
                    case "CREATE_LOCAL_BACKUP":
                        return await CollectionManager.createLocalBackup();
                    case "SET_COLLECTIONS_DANGEROUSLY":
                        await collectionStore.run(async () => {
                            const previous = await collectionStore.loadAll();
                            const next = message.payload;
                            const { write, removeIds } = selectChangedCollections(previous, next);
                            const { deletedCollectionData = [] } = (await browser.storage.local.get(
                                "deletedCollectionData"
                            )) as {
                                deletedCollectionData: DeletedCollection[];
                            };
                            await collectionStore.persist({
                                ordered: next,
                                write,
                                removeIds,
                                extra: {
                                    deletedCollectionData: planTombstonesAfterReplace(
                                        deletedCollectionData,
                                        previous,
                                        next
                                    ),
                                },
                            });
                        });
                        return { success: true };
                    case "SET_APP_SETTING":
                        return await CollectionManager.updateAppSetting(message.payload);
                    //
                    case "GOOGLE_DRIVE_LOGIN_STATUS":
                        return {
                            success: true,
                            data: { isLoggedIn: await GoogleAuthService.isLoggedIn() },
                        };
                    case "LOGIN_GOOGLE_DRIVE": {
                        const isLoggedIn = await GoogleAuthService.isLoggedIn();
                        if (isLoggedIn) {
                            return { success: true };
                        }
                        await GoogleAuthService.getValidToken(true);
                        SyncService.setSyncState((prev) => ({ ...prev, status: "unsynced" }));
                        return { success: true };
                    }
                    case "LOGOUT_GOOGLE_DRIVE":
                        await GoogleAuthService.logout();
                        SyncService.setSyncState({
                            status: "not-authenticated",
                            lastSynced: null,
                        });
                        return { success: true };
                    case "GOOGLE_DRIVE_USER_INFO": {
                        const data = await GoogleAuthService.getUserInfo();
                        if (!data) {
                            return { success: true, data: null };
                        }
                        return { success: true, data };
                    }

                    case "GOOGLE_DRIVE_SYNC_NOW": {
                        const isSafe = await SyncService.isSafeToSync();
                        if (isSafe.reason.syncingInProgress) {
                            return { success: false, error: "Syncing in progress" };
                        }
                        await SyncService.syncNow();
                        return { success: true };
                    }
                    case "GET_GOOGLE_DRIVE_SYNC_STATE": {
                        const state = await SyncService.getSyncState();
                        return { success: true, data: state };
                    }
                    case "DELETE_ALL_LOCAL_COLLECTIONS_DATA":
                        return await CollectionManager.deleteAllLocalCollectionsData();
                    case "DELETE_ALL_GDRIVE_SYCNED_COLLECTION_DATA": {
                        await SyncService.clearSyncData();
                        return { success: true };
                    }

                    default:
                        return { success: false, error: "Unknown operation type" };
                }
            };
            const skipsQueue =
                message.type === "SET_APP_SETTING" ||
                message.type.startsWith("GOOGLE_") ||
                message.type.startsWith("GET_GOOGLE") ||
                message.type.startsWith("LOGIN_") ||
                message.type.startsWith("LOGOUT_") ||
                message.type === "DELETE_ALL_GDRIVE_SYCNED_COLLECTION_DATA" ||
                /* These take a short locked read, then finish outside the write queue. */
                message.type === "SEARCH_COLLECTIONS" ||
                message.type === "OPEN_COLLECTION_URLS" ||
                message.type === "COPY_COLLECTIONS";
            if (skipsQueue) return await respond();
            return await collectionStore.run(respond);
        } catch (error) {
            return { success: false, error: String(error) };
        }
    }
);
