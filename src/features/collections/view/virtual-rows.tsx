import { defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";
import {
    type ReactNode,
    type PointerEvent as ReactPointerEvent,
    type RefObject,
    useEffect,
    useRef,
    useState,
} from "react";
import { moveItem, reorderDestinationIndex } from "./reorder-index";

/** First guess for a collection row before it is measured. Height follows the root font size. */
export const COLLECTION_ROW_ESTIMATE = 72;

/** First guess for an item row before it is measured. Height follows the root font size. */
export const ITEM_ROW_ESTIMATE = 104;

/**
 * Extra rows mounted outside the visible window.
 * Keeps a fast scroll from painting empty slots while the next rows are measured.
 */
export const LIST_OVERSCAN = 10;

/* Presses on controls keep their own gesture. The row body, including a note preview, starts a reorder. */
const REORDER_IGNORE =
    "button, a, input, textarea, select, label, [role='checkbox'], [contenteditable='true']";

/** Movement before a press becomes a reorder, so a click still opens the row. */
const REORDER_DRAG_SLOP = 5;

/** Distance from the scroller edge where a reorder drag starts scrolling the list. */
const REORDER_SCROLL_EDGE = 48;

/** Upper bound on auto-scroll speed so a drag at the edge does not skip rows faster than they can be measured. */
const REORDER_SCROLL_MAX = 16;

/** First viewport, used until the scroll element reports its own size. */
const LIST_INITIAL_RECT = { width: 540, height: 480 };

type DragSession = {
    pointerId: number;
    key: string;
    startX: number;
    startY: number;
    grabOffsetY: number;
    originLeft: number;
    originWidth: number;
    active: boolean;
    lastClientY: number;
    scrollRaf: number;
    host: HTMLDivElement | null;
    startOrder: string[];
};

type VirtualRowsProps<T> = {
    items: T[];
    estimateSize: number;
    scrollRef: RefObject<HTMLDivElement | null>;
    getKey: (item: T) => string;
    renderItem: (item: T) => ReactNode;
    /**
     * Live order while a pointer drag is in progress. Omitted when drag is off.
     * Storage stays with the caller.
     */
    onReorder?: (next: T[]) => void;
    /** Called once when a drag that changed the order ends. The argument is the order to persist. */
    onDragEnd?: (next: T[]) => void;
};

const sameOrder = (left: string[], right: string[]) =>
    left.length === right.length && left.every((key, index) => key === right[index]);

/** Scroll speed for a pointer inside the edge band. Zero when the pointer is in the middle. */
const scrollDelta = (rect: DOMRect, pointerY: number) => {
    if (pointerY < rect.top + REORDER_SCROLL_EDGE) {
        return (
            -((rect.top + REORDER_SCROLL_EDGE - pointerY) / REORDER_SCROLL_EDGE) *
            REORDER_SCROLL_MAX
        );
    }
    if (pointerY > rect.bottom - REORDER_SCROLL_EDGE) {
        return (
            ((pointerY - (rect.bottom - REORDER_SCROLL_EDGE)) / REORDER_SCROLL_EDGE) *
            REORDER_SCROLL_MAX
        );
    }
    return 0;
};

/*
 * The press that ends a drag also fires mouseup and click on the row.
 * Those open the collection or the link. Swallow that one gesture.
 */
const swallowRowOpen = () => {
    const stop = (gesture: Event) => {
        gesture.preventDefault();
        gesture.stopPropagation();
    };
    window.addEventListener("mouseup", stop, { capture: true, once: true });
    window.addEventListener("click", stop, { capture: true, once: true });
};

/**
 * Window of rows inside an existing scroll parent.
 * Rows stay in normal flow, with spacers for the parts that are not mounted.
 * When {@link VirtualRowsProps.onReorder} is set, a pointer drag moves ids using the
 * virtualizer's measured offsets. The dragged row is a detached copy, because the
 * source row can leave the window while the list scrolls.
 */
export const VirtualRows = <T,>({
    items,
    estimateSize,
    scrollRef,
    getKey,
    renderItem,
    onReorder,
    onDragEnd,
}: VirtualRowsProps<T>) => {
    const [dragKey, setDragKey] = useState<string | null>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const itemsRef = useRef(items);
    /* Last order sent to the parent. Index math keeps using the rendered items, which match the virtualizer. */
    const latestRef = useRef(items);
    const getKeyRef = useRef(getKey);
    const onReorderRef = useRef(onReorder);
    const onDragEndRef = useRef(onDragEnd);
    const sessionRef = useRef<DragSession | null>(null);
    const releaseRef = useRef<(persist: boolean) => void>(() => {});
    itemsRef.current = items;
    getKeyRef.current = getKey;
    onReorderRef.current = onReorder;
    onDragEndRef.current = onDragEnd;
    if (!sessionRef.current?.active) latestRef.current = items;

    const dragIndex = dragKey === null ? -1 : items.findIndex((item) => getKey(item) === dragKey);

    const virtualizer = useVirtualizer({
        count: items.length,
        getScrollElement: () => scrollRef.current,
        estimateSize: () => estimateSize,
        overscan: LIST_OVERSCAN,
        initialRect: LIST_INITIAL_RECT,
        measureElement: (element) => element.getBoundingClientRect().height,
        getItemKey: (index) => {
            const item = items[index];
            return item ? getKey(item) : index;
        },
        /*
         * The dragged id stays mounted so its measured height does not fall back to the
         * estimate while the pointer holds it and the window scrolls.
         */
        ...(dragIndex < 0
            ? {}
            : {
                  rangeExtractor: (range: Parameters<typeof defaultRangeExtractor>[0]) => {
                      const indexes = defaultRangeExtractor(range).slice();
                      if (!indexes.includes(dragIndex)) indexes.push(dragIndex);
                      return indexes;
                  },
              }),
    });
    const virtualizerRef = useRef(virtualizer);
    virtualizerRef.current = virtualizer;

    useEffect(() => {
        return () => {
            releaseRef.current(false);
        };
    }, []);

    const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (!onReorderRef.current || sessionRef.current) return;
        if (event.button !== 0) return;
        const target = event.target;
        if (!(target instanceof Element)) return;
        if (target.closest(REORDER_IGNORE)) return;
        const row = target.closest("[data-reorder-key]");
        if (!(row instanceof HTMLElement) || !event.currentTarget.contains(row)) return;
        const key = row.getAttribute("data-reorder-key");
        const card = row.querySelector("[data-collection-id], [data-url-id]");
        if (!key || !(card instanceof HTMLElement)) return;

        const cardRect = card.getBoundingClientRect();
        const session: DragSession = {
            pointerId: event.pointerId,
            key,
            startX: event.clientX,
            startY: event.clientY,
            grabOffsetY: event.clientY - cardRect.top,
            originLeft: cardRect.left,
            originWidth: cardRect.width,
            active: false,
            lastClientY: event.clientY,
            scrollRaf: 0,
            host: null,
            startOrder: itemsRef.current.map((item) => getKeyRef.current(item)),
        };
        sessionRef.current = session;

        const reorderAt = (clientY: number) => {
            const list = listRef.current;
            const current = sessionRef.current;
            if (!list || !current?.active) return;
            const offset = Math.max(0, clientY - list.getBoundingClientRect().top);
            const hit = virtualizerRef.current.getVirtualItemForOffset(offset);
            if (!hit) return;
            /*
             * The hit index belongs to the rendered list. A newer order that has not
             * been painted yet must not be mixed with those measurements.
             */
            const order = itemsRef.current;
            const fromIndex = order.findIndex((item) => getKeyRef.current(item) === current.key);
            const toIndex = reorderDestinationIndex(
                fromIndex,
                hit.index,
                offset,
                hit.start,
                hit.size
            );
            const next = moveItem(order, fromIndex, toIndex);
            if (next === order) return;
            latestRef.current = next;
            onReorderRef.current?.(next);
        };

        const scrollStep = () => {
            const current = sessionRef.current;
            const scroller = scrollRef.current;
            if (!current?.active || !scroller) return;
            const rect = scroller.getBoundingClientRect();
            const pointerY = current.lastClientY;
            const delta = scrollDelta(rect, pointerY);
            if (delta !== 0) {
                scroller.scrollTop += delta;
                reorderAt(pointerY);
            }
            current.scrollRaf = window.requestAnimationFrame(scrollStep);
        };

        let bodyRestore: { cursor: string; userSelect: string } | null = null;

        const release = (persist: boolean) => {
            const current = sessionRef.current;
            if (!current) return;
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            window.removeEventListener("pointercancel", onUp);
            window.cancelAnimationFrame(current.scrollRaf);
            current.host?.remove();
            if (bodyRestore) {
                document.body.style.cursor = bodyRestore.cursor;
                document.body.style.userSelect = bodyRestore.userSelect;
                bodyRestore = null;
            }
            sessionRef.current = null;
            if (!persist || !current.active) return;
            setDragKey(null);
            swallowRowOpen();
            const next = latestRef.current;
            const nextKeys = next.map((item) => getKeyRef.current(item));
            if (!sameOrder(current.startOrder, nextKeys)) onDragEndRef.current?.(next);
        };
        releaseRef.current = release;

        const activate = () => {
            if (session.active) return;
            session.active = true;
            const clone = card.cloneNode(true);
            if (clone instanceof HTMLElement) {
                clone.removeAttribute("data-collection-id");
                clone.removeAttribute("data-url-id");
                clone.removeAttribute("id");
                // a second copy of a control id would point labels at the preview
                for (const node of clone.querySelectorAll("[id]")) node.removeAttribute("id");
                const host = document.createElement("div");
                host.setAttribute("aria-hidden", "true");
                host.style.position = "fixed";
                host.style.zIndex = "40";
                host.style.pointerEvents = "none";
                host.style.left = `${session.originLeft}px`;
                host.style.top = `${session.startY - session.grabOffsetY}px`;
                host.style.width = `${session.originWidth}px`;
                host.style.backdropFilter = "blur(4px)";
                host.style.boxShadow = "0 8px 24px -10px rgb(0 0 0 / 0.28)";
                host.append(clone);
                document.body.append(host);
                session.host = host;
            }
            bodyRestore = {
                cursor: document.body.style.cursor,
                userSelect: document.body.style.userSelect,
            };
            document.body.style.cursor = "grabbing";
            document.body.style.userSelect = "none";
            setDragKey(session.key);
            session.scrollRaf = window.requestAnimationFrame(scrollStep);
        };

        const onMove = (move: PointerEvent) => {
            if (move.pointerId !== session.pointerId) return;
            if (!session.active) {
                const distance = Math.hypot(
                    move.clientX - session.startX,
                    move.clientY - session.startY
                );
                if (distance < REORDER_DRAG_SLOP) return;
                activate();
            }
            move.preventDefault();
            session.lastClientY = move.clientY;
            if (session.host) {
                session.host.style.top = `${move.clientY - session.grabOffsetY}px`;
            }
            reorderAt(move.clientY);
        };

        const onUp = (end: PointerEvent) => {
            if (end.pointerId !== session.pointerId) return;
            release(true);
        };

        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        window.addEventListener("pointercancel", onUp);
    };

    const virtualItems = virtualizer.getVirtualItems();
    /*
     * A zero-height scrollport yields no window, which paints a blank list.
     * Mount every row in that case so the page still has its content.
     */
    const windowItems =
        virtualItems.length > 0 || items.length === 0
            ? virtualItems
            : items.map((item, index) => ({
                  key: getKey(item),
                  index,
                  start: 0,
                  end: 0,
              }));
    const firstItem = windowItems[0];
    const lastItem = windowItems[windowItems.length - 1];
    const lead = firstItem && virtualItems.length > 0 ? firstItem.start : 0;
    const tail =
        lastItem && virtualItems.length > 0
            ? Math.max(0, virtualizer.getTotalSize() - lastItem.end)
            : 0;

    return (
        <div ref={listRef} onPointerDown={onPointerDown}>
            {lead > 0 ? <div style={{ height: lead }} /> : null}
            {windowItems.map((virtualItem) => {
                const item = items[virtualItem.index];
                if (!item) return null;
                const key = String(virtualItem.key);
                return (
                    <div
                        key={key}
                        data-index={virtualItem.index}
                        data-reorder-key={key}
                        ref={virtualizer.measureElement}
                        style={{ opacity: dragKey === key ? 0 : undefined }}
                    >
                        <div className="pb-2">{renderItem(item)}</div>
                    </div>
                );
            })}
            {tail > 0 ? <div style={{ height: tail }} /> : null}
        </div>
    );
};
