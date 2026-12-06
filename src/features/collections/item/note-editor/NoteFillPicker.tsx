import { cn } from "@/lib/utils";
import { Ban } from "lucide-react";
import { useTranslation } from "react-i18next";
import { DEFAULT_NOTE_COLOR, NOTE_COLOR_PRESETS } from "../note-doc";

const swatchClass =
    "relative h-6 w-6 shrink-0 rounded-full border border-black/15 transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const selectedClass = "ring-2 ring-foreground ring-offset-2 ring-offset-background";

type NoteFillPickerProps = {
    value: string | null;
    onChange: (color: string | null) => void;
};

/**
 * Note fill for the editor surface and the list row. Presets are stored hex fills.
 * The last swatch opens the native picker for a custom fill.
 */
export const NoteFillPicker = ({ value, onChange }: NoteFillPickerProps) => {
    const { t } = useTranslation();
    const presets: readonly string[] = NOTE_COLOR_PRESETS;
    const isCustom = value !== null && !presets.includes(value);
    return (
        <fieldset className="m-0 flex min-w-0 items-center gap-3 border-0 p-0">
            <legend className="sr-only">{t("collections.noteColor")}</legend>
            <span aria-hidden className="font-medium text-muted-foreground text-xs">
                {t("collections.noteColor")}
            </span>
            <div className="flex flex-wrap items-center gap-2">
                <button
                    type="button"
                    aria-pressed={value === null}
                    aria-label={t("collections.noteColorNone")}
                    title={t("collections.noteColorNone")}
                    onClick={() => onChange(null)}
                    className={cn(
                        swatchClass,
                        "flex items-center justify-center bg-background text-muted-foreground",
                        value === null && selectedClass
                    )}
                >
                    <Ban className="h-3.5 w-3.5" />
                </button>
                {NOTE_COLOR_PRESETS.map((swatch) => (
                    <button
                        key={swatch}
                        type="button"
                        aria-pressed={value === swatch}
                        aria-label={swatch}
                        title={swatch}
                        onClick={() => onChange(swatch)}
                        style={{ backgroundColor: swatch }}
                        className={cn(swatchClass, value === swatch && selectedClass)}
                    />
                ))}
                <label
                    title={t("collections.noteColorCustom")}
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
                        value={value ?? DEFAULT_NOTE_COLOR}
                        onChange={(event) => onChange(event.target.value)}
                        aria-label={t("collections.noteColorCustom")}
                        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    />
                </label>
            </div>
        </fieldset>
    );
};
