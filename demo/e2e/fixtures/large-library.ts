import { indexModifiedAt } from "../../src/lib/seed";

/**
 * Library large enough that the collection list windows, with duplicate titles,
 * duplicate links, and one deep-search token that is not a collection title.
 * This is the end-to-end dataset. The demo tours keep their own small seed.
 */

const uid = (n: number): string => `f0000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

const now = Date.UTC(2026, 5, 1, 12, 0, 0);

/** Ids and titles the large-library spec asserts against. */
export const LARGE_LIBRARY = {
    fillerCount: 210,
    bulkId: uid(1),
    quietId: uid(2),
    twinAId: uid(3),
    twinBId: uid(4),
    tailId: uid(5),
    twinTitle: "Twin Shelf",
    bulkTitle: "Bulk Dupes",
    quietTitle: "Quiet Notes",
    tailTitle: "Tail Marker",
    deepToken: "lantern-quartz-991",
    sharedUrl: "https://example.com/shared-bookmark",
    sharedOldTitle: "Shared Old",
    sharedMidTitle: "Shared Mid",
    sharedNewTitle: "Shared New",
} as const;

type Item = {
    id: string;
    title: string;
    url: string;
    img: string;
    createdAt: number;
    orderUpdatedAt: number;
};

type CollectionRecord = {
    id: string;
    title: string;
    items: Item[];
    createdAt: number;
    updatedAt: number;
    orderUpdatedAt: number;
};

const link = (n: number, title: string, url: string, createdAt: number): Item => ({
    id: uid(10_000 + n),
    title,
    url,
    img: "",
    createdAt,
    orderUpdatedAt: createdAt,
});

const collection = (
    id: string,
    title: string,
    items: Item[],
    createdAt: number
): CollectionRecord => ({
    id,
    title,
    items,
    createdAt,
    updatedAt: createdAt,
    orderUpdatedAt: createdAt,
});

/** Index row: no link bodies. `modifiedAt` is the latest collection or link timestamp. */
const indexEntry = (row: CollectionRecord) => ({
    id: row.id,
    title: row.title,
    itemLen: row.items.length,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    orderUpdatedAt: row.orderUpdatedAt,
    modifiedAt: indexModifiedAt(row),
});

/**
 * Storage payload for the large-library spec.
 * Order starts with the bulk collection so it is on screen, and ends with a tail row the window must scroll to reach.
 */
export const buildLargeLibraryStorage = (): Record<string, unknown> => {
    const bulkItems: Item[] = [
        link(1, LARGE_LIBRARY.sharedOldTitle, LARGE_LIBRARY.sharedUrl, now - 30_000),
        link(2, LARGE_LIBRARY.sharedMidTitle, LARGE_LIBRARY.sharedUrl, now - 20_000),
        link(3, LARGE_LIBRARY.sharedNewTitle, LARGE_LIBRARY.sharedUrl, now - 10_000),
    ];
    for (let n = 0; n < 240; n++) {
        bulkItems.push(link(100 + n, `Bulk link ${n}`, `https://example.com/bulk/${n}`, now - n));
    }

    const quiet = collection(
        LARGE_LIBRARY.quietId,
        LARGE_LIBRARY.quietTitle,
        [
            link(
                4,
                "Plain note",
                `https://example.com/notes/${LARGE_LIBRARY.deepToken}`,
                now - 5_000
            ),
        ],
        now - 4_000
    );
    const twinA = collection(
        LARGE_LIBRARY.twinAId,
        LARGE_LIBRARY.twinTitle,
        [link(5, "Twin A link", "https://example.com/twin/a", now - 4_000)],
        now - 3_000
    );
    const twinB = collection(
        LARGE_LIBRARY.twinBId,
        LARGE_LIBRARY.twinTitle,
        [link(6, "Twin B link", "https://example.com/twin/b", now - 3_000)],
        now - 2_000
    );
    const fillers: CollectionRecord[] = [];
    for (let n = 0; n < LARGE_LIBRARY.fillerCount; n++) {
        const createdAt = now - 100_000 - n;
        fillers.push(
            collection(
                uid(100 + n),
                `Shelf ${String(n).padStart(3, "0")}`,
                [link(1_000 + n, `Shelf link ${n}`, `https://example.com/shelf/${n}`, createdAt)],
                createdAt
            )
        );
    }
    const tail = collection(
        LARGE_LIBRARY.tailId,
        LARGE_LIBRARY.tailTitle,
        [link(7, "Tail link", "https://example.com/tail", now - 1_000)],
        now - 1
    );
    const bulk = collection(LARGE_LIBRARY.bulkId, LARGE_LIBRARY.bulkTitle, bulkItems, now);
    const collections = [bulk, quiet, twinA, twinB, ...fillers, tail];

    return {
        storageVersion: 2,
        collectionIndex: collections.map(indexEntry),
        ...Object.fromEntries(collections.map((row) => [`collection:${row.id}`, row])),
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
