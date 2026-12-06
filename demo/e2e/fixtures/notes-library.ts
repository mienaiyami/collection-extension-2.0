import { indexModifiedAt } from "../../src/lib/seed";

/**
 * Small library for the notes spec.
 * One ordinary link and one non-http link, neither with a note, so the suite can
 * show that existing rows still render before a note is added.
 */
export const NOTES_LIBRARY = {
    collectionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    title: "Shelf",
    docsId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    docsTitle: "Docs",
    docsUrl: "https://example.com/docs",
    internalId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    internalTitle: "Internal",
    internalUrl: "chrome://extensions",
} as const;

const now = Date.UTC(2026, 5, 2, 12, 0, 0);

/** Storage payload: version 2 index plus one collection record. */
export const buildNotesLibrary = (): Record<string, unknown> => {
    const collection = {
        id: NOTES_LIBRARY.collectionId,
        title: NOTES_LIBRARY.title,
        items: [
            {
                id: NOTES_LIBRARY.docsId,
                title: NOTES_LIBRARY.docsTitle,
                url: NOTES_LIBRARY.docsUrl,
                img: "",
                createdAt: now,
                orderUpdatedAt: now,
            },
            {
                id: NOTES_LIBRARY.internalId,
                title: NOTES_LIBRARY.internalTitle,
                url: NOTES_LIBRARY.internalUrl,
                img: "",
                createdAt: now - 1000,
                orderUpdatedAt: now - 1000,
            },
        ],
        createdAt: now,
        updatedAt: now,
        orderUpdatedAt: now,
    };
    return {
        storageVersion: 2,
        collectionIndex: [
            {
                id: collection.id,
                title: collection.title,
                itemLen: collection.items.length,
                createdAt: collection.createdAt,
                updatedAt: collection.updatedAt,
                orderUpdatedAt: collection.orderUpdatedAt,
                modifiedAt: indexModifiedAt(collection),
            },
        ],
        [`collection:${collection.id}`]: collection,
        deletedCollectionData: [],
        recentlyUsedCollections: [],
        appSetting: {
            version: 1,
            font: { size: 16, family: "Inter" },
            copyDataFormat: "{{url}}",
            autoRemoveDuplicateUrls: false,
            collectionListView: {
                searchMode: "title",
                sortBy: "default",
                sortDir: "asc",
                filtersOpen: false,
            },
            collectionItemView: {
                sortBy: "default",
                sortDir: "asc",
                filtersOpen: false,
            },
        },
    };
};
