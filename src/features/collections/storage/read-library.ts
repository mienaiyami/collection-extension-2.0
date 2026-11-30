import { toCollectionOrderItem } from "@/features/collections/search-sort/logic";
import {
    COLLECTION_BLOB_KEY,
    COLLECTION_INDEX_KEY,
    type CollectionIndexEntry,
    LIBRARY_STORAGE_VERSION,
    STORAGE_VERSION_KEY,
    collectionRecordKey,
} from "@/features/collections/storage/library-shape";

/**
 * Page-side view of the library. The worker owns writes; this module only reads
 * `storage.local` so the panel does not keep every collection record in React.
 */
let pageMode: "index" | "blob" = "blob";
let blobCollections: Collection[] = [];

const storage = () => window.browser.storage.local;

/**
 * Loads the list the collection screen can render.
 * Index mode reads the index only. Blob mode (migration could not commit) keeps the array
 * in this module so opening one collection does not depend on React holding it.
 */
export const loadPageLibraryIndex = async (): Promise<CollectionIndexEntry[]> => {
    const root = (await storage().get([
        STORAGE_VERSION_KEY,
        COLLECTION_INDEX_KEY,
        COLLECTION_BLOB_KEY,
    ])) as {
        storageVersion?: number;
        collectionIndex?: CollectionIndexEntry[];
        collectionData?: Collection[];
    };
    if (root.storageVersion === LIBRARY_STORAGE_VERSION && Array.isArray(root.collectionIndex)) {
        pageMode = "index";
        blobCollections = [];
        return root.collectionIndex;
    }
    pageMode = "blob";
    blobCollections = Array.isArray(root.collectionData) ? root.collectionData : [];
    return blobCollections.map((collection) => toCollectionOrderItem(collection));
};

/** One collection for the item screen or a row action. */
export const readPageCollection = async (collectionId: UUID): Promise<Collection | undefined> => {
    if (pageMode === "blob") {
        return blobCollections.find((collection) => collection.id === collectionId);
    }
    const key = collectionRecordKey(collectionId);
    const stored = (await storage().get(key)) as Record<string, Collection | undefined>;
    return stored[key];
};

/** Several collections, for open/copy/dedupe of a selection. Missing ids are omitted. */
export const readPageCollections = async (collectionIds: UUID[]): Promise<Collection[]> => {
    if (collectionIds.length === 0) return [];
    if (pageMode === "blob") {
        const want = new Set(collectionIds);
        return blobCollections.filter((collection) => want.has(collection.id));
    }
    const keys = collectionIds.map((collectionId) => collectionRecordKey(collectionId));
    const stored = (await storage().get(keys)) as Record<string, Collection | undefined>;
    const loaded: Collection[] = [];
    for (const collectionId of collectionIds) {
        const record = stored[collectionRecordKey(collectionId)];
        if (record) loaded.push(record);
    }
    return loaded;
};
