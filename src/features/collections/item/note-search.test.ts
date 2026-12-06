import {
    filterAndSortItems,
    findDeepCollectionHits,
} from "@/features/collections/search-sort/logic";
import { describe, expect, it } from "vitest";
import type { NoteDoc } from "./note-doc";

const note = (text: string): NoteDoc => ({
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

const item = (n: number, title: string, extra: Partial<CollectionItem> = {}): CollectionItem => ({
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}` as UUID,
    title,
    url: `https://example.com/${n}`,
    img: "",
    createdAt: n,
    orderUpdatedAt: n,
    ...extra,
});

describe("note search and name sort", () => {
    const noted = item(1, "Docs", { content: note("lantern phrase") });
    const sticky = item(2, "", {
        url: "",
        content: note("Amber header"),
        color: "amber",
    });
    const map = new Map([noted, sticky].map((row) => [row.id, row]));

    it("matches note text in the item list and in deep search", () => {
        expect(filterAndSortItems([noted.id, sticky.id], map, "lantern", "default", "asc")).toEqual(
            [noted.id]
        );
        const collection: Collection = {
            id: "00000000-0000-4000-8000-000000000099" as UUID,
            title: "Shelf",
            items: [noted],
            createdAt: 1,
            updatedAt: 1,
            orderUpdatedAt: 1,
        };
        expect(findDeepCollectionHits([collection], "lantern")).toEqual([
            { id: collection.id, matchedViaItems: true },
        ]);
    });

    it("sorts a blank title by the first note line", () => {
        expect(filterAndSortItems([noted.id, sticky.id], map, "", "name", "asc")).toEqual([
            sticky.id,
            noted.id,
        ]);
    });
});
