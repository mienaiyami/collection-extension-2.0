import { describe, expect, it } from "vitest";
import {
    MAX_NOTE_CONTENT_LENGTH,
    type NoteDoc,
    getNoteDocError,
    getNoteFirstLine,
    getNotePlainText,
    isNoteDocEmpty,
    noteDocSchema,
    noteHasImage,
    noteToHtml,
    noteToMarkdown,
    stripImagePlaceholders,
} from "./note-doc";

const doc = (content: NoteDoc["content"]): NoteDoc => ({ type: "doc", content });

describe("getNotePlainText", () => {
    it("joins paragraphs, keeps hard breaks, and skips images", () => {
        const text = getNotePlainText(
            doc([
                {
                    type: "paragraph",
                    content: [
                        { type: "text", text: "Hello " },
                        { type: "text", text: "bold", marks: [{ type: "bold" }] },
                        { type: "hardBreak" },
                        { type: "text", text: "next" },
                    ],
                },
                {
                    type: "paragraph",
                    content: [
                        { type: "text", text: "Second" },
                        { type: "image", attrs: { src: "data:image/png;base64,qq" } },
                    ],
                },
                { type: "futureBlock", content: [{ type: "text", text: "kept" }] },
            ])
        );
        expect(text).toBe("Hello bold\nnext\nSecond\nkept");
    });

    it("returns empty text for malformed input", () => {
        expect(getNotePlainText(null)).toBe("");
        expect(getNotePlainText({ type: "doc", content: "nope" })).toBe("");
        expect(getNotePlainText({ content: [] })).toBe("");
    });
});

describe("note emptiness and first line", () => {
    it("treats whitespace as empty and an image as content", () => {
        expect(
            isNoteDocEmpty(doc([{ type: "paragraph", content: [{ type: "text", text: "  " }] }]))
        ).toBe(true);
        expect(
            isNoteDocEmpty(doc([{ type: "image", attrs: { src: "data:image/png;base64,aa" } }]))
        ).toBe(false);
        expect(noteHasImage(doc([{ type: "paragraph" }]))).toBe(false);
        expect(
            noteHasImage(doc([{ type: "image", attrs: { src: "data:image/png;base64,aa" } }]))
        ).toBe(true);
    });

    it("uses the first non-empty line", () => {
        expect(
            getNoteFirstLine(
                doc([
                    { type: "paragraph" },
                    { type: "paragraph", content: [{ type: "text", text: "  Lead" }] },
                ])
            )
        ).toBe("Lead");
    });
});

describe("getNoteDocError", () => {
    it("rejects an over-long document, an over-long upload, and a non-web image", () => {
        const image = doc([
            { type: "image", attrs: { src: `data:image/png;base64,${"a".repeat(20)}` } },
        ]);
        expect(getNoteDocError(image, 10)).toBe("messages.noteImageTooLarge");
        expect(
            getNoteDocError(
                doc([{ type: "image", attrs: { src: "https://example.com/a.png" } }]),
                100
            )
        ).toBe(null);
        expect(
            getNoteDocError(doc([{ type: "image", attrs: { src: "javascript:alert(1)" } }]), 100)
        ).toBe("messages.noteImageInvalid");
        const huge = doc([
            {
                type: "paragraph",
                content: [{ type: "text", text: "x".repeat(MAX_NOTE_CONTENT_LENGTH) }],
            },
        ]);
        expect(getNoteDocError(huge, 100)).toBe("messages.noteTooLarge");
        expect(
            getNoteDocError(
                doc([{ type: "paragraph", content: [{ type: "text", text: "ok" }] }]),
                100
            )
        ).toBe(null);
    });
});

describe("noteToMarkdown", () => {
    it("wraps bold text and a heading", () => {
        expect(
            noteToMarkdown(
                doc([
                    {
                        type: "heading",
                        attrs: { level: 2 },
                        content: [{ type: "text", text: "Title", marks: [{ type: "bold" }] }],
                    },
                ])
            )
        ).toBe("## **Title**");
    });
});

describe("nested blocks and placeholders", () => {
    it("puts each list item on its own line", () => {
        expect(
            getNotePlainText(
                doc([
                    {
                        type: "bulletList",
                        content: [
                            {
                                type: "listItem",
                                content: [
                                    { type: "paragraph", content: [{ type: "text", text: "one" }] },
                                ],
                            },
                            {
                                type: "listItem",
                                content: [
                                    { type: "paragraph", content: [{ type: "text", text: "two" }] },
                                ],
                            },
                        ],
                    },
                ])
            )
        ).toBe("one\ntwo");
    });

    it("drops image placeholders before save", () => {
        const stripped = stripImagePlaceholders(
            doc([
                { type: "imagePlaceholder" },
                { type: "blockquote", content: [{ type: "imagePlaceholder" }] },
            ])
        );
        expect(stripped).toEqual(doc([{ type: "blockquote", content: [] }]));
    });

    it("writes task items and image width to copy formats", () => {
        const note = doc([
            {
                type: "taskList",
                content: [
                    {
                        type: "taskItem",
                        attrs: { checked: true },
                        content: [{ type: "paragraph", content: [{ type: "text", text: "ship" }] }],
                    },
                ],
            },
            { type: "image", attrs: { src: "https://example.com/a.png", width: "50%" } },
        ]);
        expect(noteToMarkdown(note)).toBe("- [x] ship\n\n![](https://example.com/a.png)");
        expect(noteToHtml(note)).toContain('style="width:50%"');
    });
});

describe("noteDocSchema", () => {
    it("drops a document whose shape is not a doc", () => {
        expect(noteDocSchema.safeParse({ type: "paragraph" }).success).toBe(false);
    });
});
