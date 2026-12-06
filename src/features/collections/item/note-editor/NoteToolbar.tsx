import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuShortcut,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { type Editor, useEditorState } from "@tiptap/react";
import {
    AlignCenter,
    AlignJustify,
    AlignLeft,
    AlignRight,
    Bold,
    ChevronDown,
    Code,
    Heading1,
    Heading2,
    Heading3,
    ImagePlus,
    Italic,
    List,
    ListChecks,
    ListOrdered,
    type LucideIcon,
    Minus,
    Pilcrow,
    Quote,
    Redo2,
    SquareCode,
    Strikethrough,
    Underline,
    Undo2,
} from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { IMAGE_PLACEHOLDER_TYPE } from "../note-doc";
import { ColorPopover } from "./ColorPopover";
import { LinkPopover } from "./LinkPopover";
import {
    ToolButton,
    ToolbarButton,
    ToolbarGroup,
    ToolbarSeparator,
    WithTooltip,
    shortcutLabel,
} from "./toolbar-button";

type MenuEntry = {
    key: string;
    label: string;
    shortcut: string;
    icon: LucideIcon;
    active: boolean;
    run: () => void;
};

type ToolbarMenuProps = {
    label: string;
    entries: MenuEntry[];
    /** Icon on the trigger when nothing in the menu is active. */
    fallbackIcon: LucideIcon;
    editor: Editor;
};

/** Dropdown for one block family (text style or list), like the Simple Editor menus. */
const ToolbarMenu = ({ label, entries, fallbackIcon, editor }: ToolbarMenuProps) => {
    const current = entries.find((entry) => entry.active);
    const TriggerIcon = current?.icon ?? fallbackIcon;
    return (
        <DropdownMenu>
            {/* no tooltip here: the hint opens under the trigger and covers the menu items */}
            <DropdownMenuTrigger asChild>
                <ToolbarButton aria-label={label} active={Boolean(current)}>
                    <TriggerIcon className="h-4 w-4" />
                    <ChevronDown className="h-3 w-3 opacity-60" />
                </ToolbarButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent
                align="start"
                className="min-w-48"
                onCloseAutoFocus={(event) => {
                    event.preventDefault();
                    editor.commands.focus();
                }}
            >
                {entries.map((entry) => (
                    <DropdownMenuItem
                        key={entry.key}
                        onSelect={entry.run}
                        className={cn("gap-2", entry.active && "bg-accent/60")}
                    >
                        <entry.icon className="h-4 w-4" />
                        {entry.label}
                        <DropdownMenuShortcut>{shortcutLabel(entry.shortcut)}</DropdownMenuShortcut>
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
};

type NoteToolbarProps = {
    editor: Editor;
    linkOpen: boolean;
    onLinkOpenChange: (open: boolean) => void;
};

/**
 * Formatting toolbar, grouped in the Simple Editor order:
 * history, blocks, inline marks, alignment, inserts.
 */
export const NoteToolbar = ({ editor, linkOpen, onLinkOpenChange }: NoteToolbarProps) => {
    const { t } = useTranslation();
    const state = useEditorState({
        editor,
        selector: ({ editor: live }) => {
            const textColor = live.getAttributes("textStyle").color;
            const highlight = live.getAttributes("highlight").color;
            const href = live.getAttributes("link").href;
            return {
                canUndo: live.can().undo(),
                canRedo: live.can().redo(),
                paragraph: live.isActive("paragraph"),
                h1: live.isActive("heading", { level: 1 }),
                h2: live.isActive("heading", { level: 2 }),
                h3: live.isActive("heading", { level: 3 }),
                bulletList: live.isActive("bulletList"),
                orderedList: live.isActive("orderedList"),
                taskList: live.isActive("taskList"),
                blockquote: live.isActive("blockquote"),
                codeBlock: live.isActive("codeBlock"),
                bold: live.isActive("bold"),
                italic: live.isActive("italic"),
                strike: live.isActive("strike"),
                code: live.isActive("code"),
                underline: live.isActive("underline"),
                link: live.isActive("link"),
                href: typeof href === "string" ? href : "",
                textColor: typeof textColor === "string" ? textColor : null,
                highlight: live.isActive("highlight")
                    ? typeof highlight === "string"
                        ? highlight
                        : "#fef08a"
                    : null,
                align: (["left", "center", "right", "justify"] as const).find((align) =>
                    live.isActive({ textAlign: align })
                ),
            };
        },
    });
    const chain = () => editor.chain().focus();

    const headingEntries: MenuEntry[] = [
        {
            key: "paragraph",
            label: t("collections.noteParagraph"),
            shortcut: "Mod-Alt-0",
            icon: Pilcrow,
            active: false,
            run: () => chain().setParagraph().run(),
        },
        {
            key: "h1",
            label: t("collections.noteHeading", { level: 1 }),
            shortcut: "Mod-Alt-1",
            icon: Heading1,
            active: state.h1,
            run: () => chain().toggleHeading({ level: 1 }).run(),
        },
        {
            key: "h2",
            label: t("collections.noteHeading", { level: 2 }),
            shortcut: "Mod-Alt-2",
            icon: Heading2,
            active: state.h2,
            run: () => chain().toggleHeading({ level: 2 }).run(),
        },
        {
            key: "h3",
            label: t("collections.noteHeading", { level: 3 }),
            shortcut: "Mod-Alt-3",
            icon: Heading3,
            active: state.h3,
            run: () => chain().toggleHeading({ level: 3 }).run(),
        },
    ];

    const listEntries: MenuEntry[] = [
        {
            key: "bullet",
            label: t("collections.noteBulletList"),
            shortcut: "Mod-Shift-8",
            icon: List,
            active: state.bulletList,
            run: () => chain().toggleBulletList().run(),
        },
        {
            key: "ordered",
            label: t("collections.noteOrderedList"),
            shortcut: "Mod-Shift-7",
            icon: ListOrdered,
            active: state.orderedList,
            run: () => chain().toggleOrderedList().run(),
        },
        {
            key: "task",
            label: t("collections.noteTaskList"),
            shortcut: "Mod-Shift-9",
            icon: ListChecks,
            active: state.taskList,
            run: () => chain().toggleTaskList().run(),
        },
    ];

    const alignButtons: {
        value: "left" | "center" | "right" | "justify";
        label: string;
        shortcut: string;
        icon: ReactNode;
    }[] = [
        {
            value: "left",
            label: t("collections.noteAlignLeft"),
            shortcut: "Mod-Shift-l",
            icon: <AlignLeft className="h-4 w-4" />,
        },
        {
            value: "center",
            label: t("collections.noteAlignCenter"),
            shortcut: "Mod-Shift-e",
            icon: <AlignCenter className="h-4 w-4" />,
        },
        {
            value: "right",
            label: t("collections.noteAlignRight"),
            shortcut: "Mod-Shift-r",
            icon: <AlignRight className="h-4 w-4" />,
        },
        {
            value: "justify",
            label: t("collections.noteAlignJustify"),
            shortcut: "Mod-Shift-j",
            icon: <AlignJustify className="h-4 w-4" />,
        },
    ];

    return (
        <div
            role="toolbar"
            aria-label={t("collections.noteToolbar")}
            className="flex flex-wrap items-center justify-center gap-x-0.5 gap-y-1 border-b bg-muted/50 px-1.5 py-1"
        >
            <ToolbarGroup>
                <ToolButton
                    label={t("collections.noteUndo")}
                    shortcut="Mod-z"
                    disabled={!state.canUndo}
                    onPress={() => chain().undo().run()}
                >
                    <Undo2 className="h-4 w-4" />
                </ToolButton>
                <ToolButton
                    label={t("collections.noteRedo")}
                    shortcut="Mod-Shift-z"
                    disabled={!state.canRedo}
                    onPress={() => chain().redo().run()}
                >
                    <Redo2 className="h-4 w-4" />
                </ToolButton>
            </ToolbarGroup>
            <ToolbarSeparator />
            <ToolbarGroup>
                <ToolbarMenu
                    label={t("collections.noteTextStyle")}
                    entries={headingEntries}
                    fallbackIcon={Pilcrow}
                    editor={editor}
                />
                <ToolbarMenu
                    label={t("collections.noteListMenu")}
                    entries={listEntries}
                    fallbackIcon={List}
                    editor={editor}
                />
                <ToolButton
                    label={t("collections.noteQuote")}
                    shortcut="Mod-Shift-b"
                    active={state.blockquote}
                    onPress={() => chain().toggleBlockquote().run()}
                >
                    <Quote className="h-4 w-4" />
                </ToolButton>
                <ToolButton
                    label={t("collections.noteCodeBlock")}
                    shortcut="Mod-Alt-c"
                    active={state.codeBlock}
                    onPress={() => chain().toggleCodeBlock().run()}
                >
                    <SquareCode className="h-4 w-4" />
                </ToolButton>
            </ToolbarGroup>
            <ToolbarSeparator />
            <ToolbarGroup>
                <ToolButton
                    label={t("collections.noteBold")}
                    shortcut="Mod-b"
                    active={state.bold}
                    onPress={() => chain().toggleBold().run()}
                >
                    <Bold className="h-4 w-4" />
                </ToolButton>
                <ToolButton
                    label={t("collections.noteItalic")}
                    shortcut="Mod-i"
                    active={state.italic}
                    onPress={() => chain().toggleItalic().run()}
                >
                    <Italic className="h-4 w-4" />
                </ToolButton>
                <ToolButton
                    label={t("collections.noteStrike")}
                    shortcut="Mod-Shift-s"
                    active={state.strike}
                    onPress={() => chain().toggleStrike().run()}
                >
                    <Strikethrough className="h-4 w-4" />
                </ToolButton>
                <ToolButton
                    label={t("collections.noteCode")}
                    shortcut="Mod-e"
                    active={state.code}
                    onPress={() => chain().toggleCode().run()}
                >
                    <Code className="h-4 w-4" />
                </ToolButton>
                <ToolButton
                    label={t("collections.noteUnderline")}
                    shortcut="Mod-u"
                    active={state.underline}
                    onPress={() => chain().toggleUnderline().run()}
                >
                    <Underline className="h-4 w-4" />
                </ToolButton>
                <ColorPopover
                    editor={editor}
                    textColor={state.textColor}
                    highlight={state.highlight}
                />
                <LinkPopover
                    editor={editor}
                    active={state.link}
                    href={state.href}
                    open={linkOpen}
                    onOpenChange={onLinkOpenChange}
                />
            </ToolbarGroup>
            <ToolbarSeparator />
            <ToolbarGroup>
                {alignButtons.map((button) => (
                    <ToolButton
                        key={button.value}
                        label={button.label}
                        shortcut={button.shortcut}
                        active={state.align === button.value}
                        onPress={() => chain().setTextAlign(button.value).run()}
                    >
                        {button.icon}
                    </ToolButton>
                ))}
            </ToolbarGroup>
            <ToolbarSeparator />
            <ToolbarGroup>
                <ToolButton
                    label={t("collections.noteRule")}
                    onPress={() => chain().setHorizontalRule().run()}
                >
                    <Minus className="h-4 w-4" />
                </ToolButton>
                <ToolButton
                    label={t("collections.noteImage")}
                    onPress={() => chain().insertContent({ type: IMAGE_PLACEHOLDER_TYPE }).run()}
                >
                    <ImagePlus className="h-4 w-4" />
                </ToolButton>
            </ToolbarGroup>
        </div>
    );
};
