import { describe, expect, it } from "vitest";
import { applyItemPatch, snapshotItemFields, validateItemDraft } from "./edit-item";
import type { NoteDoc } from "./note-doc";

const text = (value: string): NoteDoc => ({
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: value }] }],
});

const base = (): CollectionItem => ({
    id: "11111111-1111-4111-8111-111111111111",
    title: "Internal",
    url: "chrome://extensions",
    img: "",
    createdAt: 1,
    orderUpdatedAt: 2,
});

describe("validateItemDraft", () => {
    it("keeps an unchanged non-http URL when a note is added", () => {
        const result = validateItemDraft({
            title: "Internal",
            url: "chrome://extensions",
            img: "",
            content: text("why"),
            color: "amber",
            storedUrl: "chrome://extensions",
        });
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.patch.url).toBe("chrome://extensions");
        expect(result.patch.color).toBe("#f4e4c1");
        expect(result.patch.content).toEqual(text("why"));
    });

    it("allows an empty URL only when the note has text, and stores a tint", () => {
        const empty = validateItemDraft({
            title: "",
            url: "",
            img: "",
            content: text("   "),
            color: null,
            storedUrl: "",
        });
        expect(empty).toEqual({ ok: false, errorKey: "messages.noteNeedsText" });

        const sticky = validateItemDraft({
            title: "",
            url: "",
            img: "",
            content: text("header"),
            color: null,
            storedUrl: "",
        });
        expect(sticky.ok).toBe(true);
        if (!sticky.ok) return;
        expect(sticky.patch.url).toBe("");
        expect(sticky.patch.color).toBeNull();
    });

    it("keeps the tint when a note gains a URL", () => {
        const result = validateItemDraft({
            title: "Docs",
            url: "https://example.com/a",
            img: "",
            content: text("header"),
            color: "rose",
            storedUrl: "",
        });
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.patch.url).toBe("https://example.com/a");
        expect(result.patch.color).toBe("#f6d6dc");
    });
});

describe("applyItemPatch", () => {
    it("sets and clears note fields and snapshots the previous values", () => {
        const withNote = applyItemPatch(base(), {
            title: "Internal",
            url: "chrome://extensions",
            img: "",
            content: text("why"),
            color: null,
        });
        expect(snapshotItemFields(withNote).content).toEqual(text("why"));
        expect(withNote).not.toHaveProperty("color");
        const cleared = applyItemPatch(withNote, {
            ...snapshotItemFields(withNote),
            content: null,
        });
        expect(cleared).not.toHaveProperty("content");
    });
});
