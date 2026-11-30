import { useVirtualizer } from "@tanstack/react-virtual";
import { type ReactNode, type RefObject, useLayoutEffect, useState } from "react";

/**
 * Reorder lays out every mounted row, so drag, shift-range, and keyboard focus stay on that path.
 * Above this count the list switches to a window and drag is off.
 * Upgrade path: an id-array drag that does not use Reorder.
 */
export const LIST_REORDER_CEILING = 200;

/** First guess for a collection row before it is measured. Height follows the root font size. */
export const COLLECTION_ROW_ESTIMATE = 72;

/** First guess for an item row before it is measured. Height follows the root font size. */
export const ITEM_ROW_ESTIMATE = 104;

/**
 * Extra rows mounted outside the visible window.
 * Keeps a fast scroll from painting empty slots while the next rows are measured.
 * Upgrade path: raise this only if scroll still flashes blanks. It costs one row of render each way.
 */
export const LIST_OVERSCAN = 8;

type VirtualRowsProps<T> = {
    items: T[];
    estimateSize: number;
    scrollRef: RefObject<HTMLDivElement | null>;
    getKey: (item: T) => string;
    renderItem: (item: T) => ReactNode;
};

/**
 * Window of rows inside an existing scroll parent.
 * Not used together with Reorder: Reorder needs every row mounted, and these rows are positioned absolutely.
 */
export const VirtualRows = <T,>({
    items,
    estimateSize,
    scrollRef,
    getKey,
    renderItem,
}: VirtualRowsProps<T>) => {
    /*
     * The scroll node is committed with the parent, after this component's first render.
     * Holding it in state forces a second render once the node exists, so the window is not empty.
     */
    const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(null);
    useLayoutEffect(() => {
        setScrollElement(scrollRef.current);
    }, [scrollRef]);

    const virtualizer = useVirtualizer({
        count: items.length,
        getScrollElement: () => scrollElement,
        estimateSize: () => estimateSize,
        overscan: LIST_OVERSCAN,
        measureElement: (element) => element.getBoundingClientRect().height,
        getItemKey: (index) => {
            const item = items[index];
            return item ? getKey(item) : index;
        },
    });

    return (
        <div
            style={{
                height: virtualizer.getTotalSize(),
                width: "100%",
                position: "relative",
            }}
        >
            {virtualizer.getVirtualItems().map((virtualItem) => {
                const item = items[virtualItem.index];
                if (!item) return null;
                return (
                    <div
                        key={String(virtualItem.key)}
                        data-index={virtualItem.index}
                        ref={virtualizer.measureElement}
                        style={{
                            position: "absolute",
                            top: 0,
                            left: 0,
                            width: "100%",
                            transform: `translateY(${virtualItem.start}px)`,
                        }}
                    >
                        <div className="pb-2">{renderItem(item)}</div>
                    </div>
                );
            })}
        </div>
    );
};
