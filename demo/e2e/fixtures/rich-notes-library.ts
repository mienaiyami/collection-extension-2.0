import { indexModifiedAt } from "../../src/lib/seed";

/**
 * Library for the note editor spec.
 * "Rich shelf" holds a link with a formatted note, a tinted sticky, and a plain link.
 * "Big shelf" is past the reorder ceiling so it renders through the virtual list,
 * with a note on every fifth row to check measured heights.
 */
export const RICH_NOTES = {
    richShelfId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    richShelfTitle: "Rich shelf",
    bigShelfId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    bigShelfTitle: "Big shelf",
    linkNoteId: "d1d1d1d1-d1d1-4d1d-8d1d-d1d1d1d1d1d1",
    stickyId: "d2d2d2d2-d2d2-4d2d-8d2d-d2d2d2d2d2d2",
    plainId: "d3d3d3d3-d3d3-4d3d-8d3d-d3d3d3d3d3d3",
    bigCount: 260,
} as const;

const now = Date.UTC(2026, 5, 2, 12, 0, 0);

const TINY_PNG =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const text = (value: string, marks?: { type: string; attrs?: Record<string, unknown> }[]) =>
    marks ? { type: "text", text: value, marks } : { type: "text", text: value };

const paragraph = (...content: ReturnType<typeof text>[]) => ({ type: "paragraph", content });

const richNote = {
    type: "doc",
    content: [
        { type: "heading", attrs: { level: 2 }, content: [text("Reading plan")] },
        paragraph(
            text("Start with the "),
            text("migration guide", [{ type: "bold" }]),
            text(", then the "),
            text("API notes", [{ type: "highlight", attrs: { color: "#fef08a" } }]),
            text(".")
        ),
        {
            type: "taskList",
            content: [
                {
                    type: "taskItem",
                    attrs: { checked: true },
                    content: [paragraph(text("Skim the changelog"))],
                },
                {
                    type: "taskItem",
                    attrs: { checked: false },
                    content: [
                        paragraph(
                            text("Try the new router", [
                                { type: "textStyle", attrs: { color: "#2563eb" } },
                            ])
                        ),
                    ],
                },
            ],
        },
        {
            type: "bulletList",
            content: [
                { type: "listItem", content: [paragraph(text("Line six is clipped"))] },
                { type: "listItem", content: [paragraph(text("Line seven is clipped"))] },
            ],
        },
        { type: "image", attrs: { src: TINY_PNG, width: "40%", align: "center" } },
    ],
};

const stickyNote = {
    type: "doc",
    content: [
        paragraph(text("Sticky on the shelf")),
        paragraph(text("Second line of the sticky")),
        paragraph(text("Third line")),
    ],
};

const indexEntry = (collection: {
    id: string;
    title: string;
    items: unknown[];
    createdAt: number;
    updatedAt: number;
    orderUpdatedAt: number;
}) => ({
    id: collection.id,
    title: collection.title,
    itemLen: collection.items.length,
    createdAt: collection.createdAt,
    updatedAt: collection.updatedAt,
    orderUpdatedAt: collection.orderUpdatedAt,
    modifiedAt: indexModifiedAt(collection),
});

/** Storage payload: version 2 index plus both collection records. */
export const buildRichNotesLibrary = (): Record<string, unknown> => {
    const richShelf = {
        id: RICH_NOTES.richShelfId,
        title: RICH_NOTES.richShelfTitle,
        items: [
            {
                id: RICH_NOTES.linkNoteId,
                title: "Framework docs",
                url: "https://example.com/framework",
                img: "",
                createdAt: now,
                orderUpdatedAt: now,
                content: richNote,
                color: "#d5e6f5",
            },
            {
                id: RICH_NOTES.stickyId,
                title: "",
                url: "",
                img: "",
                createdAt: now - 1000,
                orderUpdatedAt: now - 1000,
                content: stickyNote,
                color: "#f4e4c1",
            },
            {
                id: RICH_NOTES.plainId,
                title: "Plain link",
                url: "https://example.com/plain",
                img: "",
                createdAt: now - 2000,
                orderUpdatedAt: now - 2000,
            },
        ],
        createdAt: now,
        updatedAt: now,
        orderUpdatedAt: now,
    };
    const bigItems = Array.from({ length: RICH_NOTES.bigCount }, (_, index) => {
        const hex = index.toString(16).padStart(12, "0");
        const base = {
            id: `f0f0f0f0-f0f0-4f0f-8f0f-${hex}`,
            title: `Big row ${index}`,
            url: `https://example.com/big/${index}`,
            img: "",
            createdAt: now - index * 1000,
            orderUpdatedAt: now - index * 1000,
        };
        return index % 5 === 0 ? { ...base, content: stickyNote, color: "#d7ead8" } : base;
    });
    const bigShelf = {
        id: RICH_NOTES.bigShelfId,
        title: RICH_NOTES.bigShelfTitle,
        items: bigItems,
        createdAt: now - 1,
        updatedAt: now - 1,
        orderUpdatedAt: now - 1,
    };
    return {
        storageVersion: 2,
        collectionIndex: [indexEntry(richShelf), indexEntry(bigShelf)],
        [`collection:${richShelf.id}`]: richShelf,
        [`collection:${bigShelf.id}`]: bigShelf,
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
