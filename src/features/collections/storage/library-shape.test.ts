import { describe, expect, it, vi } from "vitest";
import {
    COLLECTION_BLOB_KEY,
    COLLECTION_INDEX_KEY,
    type CollectionIndexEntry,
    LIBRARY_STORAGE_VERSION,
    type LibraryStorage,
    STORAGE_VERSION_KEY,
    collectionRecordKey,
    decideSyncLibraryVersions,
    dropTombstonesForImported,
    migrateStoredLibrary,
    planSyncLibraryWrite,
    planTombstonesAfterReplace,
    projectIndex,
    selectChangedCollections,
} from "./library-shape";

vi.mock("webextension-polyfill", () => ({
    default: {},
}));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}` as UUID;

const makeCollection = (n: number, title = `Collection ${n}`): Collection => ({
    id: id(n),
    title,
    items: [
        {
            id: id(1000 + n),
            title: `Item ${n}`,
            url: `https://example.com/${n}`,
            img: "",
            createdAt: n,
            orderUpdatedAt: n,
        },
    ],
    createdAt: n,
    updatedAt: n,
    orderUpdatedAt: n,
});

const memoryStorage = (
    initial: Record<string, unknown> = {}
): LibraryStorage & {
    snapshot: () => Record<string, unknown>;
} => {
    const area = new Map<string, unknown>(Object.entries(initial));
    return {
        snapshot: () => Object.fromEntries(area),
        async get(keys) {
            const out: Record<string, unknown> = {};
            for (const key of keys) {
                if (area.has(key)) out[key] = area.get(key);
            }
            return out;
        },
        async set(values) {
            for (const [key, value] of Object.entries(values)) area.set(key, value);
        },
        async remove(keys) {
            for (const key of keys) area.delete(key);
        },
    };
};

describe("selectChangedCollections / projectIndex", () => {
    it("writes only collections whose JSON changed and lists removed ids", () => {
        const first = makeCollection(1);
        const second = makeCollection(2);
        const renamed = { ...first, title: "Renamed" };
        const third = makeCollection(3);
        const diff = selectChangedCollections([first, second], [renamed, third]);
        expect(diff.write.map((collection) => collection.id)).toEqual([first.id, third.id]);
        expect(diff.removeIds).toEqual([second.id]);
    });

    it("reuses index entries for collections that were not written", () => {
        const first = makeCollection(1);
        const second = makeCollection(2);
        const previous = [first, second].map((collection) => ({
            id: collection.id,
            title: collection.title,
            itemLen: 1,
            createdAt: collection.createdAt,
            updatedAt: collection.updatedAt,
            orderUpdatedAt: collection.orderUpdatedAt,
            modifiedAt: collection.updatedAt,
        })) satisfies CollectionIndexEntry[];
        const renamed = { ...second, title: "After" };
        const projected = projectIndex([second.id, first.id], previous, [renamed]);
        expect(projected.map((entry) => entry.id)).toEqual([second.id, first.id]);
        expect(projected[0]?.title).toBe("After");
        expect(projected[1]?.title).toBe(first.title);
    });
});

describe("planSyncLibraryWrite", () => {
    it("keeps an untouched collection when a merge edits, adds, and removes others", () => {
        const kept = makeCollection(1, "Kept");
        const edited = makeCollection(2, "Before");
        const removed = makeCollection(3, "Gone");
        const added = makeCollection(4, "Added");
        const editedNext = { ...edited, title: "After", updatedAt: edited.updatedAt + 1 };
        const previousIndex = [kept, edited, removed].map((collection) => ({
            id: collection.id,
            title: collection.title,
            itemLen: 1,
            createdAt: collection.createdAt,
            updatedAt: collection.updatedAt,
            orderUpdatedAt: collection.orderUpdatedAt,
            modifiedAt: collection.updatedAt,
        }));
        const plan = planSyncLibraryWrite(
            [kept, edited, removed],
            [kept, editedNext, added],
            previousIndex
        );
        expect(plan.removeIds).toEqual([removed.id]);
        expect(plan.write.map((collection) => collection.id).sort()).toEqual(
            [edited.id, added.id].sort()
        );
        expect(plan.index.map((entry) => entry.id)).toEqual([kept.id, edited.id, added.id]);
        expect(plan.index.find((entry) => entry.id === kept.id)?.title).toBe("Kept");
        expect(plan.index.find((entry) => entry.id === edited.id)?.title).toBe("After");
    });
});

describe("migrateStoredLibrary", () => {
    it("commits the version only after the index matches, then drops the blob", async () => {
        const collections = [makeCollection(1), makeCollection(2)];
        const storage = memoryStorage({ [COLLECTION_BLOB_KEY]: collections });
        const result = await migrateStoredLibrary(storage);
        expect(result).toBe("migrated");
        const snap = storage.snapshot();
        expect(snap[STORAGE_VERSION_KEY]).toBe(LIBRARY_STORAGE_VERSION);
        expect(snap[COLLECTION_BLOB_KEY]).toBeUndefined();
        expect(snap[collectionRecordKey(collections[0].id)]).toMatchObject({
            title: "Collection 1",
        });
        const index = snap[COLLECTION_INDEX_KEY] as { id: string }[];
        expect(index.map((entry) => entry.id)).toEqual(
            collections.map((collection) => collection.id)
        );
    });

    it("leaves the blob authoritative when the version write fails", async () => {
        const collections = [makeCollection(1)];
        const storage = memoryStorage({ [COLLECTION_BLOB_KEY]: collections });
        const failing: LibraryStorage = {
            get: (keys) => storage.get(keys),
            remove: (keys) => storage.remove(keys),
            set: async (values) => {
                if (STORAGE_VERSION_KEY in values) throw new Error("disk full");
                await storage.set(values);
            },
        };
        await expect(migrateStoredLibrary(failing)).rejects.toThrow("disk full");
        expect(storage.snapshot()[COLLECTION_BLOB_KEY]).toEqual(collections);
        expect(storage.snapshot()[STORAGE_VERSION_KEY]).toBeUndefined();

        const retry = await migrateStoredLibrary(storage);
        expect(retry).toBe("migrated");
        expect(storage.snapshot()[COLLECTION_BLOB_KEY]).toBeUndefined();
        expect(storage.snapshot()[STORAGE_VERSION_KEY]).toBe(LIBRARY_STORAGE_VERSION);
    });

    it("stays on the blob when parsing fails", async () => {
        const storage = memoryStorage({ [COLLECTION_BLOB_KEY]: [{ title: "not a collection" }] });
        const result = await migrateStoredLibrary(storage);
        expect(result).toBe("stayed-on-blob");
        expect(storage.snapshot()[STORAGE_VERSION_KEY]).toBeUndefined();
        expect(storage.snapshot()[COLLECTION_BLOB_KEY]).toBeDefined();
    });

    it("keeps stored timestamps when moving a collection off the blob", async () => {
        const collection = makeCollection(4);
        collection.updatedAt = 50;
        collection.orderUpdatedAt = 60;
        collection.items[0] = {
            ...collection.items[0],
            createdAt: 40,
            orderUpdatedAt: 41,
        };
        const storage = memoryStorage({ [COLLECTION_BLOB_KEY]: [collection] });
        expect(await migrateStoredLibrary(storage)).toBe("migrated");
        expect(storage.snapshot()[collectionRecordKey(collection.id)]).toMatchObject({
            createdAt: collection.createdAt,
            updatedAt: 50,
            orderUpdatedAt: 60,
            items: [{ createdAt: 40, orderUpdatedAt: 41 }],
        });
    });

    it("removes a leftover blob once the version is already committed", async () => {
        const storage = memoryStorage({
            [STORAGE_VERSION_KEY]: LIBRARY_STORAGE_VERSION,
            [COLLECTION_INDEX_KEY]: [],
            [COLLECTION_BLOB_KEY]: [makeCollection(1)],
        });
        expect(await migrateStoredLibrary(storage)).toBe("already");
        expect(storage.snapshot()[COLLECTION_BLOB_KEY]).toBeUndefined();
    });
});

describe("decideSyncLibraryVersions", () => {
    it("merges an unversioned Drive file once the local library has committed", () => {
        expect(
            decideSyncLibraryVersions({
                localCommitted: true,
                remoteExists: true,
                remoteLibraryVersion: undefined,
            })
        ).toBe("merge");
    });

    it("merges when Drive is already the committed version", () => {
        expect(
            decideSyncLibraryVersions({
                localCommitted: true,
                remoteExists: true,
                remoteLibraryVersion: LIBRARY_STORAGE_VERSION,
            })
        ).toBe("merge");
    });

    it("uploads when Drive has no file and the local library has committed", () => {
        expect(
            decideSyncLibraryVersions({
                localCommitted: true,
                remoteExists: false,
                remoteLibraryVersion: undefined,
            })
        ).toBe("upload");
    });

    it("blocks a numbered Drive version this client does not commit", () => {
        expect(
            decideSyncLibraryVersions({
                localCommitted: true,
                remoteExists: true,
                remoteLibraryVersion: 1,
            })
        ).toBe("block-remote");
        expect(
            decideSyncLibraryVersions({
                localCommitted: true,
                remoteExists: true,
                remoteLibraryVersion: LIBRARY_STORAGE_VERSION + 1,
            })
        ).toBe("block-remote");
    });

    it("blocks while the local library is still the uncommitted blob", () => {
        expect(
            decideSyncLibraryVersions({
                localCommitted: false,
                remoteExists: true,
                remoteLibraryVersion: LIBRARY_STORAGE_VERSION,
            })
        ).toBe("block-local");
        expect(
            decideSyncLibraryVersions({
                localCommitted: false,
                remoteExists: true,
                remoteLibraryVersion: undefined,
            })
        ).toBe("block-local");
        expect(
            decideSyncLibraryVersions({
                localCommitted: false,
                remoteExists: false,
                remoteLibraryVersion: undefined,
            })
        ).toBe("block-local");
    });
});

describe("dropTombstonesForImported", () => {
    it("drops tombstones for a restored collection and its links", () => {
        const restored = makeCollection(1);
        const otherId = id(9);
        const kept = dropTombstonesForImported(
            [
                { id: restored.id, deletedAt: 1 },
                { id: restored.items[0].id, deletedAt: 1, isItem: true },
                { id: otherId, deletedAt: 1 },
            ],
            [restored]
        );
        expect(kept.map((tombstone) => tombstone.id)).toEqual([otherId]);
    });
});

describe("planTombstonesAfterReplace", () => {
    it("drops tombstones for rows that are present and adds them for rows that left", () => {
        const kept = makeCollection(1);
        const removed = makeCollection(2);
        const restored = makeCollection(3);
        const next = [{ ...kept, items: [] }];
        const tombstones = planTombstonesAfterReplace(
            [
                { id: restored.id, deletedAt: 1 },
                { id: kept.items[0].id, deletedAt: 1, isItem: true },
            ],
            [kept, removed],
            [...next, restored]
        );
        const ids = tombstones.map((tombstone) => tombstone.id);
        expect(ids).toContain(removed.id);
        expect(ids).toContain(removed.items[0].id);
        expect(ids).toContain(kept.items[0].id);
        expect(ids).not.toContain(restored.id);
        expect(ids).not.toContain(kept.id);
    });
});
