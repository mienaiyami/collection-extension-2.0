import type { NoteDoc } from "@/features/collections/item/note-doc";
import { describe, expect, it, vi } from "vitest";
import { SyncService } from "./SyncService";

vi.mock("webextension-polyfill", () => ({
    default: {
        alarms: {
            clear: () => undefined,
            onAlarm: { addListener: () => undefined },
        },
        storage: {
            local: {
                onChanged: { addListener: () => undefined },
            },
        },
        runtime: {
            onMessage: { addListener: () => undefined },
        },
    },
}));

const note = (text: string): NoteDoc => ({
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

const itemId = "11111111-1111-4111-8111-111111111111" as UUID;
const collectionId = "22222222-2222-4222-8222-222222222222" as UUID;
const onlyLocalId = "33333333-3333-4333-8333-333333333333" as UUID;

const item = (text: string | null, orderUpdatedAt: number): CollectionItem => {
    const row: CollectionItem = {
        id: itemId,
        title: "Docs",
        url: "https://example.com",
        img: "",
        createdAt: 1,
        orderUpdatedAt,
    };
    if (text) row.content = note(text);
    return row;
};

const collection = (updatedAt: number, items: CollectionItem[]): Collection => ({
    id: collectionId,
    title: "Shelf",
    items,
    createdAt: 1,
    updatedAt,
    orderUpdatedAt: 1,
});

describe("SyncService.mergeCollection note fields", () => {
    it("keeps the newer collection's note and a cleared note", () => {
        const newerLocal = SyncService.mergeCollection(
            collection(10, [item("local", 1)]),
            collection(4, [item("remote", 3)]),
            new Map()
        );
        expect(newerLocal.items[0]?.content).toEqual(note("local"));
        expect(newerLocal.items[0]?.orderUpdatedAt).toBe(3);

        const cleared = SyncService.mergeCollection(
            collection(10, [item(null, 1)]),
            collection(4, [item("remote", 1)]),
            new Map()
        );
        expect(cleared.items[0]).not.toHaveProperty("content");
    });

    it("keeps the remote item when timestamps tie, and keeps a local-only id", () => {
        const tied = SyncService.mergeCollection(
            collection(5, [item("local", 1)]),
            collection(5, [item("remote", 1)]),
            new Map()
        );
        expect(tied.items[0]?.content).toEqual(note("remote"));

        const localOnly: CollectionItem = {
            id: onlyLocalId,
            title: "",
            url: "",
            img: "",
            createdAt: 2,
            orderUpdatedAt: 2,
            content: note("sticky"),
            color: "amber",
        };
        const merged = SyncService.mergeCollection(
            collection(3, [item("local", 1), localOnly]),
            collection(9, [item("remote", 1)]),
            new Map()
        );
        expect(merged.items.map((row) => row.id)).toContain(onlyLocalId);
    });
});
