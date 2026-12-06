import { getOlderDuplicateIdsAfterAdd } from "@/features/collections/duplicates/dedupe";
import { describe, expect, it } from "vitest";
import type { NoteDoc } from "./note-doc";

const note: NoteDoc = {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: "keep me" }] }],
};

const row = (
    n: number,
    createdAt: number,
    extra: Partial<CollectionItem> = {}
): CollectionItem => ({
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}` as UUID,
    title: `Item ${n}`,
    url: "https://example.com/same",
    img: "",
    createdAt,
    orderUpdatedAt: createdAt,
    ...extra,
});

describe("dedupe keeps noted rows", () => {
    it("does not remove an older row that has a note when the same URL is added", () => {
        const older = row(1, 1, { content: note });
        const newer = row(2, 5);
        expect(getOlderDuplicateIdsAfterAdd([newer, older])).toEqual([]);
    });

    it("still removes an older row that has no note", () => {
        const older = row(1, 1);
        const newer = row(2, 5);
        expect(getOlderDuplicateIdsAfterAdd([newer, older])).toEqual([older.id]);
    });
});
