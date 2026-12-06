import { z } from "zod";

/**
 * Light row fills. Stored as hex so the same swatch reads on either theme.
 * Older builds stored a name; {@link normalizeNoteColor} maps those names to these fills.
 */
export const NOTE_COLOR_PRESETS = ["#f4e4c1", "#d7ead8", "#d5e6f5", "#f6d6dc", "#e7e5e4"] as const;

const legacyNoteColor: Record<string, string> = {
    amber: "#f4e4c1",
    green: "#d7ead8",
    sky: "#d5e6f5",
    rose: "#f6d6dc",
    neutral: "#e7e5e4",
};

/**
 * Starting value for the native color input when the note has no fill.
 * A missing fill is stored as no color and paints with the app background.
 */
export const DEFAULT_NOTE_COLOR = NOTE_COLOR_PRESETS[0];

/**
 * Accepts a stored color name or a hex fill.
 * @returns Lowercase hex, or null when the value is not a fill this app can paint.
 */
export const normalizeNoteColor = (value: unknown): string | null => {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    const legacy = legacyNoteColor[trimmed];
    if (legacy) return legacy;
    if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase();
    return null;
};

/**
 * Text color for a note fill. Light fills get dark text so the row does not follow the app theme.
 */
export const noteTextColor = (fill: string): string => {
    const hex = fill.replace("#", "");
    const red = Number.parseInt(hex.slice(0, 2), 16);
    const green = Number.parseInt(hex.slice(2, 4), 16);
    const blue = Number.parseInt(hex.slice(4, 6), 16);
    const luminance = (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
    return luminance > 0.62 ? "#1c1917" : "#fafaf9";
};

/**
 * Inline style for a surface painted with a note fill: the fill and readable text.
 * Color scheme is left to the app. Setting it here repaints text with the scheme's
 * default (black under a light scheme) for a frame whenever an image node updates.
 */
export const noteFillStyle = (fill: string): { backgroundColor: string; color: string } => {
    return { backgroundColor: fill, color: noteTextColor(fill) };
};

export type NoteMark = {
    type: string;
    attrs?: Record<string, unknown>;
};

export type NoteNode = {
    type: string;
    text?: string;
    attrs?: Record<string, unknown>;
    marks?: NoteMark[];
    content?: NoteNode[];
};

const noteMarkSchema = z.object({
    type: z.string(),
    attrs: z.record(z.string(), z.unknown()).optional(),
});

/**
 * Loose note tree. Node `type` is any string so a newer client's nodes still parse.
 * A failed parse drops the note instead of failing the whole library.
 */
export const noteNodeSchema: z.ZodType<NoteNode> = z.lazy(() =>
    z.object({
        type: z.string(),
        text: z.string().optional(),
        attrs: z.record(z.string(), z.unknown()).optional(),
        marks: z.array(noteMarkSchema).optional(),
        content: z.array(noteNodeSchema).optional(),
    })
);

export const noteDocSchema = z.object({
    type: z.literal("doc"),
    content: z.array(noteNodeSchema).optional(),
});

export type NoteDoc = z.infer<typeof noteDocSchema>;

/**
 * Upper bound on one serialized note document.
 * Checked at save, not in the item schema: a schema failure rejects the whole sync file.
 */
export const MAX_NOTE_CONTENT_LENGTH = 500_000;

/**
 * Editor-only block that asks for an image. It never holds data, so save drops it.
 */
export const IMAGE_PLACEHOLDER_TYPE = "imagePlaceholder";

/** Nodes whose children are blocks, so their text is joined line by line. */
const BLOCK_CONTAINERS = new Set([
    "doc",
    "bulletList",
    "orderedList",
    "taskList",
    "listItem",
    "taskItem",
    "blockquote",
]);

const childText = (node: NoteNode): string => {
    if (node.type === "text") return node.text ?? "";
    if (node.type === "hardBreak") return "\n";
    if (node.type === "image" || node.type === IMAGE_PLACEHOLDER_TYPE) return "";
    return (node.content ?? []).map(childText).join(BLOCK_CONTAINERS.has(node.type) ? "\n" : "");
};

const stripPlaceholderNodes = (nodes: NoteNode[]): NoteNode[] =>
    nodes
        .filter((node) => node.type !== IMAGE_PLACEHOLDER_TYPE)
        .map((node) =>
            node.content ? { ...node, content: stripPlaceholderNodes(node.content) } : node
        );

/** Copy of the document without unfinished image placeholders. */
export const stripImagePlaceholders = (doc: NoteDoc): NoteDoc =>
    doc.content ? { ...doc, content: stripPlaceholderNodes(doc.content) } : doc;

export type NoteImageAlign = "left" | "center" | "right";

/**
 * Stored image width as a CSS length. Only percentages and pixels are kept,
 * because the value comes from synced JSON and lands in a style attribute.
 */
export const noteImageWidth = (attrs: Record<string, unknown> | undefined): string | null => {
    const raw = attrs?.width;
    if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) return `${Math.round(raw)}px`;
    if (typeof raw !== "string") return null;
    const match = raw.trim().match(/^(\d{1,4}(?:\.\d+)?)(%|px)$/);
    if (!match) return null;
    const amount = Number(match[1]);
    if (match[2] === "%") return `${Math.min(100, Math.max(5, amount))}%`;
    return `${amount}px`;
};

/** Stored image alignment, defaulting to center. */
export const noteImageAlign = (attrs: Record<string, unknown> | undefined): NoteImageAlign => {
    const raw = attrs?.align;
    return raw === "left" || raw === "right" ? raw : "center";
};

/** Paragraph or heading alignment when it is one the editor writes. */
export const noteTextAlign = (
    attrs: Record<string, unknown> | undefined
): "left" | "center" | "right" | "justify" | null => {
    const raw = attrs?.textAlign;
    return raw === "left" || raw === "center" || raw === "right" || raw === "justify" ? raw : null;
};

/**
 * Text or highlight color from a mark. Hex and rgb(a) only, since it lands in a style attribute.
 */
export const noteMarkColor = (attrs: Record<string, unknown> | undefined): string | null => {
    const raw = attrs?.color;
    if (typeof raw !== "string") return null;
    const trimmed = raw.trim();
    if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return trimmed;
    if (/^rgba?\(\s*[\d.\s,%]+\)$/.test(trimmed)) return trimmed;
    return null;
};

/**
 * Plain text of a note document for search, copy, and the collapsed row.
 * Top-level blocks are joined with newlines. Images are skipped.
 * Malformed input returns an empty string.
 */
export const getNotePlainText = (doc: unknown): string => {
    const parsed = noteDocSchema.safeParse(doc);
    if (!parsed.success) return "";
    return (parsed.data.content ?? []).map((node) => childText(node)).join("\n");
};

/**
 * First non-empty line of {@link getNotePlainText}.
 * Name sort uses this when the item title is blank.
 */
export const getNoteFirstLine = (doc: unknown): string => {
    const line = getNotePlainText(doc)
        .split("\n")
        .find((row) => row.trim() !== "");
    return line?.trim() ?? "";
};

const nodeHasImage = (node: NoteNode): boolean =>
    node.type === "image" || (node.content ?? []).some(nodeHasImage);

/** True when the document contains an image node. */
export const noteHasImage = (doc: unknown): boolean => {
    const parsed = noteDocSchema.safeParse(doc);
    if (!parsed.success) return false;
    return nodeHasImage(parsed.data);
};

const nodeHasPayload = (node: NoteNode): boolean => {
    if (node.type === "image") return true;
    if (node.type === "text" && (node.text ?? "").trim() !== "") return true;
    return (node.content ?? []).some(nodeHasPayload);
};

/**
 * True when the document has no text and no image.
 * Callers omit `content` on the stored item in that case.
 */
export const isNoteDocEmpty = (doc: unknown): boolean => {
    const parsed = noteDocSchema.safeParse(doc);
    if (!parsed.success) return true;
    return !nodeHasPayload(parsed.data);
};

const imageSources = (node: NoteNode): string[] => {
    const own =
        node.type === "image" && typeof node.attrs?.src === "string" ? [node.attrs.src] : [];
    return [...own, ...(node.content ?? []).flatMap(imageSources)];
};

const isWebUrl = (src: string): boolean => {
    try {
        const { protocol } = new URL(src);
        return protocol === "http:" || protocol === "https:";
    } catch {
        return false;
    }
};

/**
 * Save-time check for a note document.
 * Images are uploads (data URLs under the cap) or embedded http(s) links.
 * `maxImageLength` is the cover-image cap, passed in so this module does not import the editor.
 *
 * @returns An i18n key under `messages`, or null when the document may be stored
 */
export const getNoteDocError = (
    doc: NoteDoc,
    maxImageLength: number
): "messages.noteTooLarge" | "messages.noteImageTooLarge" | "messages.noteImageInvalid" | null => {
    if (JSON.stringify(doc).length > MAX_NOTE_CONTENT_LENGTH) return "messages.noteTooLarge";
    for (const src of imageSources(doc)) {
        if (src.startsWith("data:image/")) {
            if (src.length > maxImageLength) return "messages.noteImageTooLarge";
        } else if (!isWebUrl(src)) {
            return "messages.noteImageInvalid";
        }
    }
    return null;
};

const escapeHtml = (value: string): string =>
    value
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");

const applyMarks = (text: string, marks: NoteMark[] | undefined, asHtml: boolean): string => {
    let rendered = asHtml ? escapeHtml(text) : text;
    for (const mark of marks ?? []) {
        const href = typeof mark.attrs?.href === "string" ? mark.attrs.href : "";
        if (mark.type === "bold")
            rendered = asHtml ? `<strong>${rendered}</strong>` : `**${rendered}**`;
        if (mark.type === "italic") rendered = asHtml ? `<em>${rendered}</em>` : `*${rendered}*`;
        if (mark.type === "strike") rendered = asHtml ? `<s>${rendered}</s>` : `~~${rendered}~~`;
        if (mark.type === "code")
            rendered = asHtml ? `<code>${rendered}</code>` : `\`${rendered}\``;
        if (mark.type === "underline" && asHtml) rendered = `<u>${rendered}</u>`;
        const markColor = noteMarkColor(mark.attrs);
        if (mark.type === "highlight" && asHtml) {
            rendered = markColor
                ? `<mark style="background-color:${markColor}">${rendered}</mark>`
                : `<mark>${rendered}</mark>`;
        }
        if (mark.type === "textStyle" && asHtml && markColor) {
            rendered = `<span style="color:${markColor}">${rendered}</span>`;
        }
        if (mark.type === "link" && href) {
            rendered = asHtml
                ? `<a href="${escapeHtml(href)}">${rendered}</a>`
                : `[${rendered}](${href})`;
        }
    }
    return rendered;
};

const inline = (node: NoteNode, asHtml: boolean): string => {
    if (node.type === "text") return applyMarks(node.text ?? "", node.marks, asHtml);
    if (node.type === "hardBreak") return asHtml ? "<br>" : "\n";
    if (node.type === "image") {
        const src = typeof node.attrs?.src === "string" ? node.attrs.src : "";
        if (!src) return "";
        if (!asHtml) return `![](${src})`;
        const width = noteImageWidth(node.attrs);
        return `<img src="${escapeHtml(src)}" alt=""${width ? ` style="width:${width}"` : ""}>`;
    }
    return (node.content ?? []).map((child) => inline(child, asHtml)).join("");
};

const alignStyle = (node: NoteNode): string => {
    const align = noteTextAlign(node.attrs);
    return align ? ` style="text-align:${align}"` : "";
};

const block = (node: NoteNode, asHtml: boolean): string => {
    if (node.type === IMAGE_PLACEHOLDER_TYPE) return "";
    const inner = inline(node, asHtml);
    if (node.type === "heading") {
        const rawLevel = typeof node.attrs?.level === "number" ? node.attrs.level : 1;
        const level = Math.min(6, Math.max(1, rawLevel));
        if (asHtml) return `<h${level}${alignStyle(node)}>${inner}</h${level}>`;
        return `${"#".repeat(Math.min(level, 6))} ${inner}`;
    }
    if (node.type === "taskList") {
        const body = (node.content ?? [])
            .map((item) => {
                const done = item.attrs?.checked === true;
                const text = (item.content ?? [])
                    .map((child) => block(child, asHtml))
                    .join(asHtml ? "" : "\n");
                if (!asHtml) return `- [${done ? "x" : " "}] ${text}`;
                return `<li><input type="checkbox" disabled${done ? " checked" : ""}> ${text}</li>`;
            })
            .join(asHtml ? "" : "\n");
        return asHtml ? `<ul>${body}</ul>` : body;
    }
    if (node.type === "blockquote") {
        const quoted = (node.content ?? [])
            .map((child) => block(child, asHtml))
            .join(asHtml ? "" : "\n");
        return asHtml ? `<blockquote>${quoted}</blockquote>` : quoted.replaceAll(/^/gm, "> ");
    }
    if (node.type === "codeBlock") {
        const code = (node.content ?? []).map((child) => child.text ?? "").join("");
        return asHtml ? `<pre><code>${escapeHtml(code)}</code></pre>` : `\`\`\`\n${code}\n\`\`\``;
    }
    if (node.type === "bulletList" || node.type === "orderedList") {
        const items = node.content ?? [];
        const body = items
            .map((item, index) => {
                const text = (item.content ?? [])
                    .map((child) => block(child, asHtml))
                    .join(asHtml ? "" : "\n");
                if (asHtml) return `<li>${text}</li>`;
                const marker = node.type === "orderedList" ? `${index + 1}. ` : "- ";
                return `${marker}${text}`;
            })
            .join(asHtml ? "" : "\n");
        if (!asHtml) return body;
        const tag = node.type === "orderedList" ? "ol" : "ul";
        return `<${tag}>${body}</${tag}>`;
    }
    if (node.type === "horizontalRule") return asHtml ? "<hr>" : "---";
    if (node.type === "paragraph" || node.type === "listItem") {
        return asHtml ? `<p${alignStyle(node)}>${inner}</p>` : inner;
    }
    return inner;
};

const renderNote = (doc: unknown, asHtml: boolean): string => {
    const parsed = noteDocSchema.safeParse(doc);
    if (!parsed.success) return "";
    return (parsed.data.content ?? [])
        .map((node) => block(node, asHtml))
        .filter((part) => part !== "")
        .join(asHtml ? "" : "\n\n");
};

/**
 * Markdown for the note copy action.
 * Malformed documents return an empty string.
 */
export const noteToMarkdown = (doc: unknown): string => renderNote(doc, false);

/**
 * HTML for a rich-text clipboard copy. Text is escaped. Only marks this editor writes are wrapped.
 */
export const noteToHtml = (doc: unknown): string => renderNote(doc, true);
