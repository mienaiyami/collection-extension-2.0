import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NoteBody } from "./NoteBody";
import type { NoteDoc } from "./note-doc";

const doc = (content: NoteDoc["content"]): NoteDoc => ({ type: "doc", content });

describe("NoteBody", () => {
    it("renders a safe link and embedded images, and skips unsafe sources", () => {
        const html = renderToStaticMarkup(
            <NoteBody
                content={doc([
                    {
                        type: "paragraph",
                        content: [
                            {
                                type: "text",
                                text: "docs",
                                marks: [{ type: "link", attrs: { href: "https://example.com/a" } }],
                            },
                            {
                                type: "text",
                                text: "bad",
                                marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }],
                            },
                        ],
                    },
                    { type: "image", attrs: { src: "https://example.com/a.png", width: "40%" } },
                    { type: "image", attrs: { src: "data:image/png;base64,aaaa" } },
                    { type: "image", attrs: { src: "javascript:alert(1)" } },
                ])}
            />
        );
        expect(html).toContain('href="https://example.com/a"');
        expect(html).not.toContain("javascript:");
        expect(html).toContain("https://example.com/a.png");
        expect(html).toContain("width:40%");
        expect(html).toContain("data:image/png;base64,aaaa");
    });

    it("renders links as text in the list preview", () => {
        const html = renderToStaticMarkup(
            <NoteBody
                preview
                content={doc([
                    {
                        type: "paragraph",
                        content: [
                            {
                                type: "text",
                                text: "docs",
                                marks: [{ type: "link", attrs: { href: "https://example.com/a" } }],
                            },
                        ],
                    },
                ])}
            />
        );
        expect(html).not.toContain("<a");
        expect(html).toContain("docs");
    });

    it("keeps safe colors and alignment, and drops style injection", () => {
        const html = renderToStaticMarkup(
            <NoteBody
                content={doc([
                    {
                        type: "paragraph",
                        attrs: { textAlign: "center" },
                        content: [
                            {
                                type: "text",
                                text: "red",
                                marks: [{ type: "textStyle", attrs: { color: "#dc2626" } }],
                            },
                            {
                                type: "text",
                                text: "evil",
                                marks: [
                                    {
                                        type: "highlight",
                                        attrs: { color: "red;background:url(x)" },
                                    },
                                ],
                            },
                        ],
                    },
                    {
                        type: "taskList",
                        content: [
                            {
                                type: "taskItem",
                                attrs: { checked: true },
                                content: [
                                    {
                                        type: "paragraph",
                                        content: [{ type: "text", text: "done" }],
                                    },
                                ],
                            },
                        ],
                    },
                    { type: "imagePlaceholder" },
                ])}
            />
        );
        expect(html).toContain("text-align:center");
        expect(html).toContain("color:#dc2626");
        expect(html).not.toContain("url(x)");
        expect(html).toContain('data-type="taskList"');
        expect(html).toContain("checked");
    });
});
