import { TooltipProvider } from "@/components/ui/tooltip";
import { Extension } from "@tiptap/core";
import Color from "@tiptap/extension-color";
import Highlight from "@tiptap/extension-highlight";
import Placeholder from "@tiptap/extension-placeholder";
import TaskItem from "@tiptap/extension-task-item";
import TaskList from "@tiptap/extension-task-list";
import TextAlign from "@tiptap/extension-text-align";
import { TextStyle } from "@tiptap/extension-text-style";
import Underline from "@tiptap/extension-underline";
import { type Editor, EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { getImageFileFromDataTransfer, parseItemUrl, readImageFileAsDataUrl } from "../edit-item";
import { type NoteDoc, noteDocSchema, noteFillStyle } from "../note-doc";
import { insertTitledLink, openNoteLink } from "./LinkPopover";
import { NoteFillPicker } from "./NoteFillPicker";
import { NoteToolbar } from "./NoteToolbar";
import { ImagePlaceholder, NoteImage } from "./image-nodes";

const emptyDoc = (): NoteDoc => ({ type: "doc", content: [{ type: "paragraph" }] });

/**
 * Links and checkboxes inside a note are only in the tab order while that note is focused.
 * A blurred note stays one tab stop, the editor itself.
 */
const setNoteContentTabbable = (root: HTMLElement, tabbable: boolean) => {
    root.querySelectorAll<HTMLElement>("a, button, input, textarea, select").forEach((node) => {
        if (tabbable) {
            if (node.dataset.noteTabLock !== "1") return;
            const previous = node.dataset.noteTabWas ?? "";
            if (previous === "") node.removeAttribute("tabindex");
            else node.tabIndex = Number(previous);
            delete node.dataset.noteTabLock;
            delete node.dataset.noteTabWas;
            return;
        }
        if (node.dataset.noteTabLock === "1") return;
        node.dataset.noteTabWas = node.hasAttribute("tabindex") ? String(node.tabIndex) : "";
        node.dataset.noteTabLock = "1";
        node.tabIndex = -1;
    });
};

type NoteEditorProps = {
    doc: NoteDoc | null;
    onChange: (doc: NoteDoc) => void;
    /**
     * Called once with the document as the editor parsed it, so the dialog can compare
     * later edits against that form instead of the stored JSON.
     */
    onReady: (doc: NoteDoc) => void;
    color: string | null;
    onColorChange: (color: string | null) => void;
};

const parseDoc = (editor: Editor): NoteDoc | null => {
    const parsed = noteDocSchema.safeParse(editor.getJSON());
    return parsed.success ? parsed.data : null;
};

/**
 * Note editor for the item dialog: fill picker, toolbar, and the writing surface.
 * The note fill paints only the writing surface. Images come from paste, drop, or the image block.
 */
const NoteEditor = ({ doc, onChange, onReady, color, onColorChange }: NoteEditorProps) => {
    const { t } = useTranslation();
    const [linkOpen, setLinkOpen] = useState(false);
    const editorRef = useRef<Editor | null>(null);

    const insertImageFile = async (file: File) => {
        const dataUrl = await readImageFileAsDataUrl(file);
        const live = editorRef.current;
        if (!live || live.isDestroyed) return;
        if (!dataUrl) {
            toast.error(t("messages.invalidItemImageUpload"));
            return;
        }
        live.chain()
            .focus()
            .insertContent({
                type: "image",
                attrs: { src: dataUrl, width: "60%", align: "center" },
            })
            .run();
    };

    const editor = useEditor({
        extensions: [
            StarterKit.configure({
                heading: { levels: [1, 2, 3] },
                link: {
                    // clicks are handled in handleClick so they open outside the extension page
                    openOnClick: false,
                    autolink: true,
                    linkOnPaste: true,
                    HTMLAttributes: { target: "_blank", rel: "noopener noreferrer" },
                    isAllowedUri: (url) => parseItemUrl(url) !== null,
                },
            }),
            TextAlign.configure({ types: ["heading", "paragraph"] }),
            TaskList,
            TaskItem.configure({ nested: true }),
            TextStyle,
            Underline,
            Color,
            Highlight.configure({ multicolor: true }),
            Placeholder.configure({ placeholder: t("collections.notePlaceholder") }),
            NoteImage,
            ImagePlaceholder,
            Extension.create({
                name: "noteLinkShortcut",
                addKeyboardShortcuts: () => ({
                    "Mod-k": () => {
                        setLinkOpen(true);
                        return true;
                    },
                }),
            }),
        ],
        content: doc ?? emptyDoc(),
        autofocus: "start",
        onCreate: ({ editor: live }) => {
            const parsed = parseDoc(live);
            if (parsed) onReady(parsed);
        },
        onUpdate: ({ editor: live, transaction }) => {
            if (!transaction.docChanged) return;
            const parsed = parseDoc(live);
            if (parsed) onChange(parsed);
        },
        editorProps: {
            attributes: { "aria-label": t("collections.noteBody"), class: "min-h-48" },
            handleClick: (view, _pos, event) => {
                const anchor =
                    event.target instanceof Element ? event.target.closest("a[href]") : null;
                if (!anchor || !view.dom.contains(anchor)) return false;
                const href = parseItemUrl(anchor.getAttribute("href") ?? "");
                if (!href) return false;
                event.preventDefault();
                openNoteLink(href);
                return true;
            },
            handlePaste: (_view, event) => {
                const file = getImageFileFromDataTransfer(event.clipboardData);
                if (file) {
                    event.preventDefault();
                    void insertImageFile(file);
                    return true;
                }
                const pasted = event.clipboardData?.getData("text/plain").trim() ?? "";
                const href = parseItemUrl(pasted);
                const live = editorRef.current;
                if (live && href && !/\s/.test(pasted) && live.state.selection.empty) {
                    event.preventDefault();
                    void insertTitledLink(live, href);
                    return true;
                }
                return false;
            },
            handleDrop: (_view, event) => {
                const file = getImageFileFromDataTransfer(event.dataTransfer);
                if (!file) return false;
                event.preventDefault();
                void insertImageFile(file);
                return true;
            },
        },
    });
    editorRef.current = editor;

    useEffect(() => {
        if (!editor) return;
        const apply = () => setNoteContentTabbable(editor.view.dom, editor.isFocused);
        apply();
        editor.on("focus", apply);
        editor.on("blur", apply);
        editor.on("update", apply);
        return () => {
            editor.off("focus", apply);
            editor.off("blur", apply);
            editor.off("update", apply);
        };
    }, [editor]);

    if (!editor) return null;

    const surfaceStyle = color
        ? noteFillStyle(color)
        : { backgroundColor: "hsl(var(--background))", color: "inherit" };

    return (
        <TooltipProvider delayDuration={300} disableHoverableContent>
            <div className="flex flex-col gap-2.5">
                <NoteFillPicker value={color} onChange={onColorChange} />
                <div className="overflow-hidden rounded-lg border bg-background shadow-sm transition-shadow focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-1 focus-within:ring-offset-background">
                    <NoteToolbar
                        editor={editor}
                        linkOpen={linkOpen}
                        onLinkOpenChange={setLinkOpen}
                    />
                    <EditorContent
                        editor={editor}
                        data-note-surface=""
                        className="note-prose max-h-[min(30rem,55vh)] min-h-56 cursor-text overflow-y-auto bg-background px-4 py-3 text-[0.9375rem] leading-7"
                        style={surfaceStyle}
                        onClick={(event) => {
                            // clicks in the padding below the text still place the caret
                            if (event.target === event.currentTarget) editor.commands.focus("end");
                        }}
                    />
                </div>
            </div>
        </TooltipProvider>
    );
};

export default NoteEditor;
