import { collectionItemSchema, formatCopyData, syncDataSchema } from "@/utils";
import { describe, expect, it, vi } from "vitest";
import type { NoteDoc } from "./note-doc";

vi.mock("webextension-polyfill", () => ({
    default: {},
}));

const itemId = "11111111-1111-4111-8111-111111111111" as UUID;
const collectionId = "22222222-2222-4222-8222-222222222222" as UUID;

const legacy = {
    title: "Docs",
    url: "https://example.com",
    img: "",
    id: itemId,
    createdAt: 10,
    orderUpdatedAt: 20,
};

const note: NoteDoc = {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: "Remember {{note}}" }] }],
};

describe("collectionItemSchema notes", () => {
    it("keeps a legacy item to the same keys", () => {
        const parsed = collectionItemSchema.parse(legacy);
        expect(parsed).toStrictEqual(legacy);
        expect(Object.keys(parsed)).toEqual([
            "title",
            "url",
            "img",
            "id",
            "createdAt",
            "orderUpdatedAt",
        ]);
    });

    it("keeps a valid note and drops a bad note or color without throwing", () => {
        expect(
            collectionItemSchema.parse({ ...legacy, content: note, color: "amber" })
        ).toMatchObject({
            content: note,
            color: "#f4e4c1",
        });
        const dropped = collectionItemSchema.parse({
            ...legacy,
            content: { type: "paragraph" },
            color: "purple",
        });
        expect(dropped).not.toHaveProperty("content");
        expect(dropped).not.toHaveProperty("color");
    });

    it("parses a sync file when one item has a bad note", () => {
        const parsed = syncDataSchema.parse({
            collectionData: [
                {
                    id: collectionId,
                    title: "Shelf",
                    items: [{ ...legacy, content: { type: "nope" } }],
                    createdAt: 1,
                    updatedAt: 1,
                    orderUpdatedAt: 1,
                },
            ],
            deletedCollectionData: [],
            timestamp: 1,
        });
        expect(parsed.collectionData[0]?.items[0]).not.toHaveProperty("content");
    });
});

describe("formatCopyData notes", () => {
    const link = { ...legacy, content: note };
    const sticky = {
        ...legacy,
        id: "33333333-3333-4333-8333-333333333333" as UUID,
        title: "",
        url: "",
        content: note,
    };

    it("skips an empty URL unless the format asks for the note, and does not expand tokens inside fields", () => {
        expect(formatCopyData("{{url}}", [link, sticky], "Shelf")).toBe("https://example.com");
        expect(formatCopyData("{{i}}. {{note}}", [sticky, link], "Shelf")).toBe(
            "1. Remember {{note}}\n2. Remember {{note}}"
        );
        expect(formatCopyData("{{title}}", [link], "Shelf")).toBe("Docs");
    });
});
