import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { Portal as TooltipPortal } from "@radix-ui/react-tooltip";
import { type ButtonHTMLAttributes, type ReactNode, forwardRef } from "react";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * Display form of a TipTap shortcut such as `Mod-Shift-x`.
 * `Mod` reads as Cmd on Apple platforms and Ctrl elsewhere.
 */
export const shortcutLabel = (keys: string): string =>
    keys
        .split("-")
        .map((key) => {
            if (key === "Mod") return isMac ? "Cmd" : "Ctrl";
            if (key === "Alt" && isMac) return "Option";
            return key.length === 1 ? key.toUpperCase() : key;
        })
        .join("+");

type ToolbarButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
    active?: boolean;
};

/**
 * Square toolbar button. Mousedown is swallowed so the editor keeps its selection
 * while a command runs. Forwards its ref so menus and popovers can use it as a trigger.
 */
export const ToolbarButton = forwardRef<HTMLButtonElement, ToolbarButtonProps>(
    ({ active, className, onMouseDown, ...props }, ref) => (
        <button
            ref={ref}
            type="button"
            aria-pressed={active}
            onMouseDown={(event) => {
                event.preventDefault();
                onMouseDown?.(event);
            }}
            className={cn(
                "inline-flex h-7 min-w-7 shrink-0 items-center justify-center gap-0.5 rounded-md px-1 text-muted-foreground transition-colors",
                "hover:bg-accent hover:text-accent-foreground",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                "disabled:pointer-events-none disabled:opacity-40",
                "data-[state=open]:bg-accent data-[state=open]:text-accent-foreground",
                active && "bg-accent text-foreground",
                className
            )}
            {...props}
        />
    )
);
ToolbarButton.displayName = "ToolbarButton";

type WithTooltipProps = {
    label: string;
    /** TipTap key string such as `Mod-b`. */
    shortcut?: string;
    children: ReactNode;
};

/** Hover hint with the action name and its keyboard shortcut. */
export const WithTooltip = ({ label, shortcut, children }: WithTooltipProps) => (
    <Tooltip>
        <TooltipTrigger asChild>{children}</TooltipTrigger>
        {/* portaled: the toolbar sits in an overflow-hidden frame that would clip the hint */}
        <TooltipPortal>
            <TooltipContent side="bottom" className="flex items-center gap-2 px-2 py-1 text-xs">
                <span>{label}</span>
                {shortcut ? (
                    <kbd className="rounded border bg-muted px-1 font-mono text-[10px] text-muted-foreground">
                        {shortcutLabel(shortcut)}
                    </kbd>
                ) : null}
            </TooltipContent>
        </TooltipPortal>
    </Tooltip>
);

type ToolButtonProps = {
    label: string;
    shortcut?: string;
    active?: boolean;
    disabled?: boolean;
    onPress: () => void;
    children: ReactNode;
};

/** Toolbar button with its tooltip. */
export const ToolButton = ({
    label,
    shortcut,
    active,
    disabled,
    onPress,
    children,
}: ToolButtonProps) => (
    <WithTooltip label={label} shortcut={shortcut}>
        <ToolbarButton aria-label={label} active={active} disabled={disabled} onClick={onPress}>
            {children}
        </ToolbarButton>
    </WithTooltip>
);

/** Groups related buttons so a wrapped toolbar breaks between groups, not inside them. */
export const ToolbarGroup = ({ children }: { children: ReactNode }) => (
    <div className="flex items-center gap-0.5">{children}</div>
);

export const ToolbarSeparator = () => (
    <div aria-hidden className="mx-0.5 h-5 w-px shrink-0 bg-border" />
);
