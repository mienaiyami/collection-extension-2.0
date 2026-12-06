import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCollectionOperations } from "@/hooks/useCollectionOperations";
import { screenshotActiveTabThumbnail } from "@/utils";
import { AppWindow, Camera } from "lucide-react";
import { type ClipboardEvent, Suspense, lazy, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
    getImageFileFromDataTransfer,
    getSafeItemImageSrc,
    readImageFileAsDataUrl,
    validateItemDraft,
} from "./edit-item";
import { type NoteDoc, getNotePlainText, noteToHtml, noteToMarkdown } from "./note-doc";

const NoteEditor = lazy(() => import("./note-editor/NoteEditor"));

export type ItemEditorTab = "link" | "note";

type DraftFields = {
    title: string;
    url: string;
    img: string;
    content: NoteDoc | null;
    color: string | null;
};

type EditCollectionItemDialogProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    collectionId: UUID;
    /** Null creates a row. An item edits that row. */
    item: CollectionItem | null;
    /** Which tab is showing when the dialog opens. */
    initialTab: ItemEditorTab;
};

const draftSignature = (fields: DraftFields): string => JSON.stringify(fields);

/**
 * Item editor split into the link fields and the note.
 * Outside click, Escape, and cancel ask in an alert dialog before dropping an unsaved draft.
 * Create mode saves through add. Edit mode saves through update.
 */
const EditCollectionItemDialog = ({
    open,
    onOpenChange,
    collectionId,
    item,
    initialTab,
}: EditCollectionItemDialogProps) => {
    const { t } = useTranslation();
    const operations = useCollectionOperations();
    const sourceId = open ? `${item?.id ?? "create"}:${initialTab}` : null;
    const [draftSourceId, setDraftSourceId] = useState<string | null>(null);
    const [tab, setTab] = useState<ItemEditorTab>(initialTab);
    const [title, setTitle] = useState("");
    const [url, setUrl] = useState("");
    const [img, setImg] = useState("");
    const [content, setContent] = useState<NoteDoc | null>(null);
    const [color, setColor] = useState<string | null>(null);
    const [baseline, setBaseline] = useState<DraftFields | null>(null);
    const [confirmDiscard, setConfirmDiscard] = useState(false);
    const [previewFailed, setPreviewFailed] = useState(false);
    const [saving, setSaving] = useState(false);
    const [capturing, setCapturing] = useState(false);

    if (sourceId !== draftSourceId) {
        const nextTitle = item?.title ?? "";
        const nextUrl = item?.url ?? "";
        const nextImg = item?.img ?? "";
        const nextContent = item?.content ?? null;
        const nextColor = item?.color ?? null;
        setDraftSourceId(sourceId);
        setTab(initialTab);
        setTitle(nextTitle);
        setUrl(nextUrl);
        setImg(nextImg);
        setContent(nextContent);
        setColor(nextColor);
        setBaseline({
            title: nextTitle,
            url: nextUrl,
            img: nextImg,
            content: nextContent,
            color: nextColor,
        });
        setConfirmDiscard(false);
        setPreviewFailed(false);
        setSaving(false);
    }

    const dirty =
        open &&
        baseline !== null &&
        draftSignature({ title, url, img, content, color }) !== draftSignature(baseline);

    const requestClose = () => {
        if (dirty) {
            setConfirmDiscard(true);
            return;
        }
        onOpenChange(false);
    };

    /** The editor's parsed form of an untouched note becomes the baseline, so opening is not an edit. */
    const onNoteReady = (parsed: NoteDoc) => {
        if (!baseline || JSON.stringify(content) !== JSON.stringify(baseline.content)) return;
        setContent(parsed);
        setBaseline({ ...baseline, content: parsed });
    };

    const applyImageFile = async (file: File) => {
        const dataUrl = await readImageFileAsDataUrl(file);
        if (!dataUrl) {
            toast.error(t("messages.invalidItemImageUpload"));
            return;
        }
        setImg(dataUrl);
        setPreviewFailed(false);
    };

    const onImagePaste = (e: ClipboardEvent) => {
        const file = getImageFileFromDataTransfer(e.clipboardData);
        if (!file) return;
        e.preventDefault();
        void applyImageFile(file);
    };

    const capturePage = async () => {
        setCapturing(true);
        const shot = await screenshotActiveTabThumbnail();
        setCapturing(false);
        if (!shot) {
            toast.error(t("messages.screenshotFailed"));
            return;
        }
        setImg(shot);
        setPreviewFailed(false);
    };

    const copyNote = async (asMarkdown: boolean) => {
        const plain = getNotePlainText(content);
        try {
            if (asMarkdown) {
                await navigator.clipboard.writeText(noteToMarkdown(content));
            } else {
                await navigator.clipboard.write([
                    new ClipboardItem({
                        "text/html": new Blob([noteToHtml(content)], { type: "text/html" }),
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

    const onSave = async () => {
        const draft = validateItemDraft({
            title,
            url,
            img,
            content,
            color,
            storedUrl: item?.url ?? "",
        });
        if (!draft.ok) {
            toast.error(t(draft.errorKey));
            return;
        }

        setSaving(true);
        if (!item) {
            const createdAt = Date.now();
            const next: CollectionItem = {
                id: crypto.randomUUID(),
                title: draft.patch.title,
                url: draft.patch.url,
                img: draft.patch.img,
                createdAt,
                orderUpdatedAt: createdAt,
            };
            if (draft.patch.content) next.content = draft.patch.content;
            if (draft.patch.color) next.color = draft.patch.color;
            const response = await operations.addToCollection(collectionId, next);
            setSaving(false);
            if (response.success) onOpenChange(false);
            return;
        }

        const response = await operations.updateCollectionItem(collectionId, item.id, draft.patch);
        setSaving(false);
        if (response.success) onOpenChange(false);
    };

    const previewSrc = getSafeItemImageSrc(img);

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                if (next) onOpenChange(true);
                else requestClose();
            }}
        >
            <DialogContent
                className="max-h-[92vh] max-w-lg overflow-y-auto"
                onKeyDown={(e) => {
                    e.stopPropagation();
                }}
            >
                <DialogHeader>
                    <DialogTitle>
                        {item ? t("collections.editItem") : t("collections.newNote")}
                    </DialogTitle>
                </DialogHeader>
                <Tabs value={tab} onValueChange={(value) => setTab(value as ItemEditorTab)}>
                    <TabsList className="grid w-full grid-cols-2">
                        <TabsTrigger value="link">{t("collections.linkTab")}</TabsTrigger>
                        <TabsTrigger value="note">{t("collections.noteTab")}</TabsTrigger>
                    </TabsList>
                    <TabsContent value="link" className="flex flex-col gap-3">
                        <div
                            className="grid h-28 w-full place-items-center overflow-hidden rounded-md border bg-muted/30"
                            onPaste={onImagePaste}
                        >
                            {previewSrc && !previewFailed ? (
                                <img
                                    src={previewSrc}
                                    alt=""
                                    className="max-h-28 max-w-full object-contain p-1"
                                    onError={() => setPreviewFailed(true)}
                                />
                            ) : (
                                <AppWindow className="h-12 w-12 text-muted-foreground" />
                            )}
                        </div>
                        <Button
                            type="button"
                            variant="outline"
                            disabled={capturing}
                            onClick={() => void capturePage()}
                        >
                            <Camera className="mr-2 h-4 w-4" />
                            {t("collections.screenshotPage")}
                        </Button>
                        <div className="flex flex-col gap-1.5">
                            <Label htmlFor="edit-item-title">{t("collections.itemTitle")}</Label>
                            <Input
                                id="edit-item-title"
                                value={title}
                                onChange={(e) => setTitle(e.target.value)}
                                autoComplete="off"
                            />
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <Label htmlFor="edit-item-url">{t("collections.itemUrl")}</Label>
                            <Input
                                id="edit-item-url"
                                value={url}
                                onChange={(e) => setUrl(e.target.value)}
                                autoComplete="off"
                            />
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <Label htmlFor="edit-item-img">{t("collections.itemImageUrl")}</Label>
                            <Input
                                id="edit-item-img"
                                value={img.startsWith("data:image/") ? "" : img}
                                placeholder={
                                    img.startsWith("data:image/")
                                        ? t("collections.itemImageUploadedPlaceholder")
                                        : t("collections.itemImageUrlPlaceholder")
                                }
                                onChange={(e) => {
                                    setImg(e.target.value);
                                    setPreviewFailed(false);
                                }}
                                onPaste={onImagePaste}
                                autoComplete="off"
                            />
                            <div className="flex flex-wrap gap-2">
                                <Input
                                    type="file"
                                    accept="image/*"
                                    className="max-w-full cursor-pointer text-sm file:mr-2"
                                    onChange={async (e) => {
                                        const file = e.target.files?.[0];
                                        e.target.value = "";
                                        if (!file) return;
                                        await applyImageFile(file);
                                    }}
                                />
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => {
                                        setImg("");
                                        setPreviewFailed(false);
                                    }}
                                >
                                    {t("collections.clearItemImage")}
                                </Button>
                            </div>
                        </div>
                    </TabsContent>
                    <TabsContent value="note" className="flex flex-col gap-3">
                        {open && tab === "note" ? (
                            <Suspense fallback={<div className="h-80 rounded-lg border" />}>
                                <NoteEditor
                                    key={sourceId ?? "closed"}
                                    doc={content}
                                    onChange={setContent}
                                    onReady={onNoteReady}
                                    color={color}
                                    onColorChange={setColor}
                                />
                            </Suspense>
                        ) : null}
                        <div className="flex flex-wrap gap-2">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => void copyNote(false)}
                            >
                                {t("collections.copyNote")}
                            </Button>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => void copyNote(true)}
                            >
                                {t("collections.copyNoteMarkdown")}
                            </Button>
                        </div>
                    </TabsContent>
                </Tabs>
                <DialogFooter>
                    <Button type="button" variant="outline" onClick={requestClose}>
                        {t("common.cancel")}
                    </Button>
                    <Button type="button" disabled={saving} onClick={() => void onSave()}>
                        {t("common.save")}
                    </Button>
                </DialogFooter>
            </DialogContent>
            <AlertDialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t("messages.discardItemChanges")}</AlertDialogTitle>
                        <AlertDialogDescription>
                            {t("collections.discardItemDescription")}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t("collections.keepEditing")}</AlertDialogCancel>
                        <AlertDialogAction
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            onClick={() => onOpenChange(false)}
                        >
                            {t("collections.discardChanges")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </Dialog>
    );
};

export default EditCollectionItemDialog;
