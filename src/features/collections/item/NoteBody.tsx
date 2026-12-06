import { cn } from "@/lib/utils";
import { renderJSONContentToReactElement } from "@tiptap/static-renderer/json/react";
import type { CSSProperties, ReactNode } from "react";
import { getSafeItemImageSrc, parseItemUrl } from "./edit-item";
import {
    IMAGE_PLACEHOLDER_TYPE,
    type NoteDoc,
    noteImageAlign,
    noteImageWidth,
    noteMarkColor,
    noteTextAlign,
} from "./note-doc";

type RenderNode = {
    text?: string;
    attrs?: Record<string, unknown>;
};

type RenderMark = { attrs?: Record<string, unknown> };

type NodeProps = { node: RenderNode; children?: ReactNode };

type MarkProps = { mark: RenderMark; children?: ReactNode };

const attrString = (attrs: Record<string, unknown> | undefined, key: string): string => {
    const value = attrs?.[key];
    return typeof value === "string" ? value : "";
};

const alignStyle = (attrs: Record<string, unknown> | undefined): CSSProperties | undefined => {
    const align = noteTextAlign(attrs);
    return align ? { textAlign: align } : undefined;
};

const imageJustify = { left: "justify-start", center: "justify-center", right: "justify-end" };

/**
 * Builds a renderer for stored notes. Links, images, and colors are checked again
 * here because synced JSON is untrusted. Unknown node types fall through to their children.
 *
 * @param linksClickable False in the list preview, where a click on the row opens the note.
 */
const createRenderer = (linksClickable: boolean) =>
    renderJSONContentToReactElement({
        nodeMapping: {
            doc: ({ children }) => <>{children}</>,
            paragraph: ({ node, children }: NodeProps) => (
                <p style={alignStyle(node.attrs)}>{children}</p>
            ),
            heading: ({ node, children }: NodeProps) => {
                const level = node.attrs?.level;
                const style = alignStyle(node.attrs);
                if (level === 1) return <h1 style={style}>{children}</h1>;
                if (level === 2) return <h2 style={style}>{children}</h2>;
                return <h3 style={style}>{children}</h3>;
            },
            text: ({ node }: NodeProps) => node.text ?? "",
            hardBreak: () => <br />,
            bulletList: ({ children }) => <ul>{children}</ul>,
            orderedList: ({ children }) => <ol>{children}</ol>,
            listItem: ({ children }) => <li>{children}</li>,
            taskList: ({ children }) => <ul data-type="taskList">{children}</ul>,
            taskItem: ({ node, children }: NodeProps) => {
                const checked = node.attrs?.checked === true;
                return (
                    <li data-checked={checked}>
                        <label>
                            <input
                                type="checkbox"
                                checked={checked}
                                disabled
                                readOnly
                                tabIndex={linksClickable ? undefined : -1}
                            />
                        </label>
                        <div>{children}</div>
                    </li>
                );
            },
            blockquote: ({ children }) => <blockquote>{children}</blockquote>,
            codeBlock: ({ children }) => (
                <pre>
                    <code>{children}</code>
                </pre>
            ),
            horizontalRule: () => <hr />,
            image: ({ node }: NodeProps) => {
                const src = getSafeItemImageSrc(attrString(node.attrs, "src"));
                if (!src) return null;
                const width = noteImageWidth(node.attrs) ?? "100%";
                return (
                    <div className={cn("flex", imageJustify[noteImageAlign(node.attrs)])}>
                        <img
                            src={src}
                            alt={attrString(node.attrs, "alt")}
                            loading="lazy"
                            draggable={false}
                            style={{ width }}
                        />
                    </div>
                );
            },
            [IMAGE_PLACEHOLDER_TYPE]: () => null,
        },
        markMapping: {
            bold: ({ children }) => <strong>{children}</strong>,
            italic: ({ children }) => <em>{children}</em>,
            underline: ({ children }) => <u>{children}</u>,
            strike: ({ children }) => <s>{children}</s>,
            code: ({ children }) => <code>{children}</code>,
            highlight: ({ mark, children }: MarkProps) => {
                const color = noteMarkColor(mark.attrs);
                return (
                    <mark style={color ? { backgroundColor: color } : undefined}>{children}</mark>
                );
            },
            textStyle: ({ mark, children }: MarkProps) => {
                const color = noteMarkColor(mark.attrs);
                return color ? <span style={{ color }}>{children}</span> : <>{children}</>;
            },
            link: ({ mark, children }: MarkProps) => {
                const href = parseItemUrl(attrString(mark.attrs, "href"));
                const title = attrString(mark.attrs, "title") || undefined;
                if (!href || !linksClickable) {
                    return (
                        <span className="underline" title={title}>
                            {children}
                        </span>
                    );
                }
                return (
                    <a href={href} title={title} target="_blank" rel="noopener noreferrer">
                        {children}
                    </a>
                );
            },
        },
        unhandledNode: ({ children }) => <>{children}</>,
        unhandledMark: ({ children }) => <>{children}</>,
    });

const renderReadable = createRenderer(true);
const renderPreview = createRenderer(false);

type NoteBodyProps = {
    content: NoteDoc;
    /** List preview: links render as text so the whole block opens the note. */
    preview?: boolean;
    className?: string;
};

/** Formatted note body, read-only. */
export const NoteBody = ({ content, preview = false, className }: NoteBodyProps) => (
    <div className={cn("note-prose", className)}>
        {(preview ? renderPreview : renderReadable)({ content })}
    </div>
);
