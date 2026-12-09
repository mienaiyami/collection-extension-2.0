import {
    getNotePlainText,
    normalizeNoteColor,
    noteDocSchema,
} from "@/features/collections/item/note-doc";
import browser from "webextension-polyfill";
import { z } from "zod";

export const isBackgroundScript = (): boolean => {
    // type of window is defined in firefox background script
    if (typeof window === "undefined") return true;
    const backgroundScript = browser.extension?.getBackgroundPage?.();
    return window === backgroundScript;
};
export const backgroundOnlyCode = () => {
    if (!isBackgroundScript())
        throw new Error("This function can only be called in the background script.");
};
export const frontOnlyCode = () => {
    if (isBackgroundScript())
        throw new Error("This function can only be called in the front script.");
};

export const wait = (ms: number) => new Promise((res) => setTimeout(res, ms));

type CopyDataFormatArgs = {
    data: CollectionItem;
    i?: number;
    total?: number;
    collectionName?: string;
};
export const COPY_DATA_FORMAT = {
    "{{i}}": (args: CopyDataFormatArgs): string => String(args.i ?? ""),
    "{{total}}": (args: CopyDataFormatArgs): string => String(args.total ?? ""),
    "{{collectionName}}": (args: CopyDataFormatArgs): string => String(args.collectionName ?? ""),
    "{{id}}": (args: CopyDataFormatArgs): string => args.data.id,
    "{{title}}": (args: CopyDataFormatArgs): string => args.data.title,
    "{{url}}": (args: CopyDataFormatArgs): string => args.data.url,
    "{{img}}": (args: CopyDataFormatArgs): string => args.data.img,
    "{{dateCreated}}": (args: CopyDataFormatArgs): string =>
        new Date(args.data.createdAt).toISOString(),
    "{{dateUpdated}}": (args: CopyDataFormatArgs): string =>
        new Date(args.data.orderUpdatedAt).toISOString(),
    "{{note}}": (args: CopyDataFormatArgs): string => getNotePlainText(args.data.content),
} as const;
Object.freeze(COPY_DATA_FORMAT);

/**
 * Renders one collection's items with the user's copy format.
 * Shared by the page and the worker so a copy request can finish in the worker
 * if the page closes after the message is sent. The page still writes the clipboard.
 */
export const formatCopyData = (
    format: string,
    copyItems: CollectionItem | CollectionItem[],
    collectionName: string
): string => {
    const pattern = format || "{{url}}";
    const source = Array.isArray(copyItems) ? copyItems : [copyItems];
    /*
     * A format that does not ask for the note skips URL-less rows so a sticky
     * does not become a blank line. Numbering follows the rows that are emitted.
     * Tokens are replaced in one pass so a token written inside a field is not expanded again.
     */
    const itemList = pattern.includes("{{note}}")
        ? source
        : source.filter((item) => item.url !== "");
    const lines = itemList.map((item, index) =>
        pattern.replace(/\{\{(\w+)\}\}/g, (token) => {
            const render = COPY_DATA_FORMAT[token as keyof typeof COPY_DATA_FORMAT];
            if (!render) return token;
            return render({
                data: item,
                i: Array.isArray(copyItems) ? index + 1 : undefined,
                total: Array.isArray(copyItems) ? itemList.length : undefined,
                collectionName,
            });
        })
    );
    return Array.isArray(copyItems) ? lines.join("\n") : (lines[0] ?? "");
};

// need this coz `window` is not defined in the background script
if (!isBackgroundScript()) {
    self.isSidePanel = window?.location.href.includes("side_panel.html");
    if (self.isSidePanel) document.body.classList.add("sidePanel");

    self.browser = browser;
    self.wait = wait;
    self.cloneJSON = (obj) => JSON.parse(JSON.stringify(obj));
    self.formatCopyData = formatCopyData;
}
export const getReaderProgressFromResponse_JSON = async <T = unknown>(
    response: Response,
    onProgress?: boolean | ((receivedLength: number, totalLength: number) => void),
    abortSignal?: AbortSignal
): Promise<T> => {
    const reader = response.body?.getReader();
    if (!reader) throw new Error("No reader available");
    let receivedLength = 0;
    const totalLength = Number.parseInt(response.headers.get("content-length") ?? "0");
    const chunks: Uint8Array[] = [];
    console.group("Downloading ", response.url);
    while (true) {
        if (abortSignal?.aborted) throw new Error(abortSignal.reason || "Aborted");
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        receivedLength += value.length;
        if (typeof onProgress === "function") onProgress(receivedLength, totalLength);
        else if (onProgress) console.log(`Downloaded: ${(receivedLength / 1024).toFixed(2)} KB`);
    }
    console.groupEnd();
    const chunksAll = new Uint8Array(receivedLength);
    let position = 0;
    for (const chunk of chunks) {
        chunksAll.set(chunk, position);
        position += chunk.length;
    }
    return JSON.parse(new TextDecoder().decode(chunksAll));
};

const systemUrlPattern = /^(about|chrome|edge|brave|opera|vivaldi|firefox):\/\//i;

/**
 * Scales a tab capture the same way a saved item thumbnail is stored.
 * `sourceWidth` and `sourceHeight` are the tab's pixel size, used to crop the center.
 */
export const thumbnailFromCapture = async (
    capture: string,
    sourceWidth?: number,
    sourceHeight?: number
): Promise<string> => {
    const canvas = new OffscreenCanvas(128, 128);
    const width = sourceWidth || 128;
    const height = sourceHeight || 128;
    const ratio = width / height;
    const ctx = canvas.getContext("2d");
    const originalBlob = await fetch(capture).then((res) => res.blob());
    const imageBitmap = await createImageBitmap(originalBlob);
    ctx?.drawImage(
        imageBitmap,
        width / 2 - width / ratio / 2,
        0,
        width / ratio,
        height,
        0,
        0,
        canvas.width,
        canvas.height
    );
    const blob = await canvas.convertToBlob({
        type: "image/png",
        quality: 0.85,
    });
    if (!blob) return "";
    return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
        reader.onerror = () => resolve("");
        reader.readAsDataURL(blob);
    });
};

/**
 * Visible-tab capture of the tab that is showing, or an empty string when `tab` is not that tab.
 * The window id keeps the capture on the browser window when the caller is a popup.
 *
 * @throws When the visible-tab API rejects.
 */
const captureShowingTab = async (tab: browser.Tabs.Tab): Promise<string> => {
    if (!tab.active) return "";
    const visible =
        tab.windowId == null
            ? await browser.tabs.captureVisibleTab()
            : await browser.tabs.captureVisibleTab(tab.windowId);
    return visible || "";
};

/**
 * Data URL of one tab's visible pixels, or an empty string when an inactive tab
 * has no tab-id capture API. An active tab uses the visible-tab API, which the
 * temporary active-tab grant allows. An inactive tab uses the tab-id API so a
 * background tab is not replaced by whichever tab is showing.
 *
 * @throws When the capture API for the tab rejects.
 */
export const captureTabImage = async (tab: browser.Tabs.Tab): Promise<string> => {
    if (tab.active) return captureShowingTab(tab);
    if (tab.id == null || typeof browser.tabs.captureTab !== "function") return "";
    return (await browser.tabs.captureTab(tab.id)) || "";
};

type ScreenshotMessageKey = "messages.screenshotFailed" | "messages.screenshotFailedFirefox";

/**
 * i18n key for a refused explicit screenshot.
 * Firefox permission errors use a message that names the missing site access.
 */
export const screenshotFailureMessageKey = (error: unknown): ScreenshotMessageKey => {
    const message = error instanceof Error ? error.message : String(error);
    /*
     * Firefox uses these errors when the click did not grant tab access and the
     * host permission is not granted. Other failures stay on the generic message.
     */
    if (
        message.includes("Missing activeTab permission") ||
        message.includes("Missing host permission")
    ) {
        return "messages.screenshotFailedFirefox";
    }
    return "messages.screenshotFailed";
};

/**
 * Explicit screenshot of the active tab, scaled with {@link thumbnailFromCapture}.
 * Browser-internal pages and a refused capture return a message key. The tab
 * favicon is not used here.
 */
export const screenshotActiveTabThumbnail = async (): Promise<
    { ok: true; image: string } | { ok: false; messageKey: ScreenshotMessageKey }
> => {
    const [tab] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.id || (tab.url && systemUrlPattern.test(tab.url))) {
        return { ok: false, messageKey: "messages.screenshotFailed" };
    }
    try {
        const capture = await captureTabImage(tab);
        const image = capture ? await thumbnailFromCapture(capture, tab.width, tab.height) : "";
        if (!image) return { ok: false, messageKey: "messages.screenshotFailed" };
        return { ok: true, image };
    } catch (error) {
        console.error(error);
        return { ok: false, messageKey: screenshotFailureMessageKey(error) };
    }
};

/**
 * Image for a saved item. Prefers a social preview published by the page,
 * then a scaled capture from {@link captureTabImage}, then the tab favicon.
 * Browser-internal pages return an empty string.
 */
export const getImgFromTab = async (tab: browser.Tabs.Tab): Promise<string> => {
    if (!tab.id || (tab.url && systemUrlPattern.test(tab.url))) return "";
    try {
        const result = await browser.scripting.executeScript({
            target: {
                tabId: tab.id,
            },
            func: () => {
                const imageUrl =
                    (
                        document.querySelector('head > meta[property="og:image"]') ||
                        document.querySelector('head > meta[name="og:image"]') ||
                        document.querySelector('head > meta[property="twitter:image"]') ||
                        document.querySelector('head > meta[name="twitter:image"]') ||
                        document.querySelector('head > meta[itemprop="image"]')
                    )?.getAttribute("content") || "";
                if (imageUrl.startsWith("/")) return location.origin + imageUrl;
                return imageUrl;
            },
        });
        if (result[0]?.result) return result[0].result as string;
        const capture = await captureTabImage(tab);
        if (!capture) return tab.favIconUrl || "";
        return (await thumbnailFromCapture(capture, tab.width, tab.height)) || tab.favIconUrl || "";
    } catch (error) {
        console.error(error);
        return tab.favIconUrl || "";
    }
};

export const getDataFromTab = async (tab: browser.Tabs.Tab): Promise<CollectionItem> => {
    if (tab.status === "loading") await wait(1000);
    if (tab.status === "loading") await wait(500);
    const img = await Promise.race([
        getImgFromTab(tab),
        wait(500).then(() => tab.favIconUrl || ""),
    ]);
    if (tab.status === "loading") console.warn("Tab didn't load", tab);
    if (!tab.title || !tab.url) console.warn("Unable to get tab title or url.");
    let url = tab.url || tab.pendingUrl || "Unable to get url";
    if (tab.url === "about:blank") url = tab.title || "Unable to get url";
    const date = Date.now();
    return {
        id: crypto.randomUUID(),
        img,
        title: tab.title || `No title${tab.status === "loading" ? " (tab didn't load)" : ""}`,
        url,
        createdAt: date,
        orderUpdatedAt: date,
    };
};

export const collectionListViewSettingSchema = z.object({
    searchMode: z.enum(["title", "deep"]).default("title"),
    sortBy: z.enum(["default", "name", "itemCount", "modified", "date"]).default("default"),
    sortDir: z.enum(["asc", "desc"]).default("asc"),
    filtersOpen: z.boolean().default(false),
});

export const collectionItemViewSettingSchema = z.object({
    sortBy: z.enum(["default", "name", "modified", "date"]).default("default"),
    sortDir: z.enum(["asc", "desc"]).default("asc"),
    filtersOpen: z.boolean().default(false),
});

/*
 * Missing nested objects are prefaulted so the object schema still parses
 * them and applies field defaults. default() expects the full output shape.
 */
export const appSettingSchema = z
    .object({
        version: z.number().default(1),
        font: z
            .object({
                size: z.number().default(16),
                family: z.string().default("Inter"),
            })
            .prefault({}),
        copyDataFormat: z.string().default("{{url}}"),
        /**
         * When true, adding a URL that already exists in that collection removes older
         * same-URL rows (keeps the newest). Other collections are untouched.
         */
        autoRemoveDuplicateUrls: z.boolean().default(false),
        /** Persisted Collection View search-mode / sort / filters panel. */
        collectionListView: collectionListViewSettingSchema.prefault({}),
        /** Persisted Collection Item View sort / filters panel. */
        collectionItemView: collectionItemViewSettingSchema.prefault({}),
    })
    .strip();
export const initAppSetting = appSettingSchema.parse({});

type NormalizedAppSetting = z.infer<typeof appSettingSchema>;

type NormalizeAppSettingResult = {
    setting: NormalizedAppSetting;
    /**
     * True when `raw` parsed and differs from the filled result (e.g. new defaults).
     * False on parse failure — do not overwrite storage with {@link initAppSetting}.
     */
    persist: boolean;
};

/**
 * Coerces storage/raw settings into a full app setting object.
 * Call at storage trust boundaries (provider load, background write/migrate)
 * so consumers never see missing nested fields like `collectionListView.sortBy`.
 */
export const normalizeAppSetting = (raw: unknown): NormalizeAppSettingResult => {
    const parsed = appSettingSchema.safeParse(raw);
    if (!parsed.success) {
        return { setting: initAppSetting, persist: false };
    }
    return {
        setting: parsed.data,
        persist: JSON.stringify(parsed.data) !== JSON.stringify(raw),
    };
};

/**
 * Keeps a stored millisecond timestamp. Otherwise uses the legacy `date` string, then 0.
 * Reading must not call the clock. Migration and a Drive download can parse the same
 * row at different times, and sync treats a larger `updatedAt` or `orderUpdatedAt` as a newer edit.
 */
const storedMillis = (value: number | undefined, legacyDate: string | undefined): number => {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (legacyDate) {
        const parsed = new Date(legacyDate).getTime();
        if (!Number.isNaN(parsed)) return parsed;
    }
    return 0;
};

// version<=v2.4.2: data is on every item, adding createdAt,updatedAt,deleted now;
export const collectionItemSchema = z
    .object({
        title: z.string(),
        url: z.string(),
        img: z.string(),
        id: z.string().uuid() as z.ZodType<UUID>,

        date: z.string().datetime().optional(),
        createdAt: z.number().optional(),
        orderUpdatedAt: z.number().optional(),
        /* A bad note is dropped. Failing the item would reject the whole sync file. */
        content: noteDocSchema.nullish().catch(undefined),
        color: z.string().nullish().catch(undefined),
    })
    .transform((old) => {
        const color = normalizeNoteColor(old.color);
        return {
            title: old.title,
            url: old.url,
            img: old.img,
            id: old.id,
            createdAt: storedMillis(old.createdAt, old.date),
            orderUpdatedAt: storedMillis(old.orderUpdatedAt, old.date),
            ...(old.content ? { content: old.content } : {}),
            ...(color ? { color } : {}),
        };
    });
export const collectionSchema = z
    .object({
        id: z.string().uuid() as z.ZodType<UUID>,
        title: z.string(),
        items: z.array(collectionItemSchema),

        date: z.string().datetime().optional(),
        createdAt: z.number().optional(),
        updatedAt: z.number().optional(),
        orderUpdatedAt: z.number().optional(),
    })
    .transform((old) => {
        return {
            id: old.id,
            title: old.title,
            items: old.items,
            createdAt: storedMillis(old.createdAt, old.date),
            updatedAt: storedMillis(old.updatedAt, old.date),
            orderUpdatedAt: storedMillis(old.orderUpdatedAt, old.date),
        };
    });

/** applies to both `Collection` and `CollectionItem` */
export const deletedCollectionItemSchema = z.object({
    id: z.string().uuid() as z.ZodType<UUID>,
    /** is `CollectionItem` */
    isItem: z.boolean().optional(),
    deletedAt: z.number(),
});
/**
 * Drive file body. `libraryVersion` is omitted on files written before versions existed.
 * {@link decideSyncLibraryVersions} refuses a numbered version this client does not commit.
 */
export const syncDataSchema = z.object({
    libraryVersion: z.number().optional(),
    collectionData: z.array(collectionSchema),
    deletedCollectionData: z.array(deletedCollectionItemSchema).transform((old) => {
        // clear items older than 3months
        return old.filter((e) => e.deletedAt > Date.now() - 1000 * 60 * 60 * 24 * 30 * 3);
    }),
    timestamp: z.number(),
});
