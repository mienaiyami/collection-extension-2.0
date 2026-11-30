import { toCollectionOrderItem } from "@/features/collections/search-sort/logic";
import { collectionSchema } from "@/utils";
import { z } from "zod";

/** Committed library layout. Absent or any other value means the single `collectionData` blob is still authoritative. */
export const LIBRARY_STORAGE_VERSION = 2;

export const STORAGE_VERSION_KEY = "storageVersion";
export const COLLECTION_INDEX_KEY = "collectionIndex";
export const COLLECTION_BLOB_KEY = "collectionData";

/**
 * How many collection records go in one `storage.local.set` during migration.
 * One set of the whole library can stall the worker; a killed worker retries from the blob
 * because {@link STORAGE_VERSION_KEY} is written only after every chunk is checked.
 * Upgrade path: size chunks by byte length if a single record is still too large to write.
 */
export const MIGRATION_RECORD_CHUNK = 20;

/** Storage key for one collection record. The id is the collection id. */
export const collectionRecordKey = (collectionId: UUID): string => `collection:${collectionId}`;

/** True for a per-collection record key, not the index or the legacy blob. */
export const isCollectionRecordKey = (storageKey: string): boolean =>
    storageKey.startsWith("collection:");

export type CollectionIndexEntry = ReturnType<typeof toCollectionOrderItem>;

/**
 * Minimal storage surface so migration can be tested without the extension API.
 * `get` returns only keys that are present.
 */
export type LibraryStorage = {
    get: (keys: string[]) => Promise<Record<string, unknown>>;
    set: (values: Record<string, unknown>) => Promise<void>;
    remove: (keys: string[]) => Promise<void>;
};

export type MigrateLibraryResult = "migrated" | "already" | "empty" | "stayed-on-blob";

/**
 * Stored on `syncState.error` when the Drive file's library version is not the committed one.
 * The page maps this code to a short explanation and a next step.
 */
export const SYNC_LIBRARY_VERSION_MISMATCH = "library-version-mismatch";

/**
 * Stored on `syncState.error` when sync is refused because the local library has not committed.
 * The page maps this code to a short explanation and a next step.
 */
export const SYNC_LIBRARY_NOT_UPDATED = "library-not-updated";

export type SyncVersionDecision = "merge" | "upload" | "block-remote" | "block-local";

/** Local commit state and the Drive file version passed to {@link decideSyncLibraryVersions}. */
export type SyncVersionInput = {
    /** True after {@link STORAGE_VERSION_KEY} is the committed library version. */
    localCommitted: boolean;
    /** False when Drive has no sync file. */
    remoteExists: boolean;
    /** Absent on a file written before versions existed. */
    remoteLibraryVersion: number | undefined;
};

/**
 * Whether this client may exchange its library with the Drive file.
 *
 * A missing `remoteLibraryVersion` is a file written before versions existed.
 * Its collection array is still the payload this client uploads, so a committed
 * local library may merge it and stamp {@link LIBRARY_STORAGE_VERSION}.
 * Upgrade path: when that payload shape changes, stop treating a missing version as mergeable.
 * Any numbered version other than the committed one is refused, and an uncommitted
 * local library (the blob is still authoritative) never syncs.
 */
export const decideSyncLibraryVersions = (input: SyncVersionInput): SyncVersionDecision => {
    if (!input.localCommitted) return "block-local";
    if (!input.remoteExists) return "upload";
    if (input.remoteLibraryVersion === undefined) return "merge";
    if (input.remoteLibraryVersion !== LIBRARY_STORAGE_VERSION) return "block-remote";
    return "merge";
};

/**
 * Removes tombstones whose ids an import is putting back.
 * A tombstone that stays behind makes the next sync delete the restored collection or link.
 */
export const dropTombstonesForImported = (
    tombstones: DeletedCollection[],
    imported: Collection[]
): DeletedCollection[] => {
    const restoredIds = new Set<UUID>();
    for (const collection of imported) {
        restoredIds.add(collection.id);
        for (const item of collection.items) restoredIds.add(item.id);
    }
    return tombstones.filter((tombstone) => !restoredIds.has(tombstone.id));
};

/**
 * Tombstones after replacing the whole stored set.
 * Ids in `next` are present again, so their tombstones are dropped.
 * Ids that were in `previous` and are absent from `next` are marked deleted,
 * so a later sync does not put them back.
 */
export const planTombstonesAfterReplace = (
    tombstones: DeletedCollection[],
    previous: Collection[],
    next: Collection[]
): DeletedCollection[] => {
    const kept = dropTombstonesForImported(tombstones, next);
    const presentIds = new Set<UUID>();
    for (const collection of next) {
        presentIds.add(collection.id);
        for (const item of collection.items) presentIds.add(item.id);
    }
    const deletedAt = Date.now();
    const removed: DeletedCollection[] = [];
    const keptIds = new Set(kept.map((tombstone) => tombstone.id));
    for (const collection of previous) {
        if (!presentIds.has(collection.id) && !keptIds.has(collection.id)) {
            removed.push({ id: collection.id, deletedAt });
        }
        for (const item of collection.items) {
            if (!presentIds.has(item.id) && !keptIds.has(item.id)) {
                removed.push({ id: item.id, deletedAt, isItem: true });
            }
        }
    }
    return [...kept, ...removed];
};

/**
 * Records whose JSON changed, and ids present before but missing after.
 * Used by bulk replace (sync, import, restore) so unchanged collections are not written.
 */
export const selectChangedCollections = (
    previous: Collection[],
    next: Collection[]
): { write: Collection[]; removeIds: UUID[] } => {
    const previousJson = new Map(
        previous.map((collection) => [collection.id, JSON.stringify(collection)])
    );
    const nextIds = new Set(next.map((collection) => collection.id));
    const write = next.filter(
        (collection) => previousJson.get(collection.id) !== JSON.stringify(collection)
    );
    const removeIds = previous
        .filter((collection) => !nextIds.has(collection.id))
        .map((collection) => collection.id);
    return { write, removeIds };
};

/**
 * Diff a sync merge against the snapshot that was cloned before the upload.
 * Untouched collections stay in the index. Removed ids are the only record deletes.
 */
export const planSyncLibraryWrite = (
    previous: Collection[],
    merged: Collection[],
    previousIndex: CollectionIndexEntry[]
): {
    ordered: Collection[];
    write: Collection[];
    removeIds: UUID[];
    index: CollectionIndexEntry[];
} => {
    const { write, removeIds } = selectChangedCollections(previous, merged);
    return {
        ordered: merged,
        write,
        removeIds,
        index: projectIndex(
            merged.map((collection) => collection.id),
            previousIndex,
            write
        ),
    };
};

/**
 * Index in `order`, reusing previous entries and replacing any collection that was just written.
 * Ids with no entry are skipped (the record was never stored).
 */
export const projectIndex = (
    order: UUID[],
    previous: CollectionIndexEntry[],
    written: Collection[]
): CollectionIndexEntry[] => {
    const entryById = new Map(previous.map((entry) => [entry.id, entry]));
    for (const collection of written) {
        entryById.set(collection.id, toCollectionOrderItem(collection));
    }
    const projected: CollectionIndexEntry[] = [];
    for (const collectionId of order) {
        const entry = entryById.get(collectionId);
        if (entry) projected.push(entry);
    }
    return projected;
};

const sameIds = (index: CollectionIndexEntry[], collections: Collection[]): boolean => {
    if (index.length !== collections.length) return false;
    return index.every((entry, indexPos) => entry.id === collections[indexPos]?.id);
};

const isIndex = (value: unknown): value is CollectionIndexEntry[] =>
    Array.isArray(value) &&
    value.every((entry) => entry && typeof entry === "object" && typeof entry.id === "string");

/**
 * Moves a legacy `collectionData` blob to per-collection records plus an index.
 *
 * The blob stays authoritative until {@link STORAGE_VERSION_KEY} is set, so a worker
 * killed mid-way retries from the blob on the next start. Callers do not need the page to be open.
 *
 * @returns `stayed-on-blob` when the blob cannot be parsed or the index read-back does not match.
 * @throws {Error} When the version write fails. The blob is still the stored source.
 */
export const migrateStoredLibrary = async (
    storage: LibraryStorage
): Promise<MigrateLibraryResult> => {
    const root = await storage.get([STORAGE_VERSION_KEY, COLLECTION_BLOB_KEY]);
    if (root[STORAGE_VERSION_KEY] === LIBRARY_STORAGE_VERSION) {
        if (root[COLLECTION_BLOB_KEY] !== undefined) {
            await storage.remove([COLLECTION_BLOB_KEY]);
        }
        return "already";
    }

    if (!Array.isArray(root[COLLECTION_BLOB_KEY])) {
        await storage.set({
            [STORAGE_VERSION_KEY]: LIBRARY_STORAGE_VERSION,
            [COLLECTION_INDEX_KEY]: [],
        });
        return "empty";
    }

    const parsed = z.array(collectionSchema).safeParse(root[COLLECTION_BLOB_KEY]);
    if (!parsed.success) {
        console.error("Collection library migration left the blob in place", parsed.error);
        return "stayed-on-blob";
    }

    const collections = parsed.data;
    for (let offset = 0; offset < collections.length; offset += MIGRATION_RECORD_CHUNK) {
        const chunk = collections.slice(offset, offset + MIGRATION_RECORD_CHUNK);
        const values: Record<string, unknown> = {};
        for (const collection of chunk) {
            values[collectionRecordKey(collection.id)] = collection;
        }
        await storage.set(values);
    }

    const index = collections.map((collection) => toCollectionOrderItem(collection));
    await storage.set({ [COLLECTION_INDEX_KEY]: index });
    const written = await storage.get([COLLECTION_INDEX_KEY]);
    if (
        !isIndex(written[COLLECTION_INDEX_KEY]) ||
        !sameIds(written[COLLECTION_INDEX_KEY], collections)
    ) {
        console.error("Collection index read-back did not match the blob; blob left in place");
        return "stayed-on-blob";
    }

    await storage.set({ [STORAGE_VERSION_KEY]: LIBRARY_STORAGE_VERSION });
    await storage.remove([COLLECTION_BLOB_KEY]);
    return "migrated";
};
