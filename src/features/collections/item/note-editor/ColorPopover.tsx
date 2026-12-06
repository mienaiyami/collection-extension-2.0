import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { Editor } from "@tiptap/react";
import { Ban, ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ToolbarButton, WithTooltip } from "./toolbar-button";

/** Text colors that stay readable on every preset note fill. */
const TEXT_COLORS = [
    "#6b7280",
    "#dc2626",
    "#ea580c",
    "#ca8a04",
    "#16a34a",
    "#2563eb",
    "#9333ea",
    "#db2777",
];

/** Light highlights. Highlighted text is drawn dark, see `.note-prose mark`. */
const HIGHLIGHT_COLORS = [
    "#fef08a",
    "#bbf7d0",
    "#bfdbfe",
    "#e9d5ff",
    "#fbcfe8",
    "#fecaca",
    "#fed7aa",
    "#e5e7eb",
];

const swatchClass =
    "relative h-6 w-6 shrink-0 rounded-md border border-black/10 transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-popover";

const selectedClass = "ring-2 ring-foreground ring-offset-1 ring-offset-popover";

type SwatchRowProps = {
    label: string;
    colors: readonly string[];
    value: string | null;
    clearLabel: string;
    onPick: (color: string) => void;
    onClear: () => void;
    /** Native picker input. Applied without refocusing the editor so the picker stays open. */
    onCustom: (color: string) => void;
    customLabel: string;
    sample: "text" | "fill";
};

const SwatchRow = ({
    label,
    colors,
    value,
    clearLabel,
    onPick,
    onClear,
    onCustom,
    customLabel,
    sample,
}: SwatchRowProps) => {
    const isCustom = value !== null && !colors.includes(value);
    return (
        <div className="flex flex-col gap-1.5">
            <span className="font-medium text-muted-foreground text-xs">{label}</span>
            <div className="flex flex-wrap items-center gap-1.5">
                <button
                    type="button"
                    aria-label={clearLabel}
                    title={clearLabel}
                    aria-pressed={value === null}
                    onClick={onClear}
                    className={cn(
                        swatchClass,
                        "flex items-center justify-center bg-background text-muted-foreground",
                        value === null && selectedClass
                    )}
                >
                    <Ban className="h-3.5 w-3.5" />
                </button>
                {colors.map((color) => (
                    <button
                        key={color}
                        type="button"
                        aria-label={color}
                        title={color}
                        aria-pressed={value === color}
                        onClick={() => onPick(color)}
                        className={cn(
                            swatchClass,
                            sample === "text" &&
                                "flex items-center justify-center bg-background font-semibold text-sm",
                            value === color && selectedClass
                        )}
                        style={sample === "text" ? { color } : { backgroundColor: color }}
                    >
                        {sample === "text" ? "A" : null}
                    </button>
                ))}
                <label
                    title={customLabel}
                    className={cn(
                        swatchClass,
                        "cursor-pointer overflow-hidden focus-within:ring-2 focus-within:ring-ring",
                        isCustom
                            ? selectedClass
                            : "bg-[conic-gradient(from_0deg,#f87171,#fbbf24,#4ade80,#38bdf8,#a78bfa,#f87171)]"
                    )}
                    style={isCustom && value ? { backgroundColor: value } : undefined}
                >
                    <input
                        type="color"
                        aria-label={customLabel}
                        value={value ?? (sample === "text" ? "#000000" : "#fef08a")}
                        onChange={(event) => onCustom(event.target.value)}
                        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    />
                </label>
            </div>
        </div>
    );
};

type ColorPopoverProps = {
    editor: Editor;
    textColor: string | null;
    highlight: string | null;
};

/** Text color and highlight for the selection, in one popover like the Simple Editor. */
export const ColorPopover = ({ editor, textColor, highlight }: ColorPopoverProps) => {
    const { t } = useTranslation();
    const label = t("collections.noteColorMenu");
    return (
        // modal so its focus scope stacks over the dialog's trap
        <Popover modal>
            <WithTooltip label={label} shortcut="Mod-Shift-h">
                <PopoverTrigger asChild>
                    <ToolbarButton aria-label={label} active={Boolean(textColor || highlight)}>
                        <span
                            className="flex h-5 w-5 flex-col items-center justify-center rounded-sm font-semibold text-sm leading-none"
                            style={
                                highlight
                                    ? { backgroundColor: highlight, color: "#1c1917" }
                                    : undefined
                            }
                        >
                            A
                            <span
                                className="mt-0.5 h-0.5 w-3.5 rounded-full"
                                style={{ backgroundColor: textColor ?? "currentColor" }}
                            />
                        </span>
                        <ChevronDown className="h-3 w-3 opacity-60" />
                    </ToolbarButton>
                </PopoverTrigger>
            </WithTooltip>
            <PopoverContent
                className="flex w-64 flex-col gap-3 p-3"
                onCloseAutoFocus={(event) => {
                    event.preventDefault();
                    editor.commands.focus();
                }}
            >
                <SwatchRow
                    label={t("collections.noteTextColor")}
                    colors={TEXT_COLORS}
                    value={textColor}
                    clearLabel={t("collections.noteColorDefault")}
                    customLabel={t("collections.noteColorCustom")}
                    sample="text"
                    onPick={(color) => editor.chain().focus().setColor(color).run()}
                    onClear={() => editor.chain().focus().unsetColor().run()}
                    onCustom={(color) => editor.chain().setColor(color).run()}
                />
                <SwatchRow
                    label={t("collections.noteHighlight")}
                    colors={HIGHLIGHT_COLORS}
                    value={highlight}
                    clearLabel={t("collections.noteHighlightNone")}
                    customLabel={t("collections.noteColorCustom")}
                    sample="fill"
                    onPick={(color) => editor.chain().focus().setHighlight({ color }).run()}
                    onClear={() => editor.chain().focus().unsetHighlight().run()}
                    onCustom={(color) => editor.chain().setHighlight({ color }).run()}
                />
            </PopoverContent>
        </Popover>
    );
};
