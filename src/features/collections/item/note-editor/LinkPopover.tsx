import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { Editor } from "@tiptap/react";
import { Check, ExternalLink, Link2, Unlink } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { linkTitleForUrl, parseItemUrl } from "../edit-item";
import { ToolbarButton, WithTooltip } from "./toolbar-button";

/**
 * Inserts a link whose text is the page title, or the site name when the page cannot be read.
 * Used for a link added with nothing selected and for a pasted bare URL.
 */
export const insertTitledLink = async (editor: Editor, href: string) => {
    const title = await linkTitleForUrl(href);
    if (editor.isDestroyed) return;
    editor
        .chain()
        .focus()
        .insertContent({
            type: "text",
            text: title,
            marks: [
                {
                    type: "link",
                    attrs: {
                        href,
                        title,
                        target: "_blank",
                        rel: "noopener noreferrer",
                    },
                },
            ],
        })
        .insertContent(" ")
        .run();
};

/** Opens a note link in a new tab. */
export const openNoteLink = (href: string) => {
    window.open(href, "_blank", "noopener,noreferrer");
};

type LinkFormProps = {
    editor: Editor;
    initialHref: string;
    onDone: () => void;
};

/** Mounted each time the popover opens, so it starts from the link under the cursor. */
const LinkForm = ({ editor, initialHref, onDone }: LinkFormProps) => {
    const { t } = useTranslation();
    const [value, setValue] = useState(initialHref);
    const [invalid, setInvalid] = useState(false);
    const href = parseItemUrl(value);

    const apply = () => {
        if (!value.trim()) {
            editor.chain().focus().extendMarkRange("link").unsetLink().run();
            onDone();
            return;
        }
        if (!href) {
            setInvalid(true);
            return;
        }
        const { from, to } = editor.state.selection;
        const selected = editor.state.doc.textBetween(from, to, "");
        if (
            (editor.state.selection.empty && !editor.isActive("link")) ||
            selected.trim() === href
        ) {
            onDone();
            void insertTitledLink(editor, href);
            return;
        }
        editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
        onDone();
        // the page title is the anchor's title, so it shows on hover even when the visible text is the user's own
        void linkTitleForUrl(href).then((pageTitle) => {
            if (editor.isDestroyed) return;
            editor.chain().setTextSelection({ from, to }).setLink({ href, title: pageTitle }).run();
        });
    };

    return (
        <form
            className="flex flex-col gap-2"
            onSubmit={(event) => {
                event.preventDefault();
                void apply();
            }}
        >
            <div className="flex items-center gap-1.5">
                <Input
                    autoFocus
                    value={value}
                    placeholder={t("collections.noteLinkPlaceholder")}
                    aria-label={t("collections.noteLinkPrompt")}
                    aria-invalid={invalid}
                    className="h-8"
                    onChange={(event) => {
                        setValue(event.target.value);
                        setInvalid(false);
                    }}
                />
                <WithTooltip label={t("collections.noteLinkApply")} shortcut="Enter">
                    <Button
                        type="submit"
                        size="icon"
                        className="h-8 w-8 shrink-0"
                        aria-label={t("collections.noteLinkApply")}
                    >
                        <Check className="h-4 w-4" />
                    </Button>
                </WithTooltip>
            </div>
            {invalid ? (
                <p className="text-destructive text-xs">{t("messages.invalidItemUrl")}</p>
            ) : null}
            {initialHref ? (
                <div className="flex gap-1.5">
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 flex-1"
                        disabled={!href}
                        onClick={() => href && openNoteLink(href)}
                    >
                        <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                        {t("collections.noteLinkOpen")}
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 flex-1"
                        onClick={() => {
                            editor.chain().focus().extendMarkRange("link").unsetLink().run();
                            onDone();
                        }}
                    >
                        <Unlink className="mr-1.5 h-3.5 w-3.5" />
                        {t("collections.noteUnlink")}
                    </Button>
                </div>
            ) : null}
        </form>
    );
};

type LinkPopoverProps = {
    editor: Editor;
    active: boolean;
    href: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
};

/** Toolbar link control. Opens from the button or Mod-K. */
export const LinkPopover = ({ editor, active, href, open, onOpenChange }: LinkPopoverProps) => {
    const { t } = useTranslation();
    return (
        // modal so its focus scope stacks over the dialog's trap and the input keeps focus
        <Popover modal open={open} onOpenChange={onOpenChange}>
            <WithTooltip label={t("collections.noteLink")} shortcut="Mod-k">
                <PopoverTrigger asChild>
                    <ToolbarButton aria-label={t("collections.noteLink")} active={active}>
                        <Link2 className="h-4 w-4" />
                    </ToolbarButton>
                </PopoverTrigger>
            </WithTooltip>
            <PopoverContent
                className="w-72 p-2"
                onCloseAutoFocus={(event) => {
                    event.preventDefault();
                    editor.commands.focus();
                }}
            >
                <LinkForm editor={editor} initialHref={href} onDone={() => onOpenChange(false)} />
            </PopoverContent>
        </Popover>
    );
};
