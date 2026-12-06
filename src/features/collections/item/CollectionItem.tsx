import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuSeparator,
    ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { useAppContext } from "@/features/layout/App";
import { AppWindow, Check } from "lucide-react";
import { type CSSProperties, useMemo, useRef, useState } from "react";

import { useCollectionOperations } from "@/hooks/useCollectionOperations";
import { Reorder } from "framer-motion";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import EditCollectionItemDialog, { type ItemEditorTab } from "./EditCollectionItemDialog";
import { NoteBody } from "./NoteBody";
import {
    getNotePlainText,
    normalizeNoteColor,
    noteFillStyle,
    noteToHtml,
    noteToMarkdown,
} from "./note-doc";

type PropType = CollectionItem & {
    /** True when this row is inside a reorder group. False in the virtual window. */
    inReorderGroup: boolean;
    changeSelected: (id: UUID, checked: boolean) => void;
    isSelected: boolean;
    anySelected: boolean;
    onShiftPlusClick: (id: UUID) => void;
    onDragEnd: () => void;
    canDrag: boolean;
};

type ItemSelectProps = {
    itemId: UUID;
    isSelected: boolean;
    changeSelected: (id: UUID, checked: boolean) => void;
    onShiftPlusClick: (id: UUID) => void;
    /** Extra ring so the box stays visible on a tinted row. */
    raised: boolean;
};

const ItemSelect = ({
    itemId,
    isSelected,
    changeSelected,
    onShiftPlusClick,
    raised,
}: ItemSelectProps) => (
    <div className="grid h-full w-full cursor-default place-items-center">
        <label
            onMouseUp={(e) => {
                e.stopPropagation();
            }}
            onClick={(e) => {
                if (window.shiftKeyHeld) {
                    e.preventDefault();
                    onShiftPlusClick(itemId);
                }
            }}
            onKeyDown={(e) => {
                if ([" ", "Enter"].includes(e.key)) {
                    e.preventDefault();
                    e.stopPropagation();
                    if (e.shiftKey) {
                        onShiftPlusClick(itemId);
                    } else e.currentTarget.click();
                }
            }}
            tabIndex={0}
            className="group flex h-full items-center justify-center focus:outline-none"
        >
            <div
                data-checked={isSelected ? "true" : undefined}
                className={`row-check ${raised ? "shadow-[0_1px_2px_rgba(0,0,0,0.45)]" : ""}`}
            >
                <input
                    type="checkbox"
                    className="hidden"
                    checked={isSelected}
                    onChange={(e) => {
                        changeSelected(itemId, e.currentTarget.checked);
                    }}
                />
                <Check
                    className="text-white"
                    style={{
                        visibility: isSelected ? "visible" : "hidden",
                    }}
                />
            </div>
        </label>
    </div>
);

/**
 * Note preview grows with its content, between a normal item row and a cap.
 * Overflow stays clipped. The virtual list remeasures the row when the box changes,
 * so a late image can only move the row inside that range.
 */
const NOTE_PREVIEW_BOUNDS = "min-h-24 max-h-[15rem]";

/**
 * One collection row. A URL keeps the link layout. An empty URL is a note card.
 * A note shows as a formatted preview with a capped height. A primary click or Enter on it opens the note editor.
 * Right click is left to the row's context menu.
 */
const CollectionItem = (props: PropType) => {
    const { inCollectionView } = useAppContext();
    const operations = useCollectionOperations();
    const { t } = useTranslation();
    const [imgLoaded, setImgLoaded] = useState(false);
    const [editOpen, setEditOpen] = useState(false);
    const [editTab, setEditTab] = useState<ItemEditorTab>("link");
    const draggingRef = useRef(false);
    /**
     * True when the current pointer gesture is not a primary click (right-click / Ctrl-click menu).
     * Cleared on primary pointerdown so a later left click still opens the editor.
     */
    const skipNoteClickRef = useRef(false);
    const hasUrl = props.url !== "";
    const noteBody = useMemo(
        () => (props.content ? <NoteBody content={props.content} preview /> : null),
        [props.content]
    );
    const showNote = Boolean(props.content);
    const fill = normalizeNoteColor(props.color);
    const tint = fill ? noteFillStyle(fill) : null;
    /*
     * The fill is a variable, not an inline background. An inline background would
     * cover the same hover and press wash a row without a note uses.
     */
    const tintStyle: CSSProperties | undefined = tint
        ? ({ color: tint.color, "--note-fill": tint.backgroundColor } as CSSProperties)
        : undefined;

    const copyNote = async (asMarkdown: boolean) => {
        if (!props.content) return;
        const plain = getNotePlainText(props.content);
        try {
            if (asMarkdown) {
                await navigator.clipboard.writeText(noteToMarkdown(props.content));
            } else {
                await navigator.clipboard.write([
                    new ClipboardItem({
                        "text/html": new Blob([noteToHtml(props.content)], { type: "text/html" }),
                        "text/plain": new Blob([plain], { type: "text/plain" }),
                    }),
                ]);
            }
            toast.success(t("messages.copiedNote"));
        } catch (error) {
            toast.error(t("messages.copyNoteFailed"), {
                description: error instanceof Error ? error.message : String(error),
            });
        }
    };

    const openEditor = (tab: ItemEditorTab) => {
        setEditTab(tab);
        window.setTimeout(() => {
            if (inCollectionView) setEditOpen(true);
        }, 0);
    };

    const openStoredUrl = (how: "background-tab" | "current-tab" | "window" | "incognito") => {
        if (!props.url) return;
        if (how === "background-tab") {
            void window.browser.tabs.create({ url: props.url, active: false });
            return;
        }
        if (how === "current-tab") {
            try {
                void window.browser.tabs.update({ url: props.url });
            } catch {
                console.error("Use as extension.");
            }
            return;
        }
        void window.browser.windows
            .create({
                url: props.url,
                state: "maximized",
                incognito: how === "incognito",
            })
            .catch((error) => {
                if (how === "incognito") toast.error(error);
            });
    };

    const cover = (
        <div className="grid h-full w-full place-items-center overflow-hidden">
            <AppWindow
                className="h-full w-full p-3.5"
                style={{
                    display: !imgLoaded ? "initial" : "none",
                }}
            />
            <img
                src={props.img}
                alt={props.title}
                className="max-h-24 w-max rounded-sm p-1"
                draggable={false}
                onLoad={(e) => {
                    setImgLoaded(true);
                    if (e.currentTarget.width <= 100 || e.currentTarget.height <= 100) {
                        e.currentTarget.classList.add("p-3.5");
                    }
                    if (
                        e.currentTarget.width <= 50 ||
                        e.currentTarget.height <= 50 ||
                        e.currentTarget.src.toLowerCase().includes(".ico") ||
                        e.currentTarget.src.toLowerCase().includes(".svg")
                    )
                        e.currentTarget.classList.add("p-6");
                }}
                style={{
                    display: imgLoaded ? "initial" : "none",
                }}
            />
        </div>
    );

    const titles = (
        <div className="flex flex-col justify-center p-2">
            <span className="truncate text-lg" title={props.title}>
                {props.title}
            </span>
            <span
                className={`truncate text-xs ${fill ? "opacity-80" : "text-muted-foreground"}`}
                title={props.url}
            >
                {props.url}
            </span>
        </div>
    );

    const select = (
        <ItemSelect
            itemId={props.id}
            isSelected={props.isSelected}
            changeSelected={props.changeSelected}
            onShiftPlusClick={props.onShiftPlusClick}
            raised={Boolean(fill)}
        />
    );

    const notePreview = showNote ? (
        // biome-ignore lint/a11y/useSemanticElements: a <button> cannot hold the preview's block content (lists, images)
        <div
            role="button"
            tabIndex={0}
            aria-label={t("collections.openNote")}
            data-item-note=""
            className={`${NOTE_PREVIEW_BOUNDS} relative w-full cursor-pointer overflow-hidden rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
            onPointerDown={(event) => {
                /*
                 * a left press must not start a row drag. a right press has to reach the
                 * menu trigger so the open menu dismisses and the browser menu does not also open
                 */
                if (event.button === 0) event.stopPropagation();
                skipNoteClickRef.current = event.button !== 0 || event.ctrlKey || event.metaKey;
            }}
            onMouseDown={(event) => {
                if (event.button === 1) event.preventDefault();
                if (event.button === 0) event.stopPropagation();
            }}
            // the row opens its URL on mouseup, so the note area keeps that from firing
            onMouseUp={(event) => event.stopPropagation()}
            onContextMenu={() => {
                // the row trigger opens the menu and suppresses the browser menu; this only blocks the click that follows
                skipNoteClickRef.current = true;
            }}
            onClick={(event) => {
                event.stopPropagation();
                const skip = skipNoteClickRef.current;
                skipNoteClickRef.current = false;
                // a reorder ends on this click; opening the editor would throw away the drop
                if (
                    draggingRef.current ||
                    skip ||
                    event.button !== 0 ||
                    event.ctrlKey ||
                    event.metaKey
                ) {
                    return;
                }
                openEditor("note");
            }}
            onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                event.stopPropagation();
                openEditor("note");
            }}
        >
            {noteBody}
        </div>
    ) : null;

    const frame = (
        <>
            <ContextMenu>
                <ContextMenuTrigger
                    className={
                        hasUrl && !showNote
                            ? `urlItem grid h-24 w-full cursor-pointer grid-cols-[25%_65%_10%] items-center rounded-md border hover:bg-foreground/10 active:bg-foreground/20 data-[state=open]:bg-foreground/20 ${
                                  fill ? "has-note-fill " : ""
                              }${props.isSelected ? "row-selected " : ""}`
                            : `urlItem flex w-full cursor-pointer flex-col rounded-md border hover:bg-foreground/10 active:bg-foreground/20 data-[state=open]:bg-foreground/20 ${
                                  fill ? "has-note-fill " : ""
                              }${props.isSelected ? "row-selected " : ""}`
                    }
                    style={tintStyle}
                    tabIndex={0}
                    data-url-id={props.id}
                    data-sticky={hasUrl ? undefined : ""}
                    onMouseDown={(e) => {
                        if (e.button === 1) e.preventDefault();
                    }}
                    onMouseUp={(e) => {
                        if (e.button === 1) {
                            e.preventDefault();
                            openStoredUrl("background-tab");
                        }
                        if (e.button === 0) {
                            if (draggingRef.current) return;
                            // note preview already handled the click; avoid opening the editor twice
                            if (
                                e.target instanceof Element &&
                                e.target.closest("[data-item-note]")
                            ) {
                                return;
                            }
                            if (!hasUrl) {
                                openEditor("note");
                                return;
                            }
                            if (e.ctrlKey) openStoredUrl("background-tab");
                            else openStoredUrl("current-tab");
                        }
                    }}
                    onKeyDown={(e) => {
                        if ([" ", "Enter"].includes(e.key)) {
                            e.preventDefault();
                            if (!hasUrl) {
                                openEditor("note");
                                return;
                            }
                            if (e.target instanceof HTMLElement) openStoredUrl("background-tab");
                            return;
                        }
                        if (props.anySelected) return;
                        switch (e.code) {
                            case "Delete":
                                inCollectionView &&
                                    operations.removeFromCollection(inCollectionView, props.id);
                                break;
                            case "KeyC":
                                if (hasUrl) void navigator.clipboard.writeText(props.url);
                                break;
                            case "KeyN":
                                if (!hasUrl) break;
                                openStoredUrl(e.shiftKey ? "incognito" : "window");
                                break;
                            case "KeyT":
                                openStoredUrl("background-tab");
                                break;
                            default:
                                break;
                        }
                    }}
                >
                    {hasUrl && !showNote ? (
                        <>
                            {cover}
                            {titles}
                            {select}
                        </>
                    ) : hasUrl ? (
                        <>
                            <div className="grid h-24 w-full grid-cols-[25%_65%_10%] items-center">
                                {cover}
                                {titles}
                                {select}
                            </div>
                            <div className="px-3 pb-2">{notePreview}</div>
                        </>
                    ) : (
                        <div className="relative flex flex-col gap-1 py-2 pr-12 pl-3">
                            {props.title ? (
                                <span
                                    className="truncate font-medium text-base"
                                    title={props.title}
                                >
                                    {props.title}
                                </span>
                            ) : null}
                            {notePreview ?? (
                                <span className="truncate text-lg">{t("collections.noteTab")}</span>
                            )}
                            <div className="absolute top-2 right-2 h-10 w-10">{select}</div>
                        </div>
                    )}
                </ContextMenuTrigger>
                <ContextMenuContent
                    className="w-62"
                    onContextMenu={(e) => {
                        e.preventDefault();
                        if (e.target instanceof HTMLElement) e.target.click();
                    }}
                >
                    {hasUrl ? (
                        <>
                            <ContextMenuItem onClick={() => openStoredUrl("background-tab")}>
                                {t("collections.openInNewTab")}
                            </ContextMenuItem>
                            <ContextMenuItem onClick={() => openStoredUrl("window")}>
                                {t("collections.openInNewWindow")}
                            </ContextMenuItem>
                            <ContextMenuItem onClick={() => openStoredUrl("incognito")}>
                                {t("collections.openInIncognito")}
                            </ContextMenuItem>
                            <ContextMenuSeparator />
                        </>
                    ) : null}
                    {hasUrl ? (
                        <ContextMenuItem onSelect={() => openEditor("link")}>
                            {t("collections.editLink")}
                        </ContextMenuItem>
                    ) : null}
                    <ContextMenuItem onSelect={() => openEditor("note")}>
                        {t(props.content ? "collections.openNote" : "collections.addNote")}
                    </ContextMenuItem>
                    {hasUrl ? (
                        <ContextMenuItem
                            onClick={() => void navigator.clipboard.writeText(props.url)}
                        >
                            {t("collections.copyUrls")}
                        </ContextMenuItem>
                    ) : null}
                    {props.content ? (
                        <>
                            <ContextMenuItem onClick={() => void copyNote(false)}>
                                {t("collections.copyNote")}
                            </ContextMenuItem>
                            <ContextMenuItem onClick={() => void copyNote(true)}>
                                {t("collections.copyNoteMarkdown")}
                            </ContextMenuItem>
                        </>
                    ) : null}
                    <ContextMenuItem
                        onClick={() => {
                            inCollectionView &&
                                operations.removeFromCollection(inCollectionView, props.id);
                        }}
                        className="focus:bg-destructive focus:text-destructive-foreground"
                    >
                        {t("collections.deleteItem")}
                    </ContextMenuItem>
                </ContextMenuContent>
            </ContextMenu>
            {inCollectionView ? (
                <EditCollectionItemDialog
                    open={editOpen}
                    onOpenChange={setEditOpen}
                    collectionId={inCollectionView}
                    item={props}
                    initialTab={editTab}
                />
            ) : null}
        </>
    );

    if (!props.inReorderGroup) return frame;
    return (
        <Reorder.Item
            value={props.id}
            whileDrag={{ backdropFilter: "blur(4px)" }}
            dragListener={props.canDrag && !props.anySelected}
            onDragStart={() => {
                draggingRef.current = true;
            }}
            onDragEnd={() => {
                // the click that ends a drag is dispatched after this; keep the flag until it has passed
                window.setTimeout(() => {
                    draggingRef.current = false;
                }, 0);
                if (props.canDrag) props.onDragEnd();
            }}
            transition={{ duration: 0.2 }}
        >
            {frame}
        </Reorder.Item>
    );
};

export default CollectionItem;
