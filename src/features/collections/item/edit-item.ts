import {
    type NoteDoc,
    getNoteDocError,
    getNotePlainText,
    isNoteDocEmpty,
    normalizeNoteColor,
    stripImagePlaceholders,
} from "./note-doc";

/**
 * Max length for stored image data URLs (upload). Larger files bloat extension
 * storage and Google Drive sync — reject before persisting.
 */
export const MAX_ITEM_IMAGE_DATA_URL_LENGTH = 400_000;

/** Turns the handful of entities that show up in a page title into characters. */
const decodeHtmlEntities = (value: string): string =>
    value
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'");

/**
 * Schemes allowed for remote/extension cover images (not `data:` — handled separately).
 * Allowlist avoids incomplete blocklists (`javascript:` / `vbscript:` / executable `data:`).
 */
const SAFE_ITEM_IMAGE_PROTOCOLS = new Set([
    "http:",
    "https:",
    "chrome-extension:",
    "moz-extension:",
    "safari-web-extension:",
    "edge-extension:",
]);

/**
 * Visible label for a pasted page link.
 * Uses the document title when the page can be read, otherwise the site name.
 */
export const linkTitleForUrl = async (pageUrl: string): Promise<string> => {
    const parsed = parseItemUrl(pageUrl);
    if (!parsed) return pageUrl.trim();
    const siteName = new URL(parsed).hostname.replace(/^www\./, "");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
        const response = await fetch(parsed, { signal: controller.signal });
        const html = (await response.text()).slice(0, 80_000);
        const match = html.match(/<title[^>]*>([^<]*)<\/title>/i);
        const title = decodeHtmlEntities(match?.[1]?.replace(/\s+/g, " ").trim() ?? "");
        return title || siteName;
    } catch {
        return siteName;
    } finally {
        clearTimeout(timer);
    }
};

/**
 * Parses and normalizes a page URL for a collection item.
 * Only `http:` / `https:` are accepted so saved links stay safe to open in tabs.
 * Returns `null` when the string is empty, not absolute, or not http(s).
 */
export const parseItemUrl = (raw: string): string | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
        const url = new URL(trimmed);
        if (url.protocol !== "http:" && url.protocol !== "https:") return null;
        return url.toString();
    } catch {
        return null;
    }
};

/**
 * Returns a cover image URL safe to assign to `<img src>`, or `null` if unsafe/empty.
 * Allows size-capped `data:image/…` uploads and {@link SAFE_ITEM_IMAGE_PROTOCOLS}.
 */
export const getSafeItemImageSrc = (raw: string): string | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith("data:image/")) {
        return trimmed.length <= MAX_ITEM_IMAGE_DATA_URL_LENGTH ? trimmed : null;
    }
    try {
        const url = new URL(trimmed);
        if (!SAFE_ITEM_IMAGE_PROTOCOLS.has(url.protocol)) return null;
        return url.toString();
    } catch {
        return null;
    }
};

/**
 * Whether an image field value may be saved: empty (clear) or {@link getSafeItemImageSrc}.
 */
export const isValidItemImageSrc = (raw: string): boolean => {
    if (!raw.trim()) return true;
    return getSafeItemImageSrc(raw) !== null;
};

/**
 * First image {@link File} from clipboard/drag {@link DataTransfer}, if any.
 */
export const getImageFileFromDataTransfer = (
    data: DataTransfer | null | undefined
): File | null => {
    if (!data) return null;
    for (const item of Array.from(data.items)) {
        if (item.kind === "file" && item.type.startsWith("image/")) {
            return item.getAsFile();
        }
    }
    for (const file of Array.from(data.files)) {
        if (file.type.startsWith("image/")) return file;
    }
    return null;
};

/** Fields the edit dialog writes back onto one collection item. Null clears the optional field. */
export type ItemFieldSnapshot = {
    title: string;
    url: string;
    img: string;
    content: NoteDoc | null;
    /** Hex fill, or null when the row has no tint. */
    color: string | null;
};

/**
 * Copies the editable fields, using null when an optional note field is absent.
 * Undo sends this snapshot back through the same update message.
 */
export const snapshotItemFields = (item: CollectionItem): ItemFieldSnapshot => ({
    title: item.title,
    url: item.url,
    img: item.img,
    content: item.content ?? null,
    color: item.color ?? null,
});

/**
 * Returns the item with the snapshot applied.
 * Null `content` or `color` leaves the key off so a cleared note is not stored.
 */
export const applyItemPatch = (item: CollectionItem, patch: ItemFieldSnapshot): CollectionItem => {
    const next: CollectionItem = {
        id: item.id,
        title: patch.title,
        url: patch.url,
        img: patch.img,
        createdAt: item.createdAt,
        orderUpdatedAt: item.orderUpdatedAt,
    };
    if (patch.content) next.content = patch.content;
    if (patch.color) next.color = patch.color;
    return next;
};

export type ItemDraftInput = {
    title: string;
    url: string;
    img: string;
    content: NoteDoc | null;
    color: string | null;
    /** URL already stored on the item. Empty when the dialog is creating a row. */
    storedUrl: string;
};

export type ItemDraftErrorKey =
    | "messages.invalidItemImage"
    | "messages.invalidItemUrl"
    | "messages.noteNeedsText"
    | "messages.noteTooLarge"
    | "messages.noteImageTooLarge"
    | "messages.noteImageInvalid";

export type ItemDraftResult =
    | { ok: true; patch: ItemFieldSnapshot }
    | { ok: false; errorKey: ItemDraftErrorKey };

/**
 * Normalizes the edit dialog before it is sent to the worker.
 * A URL that did not change is kept even when it is not http(s), so an existing
 * internal page can gain a note. An empty URL is allowed only when the note has text.
 * A tint is kept only when one was chosen. No fill leaves the row and the editor on the app background.
 */
export const validateItemDraft = (draft: ItemDraftInput): ItemDraftResult => {
    const trimmedImg = draft.img.trim();
    const safeImg = trimmedImg === "" ? "" : getSafeItemImageSrc(draft.img);
    if (safeImg === null) return { ok: false, errorKey: "messages.invalidItemImage" };

    const urlText = draft.url.trim();
    const urlChanged = urlText !== draft.storedUrl.trim();
    let savedUrl = draft.storedUrl;
    const plain = getNotePlainText(draft.content).trim();
    if (urlChanged) {
        if (!urlText) {
            if (!plain) return { ok: false, errorKey: "messages.noteNeedsText" };
            savedUrl = "";
        } else {
            const parsed = parseItemUrl(urlText);
            if (!parsed) return { ok: false, errorKey: "messages.invalidItemUrl" };
            savedUrl = parsed;
        }
    } else if (!savedUrl && !plain) {
        return { ok: false, errorKey: "messages.noteNeedsText" };
    }

    const stripped = draft.content ? stripImagePlaceholders(draft.content) : null;
    const content = !stripped || isNoteDocEmpty(stripped) ? null : stripped;
    if (content) {
        const noteError = getNoteDocError(content, MAX_ITEM_IMAGE_DATA_URL_LENGTH);
        if (noteError) return { ok: false, errorKey: noteError };
    }

    return {
        ok: true,
        patch: {
            title: draft.title.trim(),
            url: savedUrl,
            img: safeImg,
            content,
            color: normalizeNoteColor(draft.color),
        },
    };
};

/**
 * Reads a local image file as a data URL for item cover and note image storage.
 *
 * @returns data URL string, or `null` if the file is missing / not an image / too large
 */
export const readImageFileAsDataUrl = (file: File): Promise<string | null> =>
    new Promise((resolve) => {
        if (!file.type.startsWith("image/")) {
            resolve(null);
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            const result = reader.result;
            if (typeof result !== "string" || !result.startsWith("data:image/")) {
                resolve(null);
                return;
            }
            if (result.length > MAX_ITEM_IMAGE_DATA_URL_LENGTH) {
                resolve(null);
                return;
            }
            resolve(result);
        };
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
    });
