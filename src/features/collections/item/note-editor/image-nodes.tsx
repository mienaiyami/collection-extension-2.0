import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Node, mergeAttributes } from "@tiptap/core";
import Image from "@tiptap/extension-image";
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from "@tiptap/react";
import {
    AlignCenter,
    AlignLeft,
    AlignRight,
    ImageOff,
    Link2,
    Maximize2,
    Trash2,
    Upload,
    X,
} from "lucide-react";
import { type DragEvent, type PointerEvent as ReactPointerEvent, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
    MAX_ITEM_IMAGE_DATA_URL_LENGTH,
    getImageFileFromDataTransfer,
    getSafeItemImageSrc,
    parseItemUrl,
    readImageFileAsDataUrl,
} from "../edit-item";
import {
    IMAGE_PLACEHOLDER_TYPE,
    type NoteImageAlign,
    noteImageAlign,
    noteImageWidth,
} from "../note-doc";
import { ToolButton } from "./toolbar-button";

/** Narrowest an image can be dragged, so the handles stay reachable. */
const MIN_IMAGE_WIDTH_PX = 80;

/** Upload cap in KB for the hint text. A data URL is about 4/3 of the file size. */
const MAX_UPLOAD_KB = Math.floor((MAX_ITEM_IMAGE_DATA_URL_LENGTH * 0.75) / 1024);

const justify: Record<NoteImageAlign, string> = {
    left: "justify-start",
    center: "justify-center",
    right: "justify-end",
};

/** Image sources the editor accepts from paste, upload, or embed. */
export const isNoteImageSrc = (src: string): boolean =>
    (src.startsWith("data:image/") && getSafeItemImageSrc(src) !== null) ||
    parseItemUrl(src) !== null;

/** Events from the image controls are handled by React, not by ProseMirror selection. */
const isControlEvent = (event: Event): boolean =>
    event.target instanceof Element && event.target.closest("[data-image-control]") !== null;

const ResizableImageView = ({
    node,
    editor,
    selected,
    updateAttributes,
    deleteNode,
}: NodeViewProps) => {
    const { t } = useTranslation();
    const frameRef = useRef<HTMLDivElement>(null);
    const [failed, setFailed] = useState(false);
    const attrs: Record<string, unknown> = node.attrs;
    const src = typeof attrs.src === "string" && isNoteImageSrc(attrs.src) ? attrs.src : null;
    const width = noteImageWidth(attrs);
    const align = noteImageAlign(attrs);
    const editable = editor.isEditable;

    const startResize = (side: "left" | "right") => (event: ReactPointerEvent<HTMLDivElement>) => {
        const frame = frameRef.current;
        const host = frame?.parentElement;
        if (!frame || !host) return;
        event.preventDefault();
        event.stopPropagation();
        const handle = event.currentTarget;
        handle.setPointerCapture(event.pointerId);
        const startX = event.clientX;
        const startWidth = frame.getBoundingClientRect().width;
        const hostWidth = host.getBoundingClientRect().width;
        // a centered image grows on both sides, so each pixel of drag is two pixels of width
        const factor = align === "center" ? 2 : 1;
        const direction = side === "left" ? -1 : 1;
        const widthAt = (clientX: number) => {
            const next = startWidth + (clientX - startX) * direction * factor;
            const clamped = Math.min(hostWidth, Math.max(MIN_IMAGE_WIDTH_PX, next));
            return `${Math.round((clamped / hostWidth) * 1000) / 10}%`;
        };
        const onMove = (move: PointerEvent) => {
            frame.style.width = widthAt(move.clientX);
        };
        const onEnd = (end: PointerEvent) => {
            handle.removeEventListener("pointermove", onMove);
            handle.removeEventListener("pointerup", onEnd);
            handle.removeEventListener("pointercancel", onEnd);
            updateAttributes({ width: widthAt(end.clientX) });
        };
        handle.addEventListener("pointermove", onMove);
        handle.addEventListener("pointerup", onEnd);
        handle.addEventListener("pointercancel", onEnd);
    };

    const handleClass =
        "absolute inset-y-0 z-10 flex w-4 cursor-col-resize touch-none items-center justify-center opacity-0 transition-opacity group-hover/image:opacity-100";

    return (
        <NodeViewWrapper
            className={cn("my-2 flex text-inherit", justify[align])}
            style={{ color: "inherit" }}
            data-note-image=""
        >
            <div
                ref={frameRef}
                className={cn(
                    "group/image relative max-w-full rounded-md",
                    selected && editable && "ring-2 ring-ring ring-offset-2 ring-offset-transparent"
                )}
                style={width ? { width } : undefined}
            >
                {src && !failed ? (
                    <img
                        src={src}
                        alt={typeof attrs.alt === "string" ? attrs.alt : ""}
                        draggable={false}
                        className="block h-auto w-full rounded-md"
                        onError={() => setFailed(true)}
                    />
                ) : (
                    <div className="flex h-24 min-w-40 flex-col items-center justify-center gap-1 rounded-md border border-dashed text-xs opacity-70">
                        <ImageOff className="h-5 w-5" />
                        {t("collections.noteImageFailed")}
                    </div>
                )}
                {editable ? (
                    <>
                        <div
                            data-image-control=""
                            aria-label={t("collections.noteImageResize")}
                            className={cn(handleClass, "-left-2", selected && "opacity-100")}
                            onPointerDown={startResize("left")}
                        >
                            <span className="h-10 w-1.5 rounded-full border border-black/20 bg-white shadow" />
                        </div>
                        <div
                            data-image-control=""
                            aria-label={t("collections.noteImageResize")}
                            className={cn(handleClass, "-right-2", selected && "opacity-100")}
                            onPointerDown={startResize("right")}
                        >
                            <span className="h-10 w-1.5 rounded-full border border-black/20 bg-white shadow" />
                        </div>
                    </>
                ) : null}
                {editable && selected ? (
                    <div
                        data-image-control=""
                        className="-translate-x-1/2 absolute top-2 left-1/2 z-20 flex items-center gap-0.5 rounded-md border bg-popover p-0.5 text-popover-foreground shadow-md"
                        style={{ color: "hsl(var(--popover-foreground))" }}
                    >
                        <ToolButton
                            label={t("collections.noteAlignLeft")}
                            active={align === "left"}
                            onPress={() => updateAttributes({ align: "left" })}
                        >
                            <AlignLeft className="h-4 w-4" />
                        </ToolButton>
                        <ToolButton
                            label={t("collections.noteAlignCenter")}
                            active={align === "center"}
                            onPress={() => updateAttributes({ align: "center" })}
                        >
                            <AlignCenter className="h-4 w-4" />
                        </ToolButton>
                        <ToolButton
                            label={t("collections.noteAlignRight")}
                            active={align === "right"}
                            onPress={() => updateAttributes({ align: "right" })}
                        >
                            <AlignRight className="h-4 w-4" />
                        </ToolButton>
                        <ToolButton
                            label={t("collections.noteImageFullWidth")}
                            active={width === "100%"}
                            onPress={() => updateAttributes({ width: "100%" })}
                        >
                            <Maximize2 className="h-4 w-4" />
                        </ToolButton>
                        <ToolButton label={t("collections.noteImageRemove")} onPress={deleteNode}>
                            <Trash2 className="h-4 w-4" />
                        </ToolButton>
                    </div>
                ) : null}
            </div>
        </NodeViewWrapper>
    );
};

/**
 * Block image with stored width and alignment, drawn by {@link ResizableImageView}.
 * Uploads are data URLs and embeds are http(s) links. Other sources are not parsed from pasted HTML.
 */
export const NoteImage = Image.extend({
    addAttributes() {
        return {
            ...this.parent?.(),
            width: {
                default: null,
                parseHTML: (element) => element.style.width || element.getAttribute("width"),
                renderHTML: (attributes) => {
                    const width = noteImageWidth(attributes);
                    return width ? { style: `width:${width}` } : {};
                },
            },
            align: {
                default: "center",
                parseHTML: (element) => element.getAttribute("data-align"),
                renderHTML: (attributes) => ({ "data-align": noteImageAlign(attributes) }),
            },
        };
    },
    parseHTML() {
        return [
            {
                tag: "img[src]",
                getAttrs: (element) =>
                    isNoteImageSrc(element.getAttribute("src") ?? "") ? null : false,
            },
        ];
    },
    addNodeView() {
        return ReactNodeViewRenderer(ResizableImageView, {
            stopEvent: ({ event }) => isControlEvent(event),
        });
    },
}).configure({ allowBase64: true, inline: false });

const ImagePlaceholderView = ({ editor, getPos, node, deleteNode }: NodeViewProps) => {
    const { t } = useTranslation();
    const [mode, setMode] = useState<"upload" | "embed">("upload");
    const [link, setLink] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [dragOver, setDragOver] = useState(false);

    const replaceWith = (src: string) => {
        const pos = getPos();
        if (typeof pos !== "number") return;
        // match editorcn: start below full width so the side handles have room to drag
        editor
            .chain()
            .focus()
            .insertContentAt(
                { from: pos, to: pos + node.nodeSize },
                { type: "image", attrs: { src, width: "60%", align: "center" } }
            )
            .run();
    };

    const applyFile = async (file: File | null) => {
        if (!file) return;
        const dataUrl = await readImageFileAsDataUrl(file);
        if (!dataUrl) {
            setError(t("messages.invalidItemImageUpload"));
            return;
        }
        replaceWith(dataUrl);
    };

    const embed = () => {
        const src = parseItemUrl(link);
        if (!src) {
            setError(t("messages.invalidNoteImageUrl"));
            return;
        }
        replaceWith(src);
    };

    const onDrop = (event: DragEvent<HTMLLabelElement>) => {
        event.preventDefault();
        setDragOver(false);
        void applyFile(getImageFileFromDataTransfer(event.dataTransfer));
    };

    const tabClass = (active: boolean) =>
        cn(
            "inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 font-medium text-xs transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            active
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
        );

    return (
        <NodeViewWrapper
            data-image-placeholder=""
            contentEditable={false}
            className="my-2 rounded-lg border bg-background p-3 text-foreground shadow-sm"
        >
            <div className="mb-3 flex items-center justify-between gap-2">
                <div role="tablist" className="inline-flex rounded-md bg-muted p-0.5">
                    <button
                        type="button"
                        role="tab"
                        aria-selected={mode === "upload"}
                        className={tabClass(mode === "upload")}
                        onClick={() => {
                            setMode("upload");
                            setError(null);
                        }}
                    >
                        <Upload className="h-3.5 w-3.5" />
                        {t("collections.noteImageUpload")}
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={mode === "embed"}
                        className={tabClass(mode === "embed")}
                        onClick={() => {
                            setMode("embed");
                            setError(null);
                        }}
                    >
                        <Link2 className="h-3.5 w-3.5" />
                        {t("collections.noteImageEmbed")}
                    </button>
                </div>
                <button
                    type="button"
                    aria-label={t("collections.noteImageCancel")}
                    className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={deleteNode}
                >
                    <X className="h-4 w-4" />
                </button>
            </div>
            {mode === "upload" ? (
                <label
                    className={cn(
                        "flex cursor-pointer flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed px-4 py-6 text-center transition-colors",
                        "focus-within:ring-2 focus-within:ring-ring hover:bg-muted/50",
                        dragOver && "border-foreground/40 bg-muted/60"
                    )}
                    onDragOver={(event) => {
                        event.preventDefault();
                        setDragOver(true);
                    }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={onDrop}
                >
                    <Upload className="h-6 w-6 text-muted-foreground" />
                    <span className="font-medium text-sm">{t("collections.noteImageDrop")}</span>
                    <span className="text-muted-foreground text-xs">
                        {t("collections.noteImageLimit", { size: MAX_UPLOAD_KB })}
                    </span>
                    <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        data-image-upload=""
                        onChange={(event) => {
                            const file = event.target.files?.[0] ?? null;
                            event.target.value = "";
                            void applyFile(file);
                        }}
                    />
                </label>
            ) : (
                <form
                    className="flex gap-2"
                    onSubmit={(event) => {
                        event.preventDefault();
                        embed();
                    }}
                >
                    <Input
                        autoFocus
                        value={link}
                        placeholder="https://example.com/image.png"
                        aria-label={t("collections.noteImageUrl")}
                        onChange={(event) => {
                            setLink(event.target.value);
                            setError(null);
                        }}
                    />
                    <Button type="submit" size="sm" className="h-10 shrink-0">
                        {t("collections.noteImageEmbedAction")}
                    </Button>
                </form>
            )}
            {error ? <p className="mt-2 text-destructive text-xs">{error}</p> : null}
        </NodeViewWrapper>
    );
};

/**
 * Editor-only block that asks for an image, then replaces itself with one.
 * It holds no data and is dropped on save.
 */
export const ImagePlaceholder = Node.create({
    name: IMAGE_PLACEHOLDER_TYPE,
    group: "block",
    atom: true,
    selectable: true,
    draggable: false,
    parseHTML() {
        return [{ tag: 'div[data-type="image-placeholder"]' }];
    },
    renderHTML({ HTMLAttributes }) {
        return ["div", mergeAttributes(HTMLAttributes, { "data-type": "image-placeholder" })];
    },
    addNodeView() {
        // every event inside the card belongs to its inputs, not to editor selection or drop
        return ReactNodeViewRenderer(ImagePlaceholderView, { stopEvent: () => true });
    },
});
