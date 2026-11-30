import {
    COLLECTION_BLOB_KEY,
    COLLECTION_INDEX_KEY,
    type CollectionIndexEntry,
    type LibraryStorage,
    STORAGE_VERSION_KEY,
    collectionRecordKey,
    isCollectionRecordKey,
    migrateStoredLibrary,
    projectIndex,
} from "@/features/collections/storage/library-shape";
import browser from "webextension-polyfill";

export type PersistLibrary = {
    /** Full library order after the mutation. */
    ordered: Collection[];
    /** Records that must be written. Unlisted records stay as they are. */
    write: Collection[];
    removeIds?: UUID[];
    /** Other storage keys to include in the same set, such as sync state. */
    extra?: Record<string, unknown>;
};

/**
 * Serialized access to the collection library in the extension worker.
 * The in-memory cache is dropped when the worker stops; storage is the source of truth.
 * The queue also closes the old get-then-set race where two operations could overwrite each other.
 */
let queue: Promise<void> = Promise.resolve();
let depth = 0;
let readyDone = false;
let generation = 0;
let mode: "index" | "blob" = "blob";
let index: CollectionIndexEntry[] = [];
let records = new Map<UUID, Collection>();
let recordsLoaded = false;
/* True while this module is the caller of storage.local.set/remove, so that echo is not treated as an outside write. */
let applyingOwnWrite = false;
/* Storage changed outside this queue (another writer, or a write this process has not cached yet). */
let indexStale = false;

browser.storage.local.onChanged.addListener((changes) => {
    if (applyingOwnWrite) return;
    const outsideWrite =
        changes[COLLECTION_INDEX_KEY] ||
        changes[STORAGE_VERSION_KEY] ||
        changes[COLLECTION_BLOB_KEY] ||
        Object.keys(changes).some((key) => isCollectionRecordKey(key));
    if (!outsideWrite) return;
    indexStale = true;
    recordsLoaded = false;
});

const browserStorage = (): LibraryStorage => ({
    async get(keys) {
        return (await browser.storage.local.get(keys)) as Record<string, unknown>;
    },
    async set(values) {
        await browser.storage.local.set(values);
    },
    async remove(keys) {
        await browser.storage.local.remove(keys);
    },
});

const loadBlob = async (): Promise<Collection[]> => {
    const stored = (await browser.storage.local.get(COLLECTION_BLOB_KEY)) as {
        collectionData?: Collection[];
    };
    return Array.isArray(stored.collectionData) ? stored.collectionData : [];
};

const hydrateIndex = async (): Promise<void> => {
    const stored = (await browser.storage.local.get(COLLECTION_INDEX_KEY)) as {
        collectionIndex?: CollectionIndexEntry[];
    };
    index = Array.isArray(stored.collectionIndex) ? stored.collectionIndex : [];
    records = new Map();
    recordsLoaded = false;
};

const migrateBody = async (): Promise<void> => {
    const result = await migrateStoredLibrary(browserStorage());
    if (result === "stayed-on-blob") {
        mode = "blob";
        const blob = await loadBlob();
        records = new Map(blob.map((collection) => [collection.id, collection]));
        index = projectIndex(
            blob.map((collection) => collection.id),
            [],
            blob
        );
        recordsLoaded = true;
    } else {
        mode = "index";
        await hydrateIndex();
    }
    readyDone = true;
    indexStale = false;
};

const refreshFromStorage = async (): Promise<void> => {
    if (mode === "blob") {
        const blob = await loadBlob();
        records = new Map(blob.map((collection) => [collection.id, collection]));
        index = projectIndex(
            blob.map((collection) => collection.id),
            [],
            blob
        );
        recordsLoaded = true;
    } else {
        await hydrateIndex();
    }
    indexStale = false;
};

/**
 * Runs `task` after migration, one at a time.
 * Re-enters when a collection operation calls another, so the queue is not held twice.
 */
const run = <T>(task: () => Promise<T>): Promise<T> => {
    if (depth > 0) return task();
    const execute = async () => {
        depth += 1;
        try {
            if (!readyDone) await migrateBody();
            if (indexStale) await refreshFromStorage();
            return await task();
        } finally {
            depth -= 1;
        }
    };
    const pending = queue.then(execute, execute);
    queue = pending.then(
        () => undefined,
        () => undefined
    );
    return pending;
};

const assertQueue = (): void => {
    if (depth === 0) {
        throw new Error("Collection store access must run inside collectionStore.run");
    }
};

/**
 * Returns every collection in index order.
 *
 * @throws {Error} Outside {@link collectionStore.run}, or when an index id has no record.
 */
const loadAll = async (): Promise<Collection[]> => {
    assertQueue();
    if (mode === "blob") {
        if (!recordsLoaded) {
            const blob = await loadBlob();
            records = new Map(blob.map((collection) => [collection.id, collection]));
            recordsLoaded = true;
        }
        return index
            .map((entry) => records.get(entry.id))
            .filter((collection): collection is Collection => collection !== undefined);
    }
    if (recordsLoaded) {
        return index
            .map((entry) => records.get(entry.id))
            .filter((collection): collection is Collection => collection !== undefined);
    }
    const keys = index.map((entry) => collectionRecordKey(entry.id));
    const stored = keys.length
        ? ((await browser.storage.local.get(keys)) as Record<string, Collection>)
        : {};
    records = new Map();
    const ordered: Collection[] = [];
    for (const entry of index) {
        const record = stored[collectionRecordKey(entry.id)];
        if (!record) {
            throw new Error(`Collection index entry ${entry.id} has no stored record`);
        }
        records.set(entry.id, record);
        ordered.push(record);
    }
    recordsLoaded = true;
    return ordered;
};

/**
 * Writes `write` plus the index when order or entries changed.
 * Record deletes happen after the index set, so a crash cannot leave the index pointing at a removed record.
 *
 * @throws {Error} Outside {@link collectionStore.run}, or when storage rejects the write.
 */
const persist = async (change: PersistLibrary): Promise<void> => {
    assertQueue();
    const removeIds = change.removeIds ?? [];
    if (mode === "blob") {
        const values: Record<string, unknown> = {
            [COLLECTION_BLOB_KEY]: change.ordered,
            ...change.extra,
        };
        applyingOwnWrite = true;
        try {
            await browser.storage.local.set(values);
        } finally {
            // clear on a microtask so the storage event for this write is still ignored
            queueMicrotask(() => {
                applyingOwnWrite = false;
            });
        }
        records = new Map(change.ordered.map((collection) => [collection.id, collection]));
        index = projectIndex(
            change.ordered.map((collection) => collection.id),
            [],
            change.ordered
        );
        recordsLoaded = true;
        generation += 1;
        return;
    }

    for (const id of removeIds) records.delete(id);
    for (const collection of change.write) records.set(collection.id, collection);
    const nextIndex = projectIndex(
        change.ordered.map((collection) => collection.id),
        index,
        change.write
    );
    const values: Record<string, unknown> = { ...change.extra };
    if (JSON.stringify(nextIndex) !== JSON.stringify(index)) {
        values[COLLECTION_INDEX_KEY] = nextIndex;
    }
    for (const collection of change.write) {
        values[collectionRecordKey(collection.id)] = collection;
    }
    applyingOwnWrite = true;
    try {
        if (Object.keys(values).length > 0) {
            await browser.storage.local.set(values);
        }
        if (removeIds.length > 0) {
            await browser.storage.local.remove(removeIds.map((id) => collectionRecordKey(id)));
        }
    } finally {
        // clear on a microtask so the storage event for this write is still ignored
        queueMicrotask(() => {
            applyingOwnWrite = false;
        });
    }
    index = nextIndex;
    recordsLoaded = true;
    if (Object.keys(values).length > 0 || removeIds.length > 0) {
        generation += 1;
    }
};

export const collectionStore = {
    /** Bumps when a persist finishes. Sync uses it to drop a merge that overlapped a local edit. */
    get generation() {
        return generation;
    },
    /** False until the first {@link run} finishes migration. Storage listeners should ignore library events before that. */
    isReady: (): boolean => readyDone,
    run,
    loadAll,
    persist,
    /** Index currently in memory. Only valid inside {@link run}. */
    indexEntries: (): CollectionIndexEntry[] => {
        assertQueue();
        return index;
    },
};
