# Virtual list reorder research

Researched 7 December 2026 from primary sources only: Motion's docs and `Reorder` source, TanStack Virtual's API docs and `virtual-core` source, dnd-kit's sortable docs and the virtualized story, Atlassian's Pragmatic drag and drop docs plus the `react-beautiful-dnd` virtual-list pattern, and Adobe's React Aria docs and pull requests. Each claim points at the page that owns it. Blog roundups were not used.

The list now windows every collection list and item list and reorders by id. The sections below are the sources for that choice, including why Motion's reorder dropped every unmounted id.

This note records what those sources say. It is not an implementation design, and it does not change the extension.

## What this extension does today

The behavior in this section is the list before the id drag replaced Motion. The code no longer uses a row ceiling. The old ceiling is recorded here because the sources below were read against it.

These facts come from this repository.

`LIST_REORDER_CEILING` is 200. At or below that count the list mounts every row so drag works. Above it, `@tanstack/react-virtual` windows the rows and drag is off. The comment on the constant names the upgrade as "an id-array drag that does not use Reorder." (`src/features/collections/view/virtual-rows.tsx`)

`LIST_OVERSCAN` is 8. The virtualizer uses `estimateSize`, `measureElement` via `getBoundingClientRect().height`, and `getItemKey`. Rendered rows are absolutely positioned with `translateY` of `virtualItem.start`. The component comment says it is not used together with Reorder, because Reorder needs every row mounted and these rows are positioned absolutely. (`src/features/collections/view/virtual-rows.tsx`)

The lockfile pinned `framer-motion@10.16.5` when this note was written. The app no longer depends on it. `@tanstack/react-virtual` stays at 3.13.6. (`pnpm-lock.yaml`)

`canDrag` is already limited to an empty search and the default sort. That gate is unchanged by anything below.

## 1. Motion / Framer Reorder

### What the docs say

The Reorder page describes `Reorder.Group` with a `values` array and `onReorder`, and `Reorder.Item` with a matching `value`. The sample maps every value to an item. The page does not mention virtualization, windowing, or unmounted items. ([Reorder](https://motion.dev/docs/react-reorder))

On that same page:

- The dragged item stays in the list. `Reorder.Item` sets a `z-index` on the dragged item, and that only paints above siblings when the item's `position` is not `static`.
- Auto-scroll: if the group is inside a scrollable container, dragging toward the top or bottom scrolls that container, faster as the pointer gets closer to the edge.
- Keyboard: tabbing in focuses the first element. Arrow keys move focus. Home and End focus the first and last items. Space grabs; arrows then move the grabbed item one place; Home and End move it to the start or end; Space drops; Escape drops and restores the order from before the grab. `whileDrag` is active during a keyboard grab. The drag callbacks do not fire, because there is no pointer.

### What version 10.16.5 does

This extension locks `framer-motion@10.16.5`. In that tag, `updateOrder` calls `onReorder` with the measured `order` mapped to values and filtered to values still present in the `values` prop. Items that were never registered are absent from that array. The file has no comment about virtualization, and this `Group` does not register a keyboard handler. ([Group.tsx at v10.16.5](https://github.com/motiondivision/motion/blob/v10.16.5/packages/framer-motion/src/components/Reorder/Group.tsx))

That is the behavior behind the ceiling in this repo: a reorder callback that only contains mounted, measured items cannot be written back over a longer id array without dropping the rest.

### What current main does

Pull request [#3636](https://github.com/motiondivision/motion/pull/3636), merged 16 March 2026, states the bug: `onReorder` returned only measured items, so offscreen virtualized items were dropped. The fix applied the single adjacent swap from `checkReorder` onto a copy of the full `values` array. It links issue [#3061](https://github.com/motiondivision/motion/issues/3061), opened 12 February 2025, which asked Reorder to track items that had not been rendered.

`main` has moved past that patch. The package file on `main` is `framer-motion` 15.0.1. ([package.json](https://github.com/motiondivision/motion/blob/main/packages/framer-motion/package.json)) `commit` in `Group` now walks `values` and replaces only entries that are present in the measured-item map, leaving every other value in its slot:

```ts
const newValues = values.map((value) =>
  items.current.has(value) ? newOrder[i++].value : value
)
```

The comment above `commit` says this writes the new order of the measured items back into the slots they hold in `values`, leaving unmeasured values, "e.g. virtualized", in place. Entries leave that map when the value is no longer in `values`. The file does not delete an entry when its element unmounts. ([Group.tsx](https://github.com/motiondivision/motion/blob/main/packages/framer-motion/src/components/Reorder/Group.tsx))

`checkReorder` on a vertical axis still swaps with the next measured neighbor only. It compares the dragged item's measured `min` or `max`, plus the drag offset, with the neighbor's center. No velocity means no swap. ([check-reorder.ts](https://github.com/motiondivision/motion/blob/main/packages/framer-motion/src/components/Reorder/utils/check-reorder.ts))

`Reorder.Item` registers its layout from `onLayoutMeasure`. `onDrag` calls `updateOrder` and `autoScrollIfNeeded`. The dragged node is that item, not a portal. Auto-scroll finds a scrollable ancestor (`overflow` `auto` or `scroll`, and content larger than the client size), starts only when velocity points at the edge, and scrolls inside a 50px edge band, capped at 1.5px per millisecond scaled by the frame delta. ([Item.tsx](https://github.com/motiondivision/motion/blob/main/packages/framer-motion/src/components/Reorder/Item.tsx), [auto-scroll.ts](https://github.com/motiondivision/motion/blob/main/packages/framer-motion/src/components/Reorder/utils/auto-scroll.ts))

Keyboard handling on `main` is stricter than the docs table. The `onKeyDown` comment says focus moves between rendered items. When the item is not grabbed, the list passed to `keyTarget` is the measured order filtered with `isRendered` (`element.isConnected`). When it is grabbed, the list is the measured order, and `commit` writes that permutation back into the measured slots. ([Group.tsx](https://github.com/motiondivision/motion/blob/main/packages/framer-motion/src/components/Reorder/Group.tsx)) The docs page still describes Home and End as the first and last items, and does not mention a rendered subset. ([Reorder](https://motion.dev/docs/react-reorder))

### The virtualized fixture

`main` includes a Cypress test, "Reorder with virtualized list (@tanstack/react-virtual)", and a fixture that renders 50 fixed-height rows through `useVirtualizer` with `overscan: 0`. Rows that are outside the window are replaced by padding spacers (`paddingTop` from the first virtual item's `start`, `paddingBottom` from `getTotalSize()` minus the last item's `end`). `Reorder.Group` wraps those in-flow rows. The test drags a visible item and asserts that all 50 ids are still in the order array. ([reorder-virtualized.tsx](https://github.com/motiondivision/motion/blob/main/dev/react/src/tests/reorder-virtualized.tsx), [reorder-virtualized.ts](https://github.com/motiondivision/motion/blob/main/packages/framer-motion/cypress/integration/reorder-virtualized.ts))

That fixture does not use absolute positioning. It uses one fixed `ITEM_HEIGHT` of 50. It does not drag an item until the source row has scrolled out of the mounted window.

### Variable row height

A vertical swap uses the measured boxes of registered items. A row that has never registered stays in its slot and is not a swap target. A row that has registered and then unmounted keeps the layout box from its last `onLayoutMeasure`, because unmount does not remove the map entry. The published fixture never varies row height, so the sources do not show how those stale boxes behave under variable measurement.

## 2. TanStack Virtual

The Virtualizer API page does not mention drag-and-drop, sortable lists, or a drop index. ([Virtualizer](https://tanstack.com/virtual/latest/docs/api/virtualizer))

TanStack Table's row drag-and-drop example reorders with `arrayMove` after `dataIds.indexOf(active.id)` and `dataIds.indexOf(over.id)`. It maps `table.getRowModel().rows`, not `getVirtualItems()`. That example is not a virtualized list. ([row-dnd example](https://github.com/TanStack/table/blob/main/examples/react/row-dnd/src/main.tsx)) A TanStack Virtual maintainer, answering "is there any example tanstack virtual with drag n drop?", pointed at the Pragmatic drag and drop virtual example rather than a Virtual example. ([Discussion #1007](https://github.com/TanStack/virtual/discussions/1007))

### What the virtualizer returns

`getVirtualItems()` returns the virtual items for the current state. Each `VirtualItem` has `key`, `index`, `start`, `end`, and `size`. `start` is the pixel offset mapped to `top` or `translateY`. `size` is `estimateSize(index)` until the element is measured; after `measureElement`, it is the measured number. The default measurement is `getBoundingClientRect()`. ([Virtualizer](https://tanstack.com/virtual/latest/docs/api/virtualizer), [VirtualItem](https://tanstack.com/virtual/latest/docs/api/virtual-item))

`getTotalSize()` is the total size in pixels of the virtualized items. `scrollToIndex(index, { align, behavior })` scrolls to that index. During smooth scrolling the virtualizer measures only a buffer around the target and skips items far from it. ([Virtualizer](https://tanstack.com/virtual/latest/docs/api/virtualizer))

### overscan

`overscan` is the number of items to render above and below the visible area. The default is `1`. Raising it costs render time and lowers the chance of blank rows while scrolling. When `lanes` is greater than 1, overscan counts whole rows. ([Virtualizer](https://tanstack.com/virtual/latest/docs/api/virtualizer))

`rangeExtractor` receives the visible range and returns the indexes to render. The default, `defaultRangeExtractor`, returns the visible indexes plus overscan. The docs name sticky headers as a reason to return extra indexes. ([Virtualizer](https://tanstack.com/virtual/latest/docs/api/virtualizer))

### Dynamic measurement

`estimateSize(index)` must return a size for every index. The docs recommend estimating the largest comfortable size when elements are measured dynamically, so the first scrollbar is closer to the truth. `measureElement` is optional and is invoked when an item needs a real size. `indexAttribute` defaults to `data-index`; a measured element without it is skipped. ([Virtualizer](https://tanstack.com/virtual/latest/docs/api/virtualizer))

`scrollMargin` is the pixel distance from the start of the scroll element to the start of the list. Absolute positioning subtracts it from `start`. ([Virtualizer](https://tanstack.com/virtual/latest/docs/api/virtualizer))

### Index from a pixel offset, without mounting every row

The API page does not document a drop-index helper. The class method that maps an offset to an item is `getVirtualItemForOffset`. It is present on `main` and in the tag this repo locks, `@tanstack/react-virtual@3.13.6`. ([virtual-core on main](https://github.com/TanStack/virtual/blob/main/packages/virtual-core/src/index.ts), [virtual-core at @tanstack/react-virtual@3.13.6](https://github.com/TanStack/virtual/blob/@tanstack/react-virtual@3.13.6/packages/virtual-core/src/index.ts))

`getMeasurements()` builds one record per index. A cached measured size is used when `getItemKey` hits `itemSizeCache`; otherwise the size is `estimateSize(index)`. Starts accumulate from those sizes plus `gap`. That loop does not read the DOM for unmounted indexes. `getVirtualItemForOffset(offset)` binary-searches those `start` values (`findNearestBinarySearch`) and returns the item with the greatest `start` that is still less than or equal to `offset`. The same search picks the window's `startIndex` from `scrollOffset` in `calculateRange`. ([virtual-core on main](https://github.com/TanStack/virtual/blob/main/packages/virtual-core/src/index.ts))

A pointer Y inside the scroll parent becomes that offset by adding the scroll offset and subtracting the list's position in the scroller (the quantity `scrollMargin` exists to name). The returned `index`, `start`, and `size` are enough to decide the destination in the id array. Rows that have never been measured contribute `estimateSize`, so the index is exact for measured prefixes and estimated after the last measurement.

Nothing in the TanStack Virtual docs scrolls on behalf of a drag. `scrollToIndex` is the documented way to bring an index into view after the id array changes. ([Virtualizer](https://tanstack.com/virtual/latest/docs/api/virtualizer))

### Variable row height

Variable height is the measured-size path above. `size` stays at the estimate until `measureElement` runs, and `start` of every later index depends on earlier sizes. A height change on a mounted row moves the starts after it. An offset lookup done with stale estimates lands on the estimated index, not the eventual measured one.

## 3. dnd-kit

The sortable preset docs list virtualized lists as a supported case and assign strategies:

- `rectSortingStrategy` does not support virtualized lists.
- `verticalListSortingStrategy` and `horizontalListSortingStrategy` do.

The same page says to use `DragOverlay` when the list is scrollable or taller than the viewport, and to render a presentational item in the overlay. Rendering the `useSortable` component inside `DragOverlay` collides ids, because `useSortable` is built on `useDraggable`. Reorder in the non-virtual sample is `arrayMove(items, items.indexOf(active.id), items.indexOf(over.id))`. ([sortable preset](https://github.com/dnd-kit/docs/blob/3cf8f8e6/presets/sortable/README.md))

`MultipleContainers` is a different story. It is not the virtualized example. The virtualized story is `5-Virtualized.story.tsx`. ([sortable stories](https://github.com/clauderic/dnd-kit/tree/master/stories/2%20-%20Presets/Sortable))

### The virtualized story

The story keeps an id array of 100 items. `SortableContext` receives that full id array and `verticalListSortingStrategy`. `react-tiny-virtual-list` renders the window: `itemSize={64}`, viewport 500 by 600. While a drag is active, `stickyIndices` is the active id's index, so that row stays mounted. `onDragEnd` sets the next array to `arrayMove(items, activeIndex, overIndex)` where both indexes are `items.indexOf(id)`. `over` is whichever mounted droppable `closestCenter` hit. The story does not compute an index from pointer Y. ([5-Virtualized.story.tsx](https://github.com/clauderic/dnd-kit/blob/master/stories/2%20-%20Presets/Sortable/5-Virtualized.story.tsx))

The dragged representation is a `DragOverlay` portaled to `document.body`, rendering a presentational `Item`. The in-list row is a `SortableItem` with `useDragOverlay`. ([5-Virtualized.story.tsx](https://github.com/clauderic/dnd-kit/blob/master/stories/2%20-%20Presets/Sortable/5-Virtualized.story.tsx))

The maintainer's note on virtualization says the same shape: use `DragOverlay`, hide the original sortable while it is dragged, and, if a ghost must remain in the list, pin that index with whatever "sticky indices" the virtualizer offers. `react-tiny-virtual-list` is the example given. ([issue #1003](https://github.com/clauderic/dnd-kit/issues/1003))

`DndContext` defaults `autoScroll` to `true`. The virtual story does not override it. A sensor can turn auto-scroll off for itself. ([DndContext.tsx](https://github.com/clauderic/dnd-kit/blob/master/packages/core/src/components/DndContext/DndContext.tsx))

### How the shift is computed

`verticalListSortingStrategy` does not read every row's height. The active item's rect supplies the shift: items strictly between the active index and the over index translate by `-activeNodeRect.height - gap` or the opposite sign. `getItemGap` uses the current rect and a neighbor rect; if the needed neighbor rect is missing, the gap is 0. The active item itself translates to the over item's rect. ([verticalListSorting.ts](https://github.com/clauderic/dnd-kit/blob/master/packages/sortable/src/strategies/verticalListSorting.ts))

`SortableContext` stores `activeIndex` and `overIndex` as `items.indexOf(id)` on the full id list passed in, while `sortedRects` comes from the droppable rects that have been measured. ([SortableContext.tsx](https://github.com/clauderic/dnd-kit/blob/master/packages/sortable/src/components/SortableContext.tsx))

The author wrote that layout animation in `useSortable` requires the component to be mounted while its index changes, and that virtualization breaks that for newly mounted elements. The workaround he gave is enough overscan that items are mounted before their indexes change. ([discussion #108](https://github.com/clauderic/dnd-kit/discussions/108))

### Keyboard

The story registers `KeyboardSensor` with `sortableKeyboardCoordinates`. That getter ignores droppables that have no rect. Among the ones that do, it keeps those on the arrow's side of the collision rect and returns the coordinates of the closest. It does not walk the id array. An unmounted row has no rect, so it is not an arrow-key target until it is measured. ([sortableKeyboardCoordinates.ts](https://github.com/clauderic/dnd-kit/blob/master/packages/sortable/src/sensors/keyboard/sortableKeyboardCoordinates.ts))

### Variable row height

The official virtual story uses a fixed `itemSize` of 64. The strategy shifts neighbors by the active item's height, plus a gap taken from adjacent measured rects. Rows with different heights still move by that one height. Indexes outside the mounted window have no rect, so they neither shift nor receive a drop until auto-scroll mounts them.

## 4. Atlassian Pragmatic drag and drop

### The current virtual example

The examples page has a Virtual section. It says Pragmatic drag and drop works with any virtual experience, because entities can be added, removed, or changed during a drag. It says the example uses TanStack Virtual and that any virtualizer is fine, and it points at the virtualization guide. The page does not include the example's source. ([Examples](https://atlassian.design/components/pragmatic-drag-and-drop/examples/))

The virtualization guide does not show a code sample of index math. It says:

- A `draggable` element may be removed during the drag, including by scrolling out of a window. Once removed, it receives no further events. Listen on a monitor or a drop target that stays mounted.
- A drop is detected from a `drop` on the innermost drop target, a `dragend` on the draggable, or later pointer activity if both of those nodes are gone. If the draggable was removed and the pointer is not over a drop target, `onDrop` waits until the user moves again after release.
- Make a stable element a drop target, such as the virtual list container or `body`, so a `drop` always fires.

The guide does not mention keyboard reorder, portals, or variable row height. ([Virtualization](https://atlassian.design/components/pragmatic-drag-and-drop/core-package/recipes/virtualization))

### Index from the row under the pointer

`getReorderDestinationIndex({ startIndex, indexOfTarget, closestEdgeOfTarget, axis })` returns the destination index in the array. Invalid indexes (`-1`) return `startIndex`. The same start and target return `startIndex`. A null edge returns `indexOfTarget`. Otherwise, moving forward lands on `indexOfTarget` when the closest edge is the far edge (`bottom` or `right`) and on `indexOfTarget - 1` when it is the near edge. Moving backward lands on `indexOfTarget + 1` for the far edge and `indexOfTarget` for the near edge. ([get-reorder-destination-index.ts](https://github.com/atlassian/pragmatic-drag-and-drop/blob/main/packages/hitbox/src/get-reorder-destination-index.ts))

`attachClosestEdge` records which allowed edge of a drop target element is closest to the pointer. `extractClosestEdge` reads it back. The hitbox docs show `getReorderDestinationIndex` and `reorderWithEdge` as the step that turns that edge plus the two indexes into the next array. The index of the target is data the rendered drop target already carries. The function does not measure the other rows. ([Hitbox](https://atlassian.design/components/pragmatic-drag-and-drop/optional-packages/hitbox/about))

Auto-scroll is a separate package. `autoScrollForElements({ element })` scrolls a registered element when the pointer is near its edges. Registration can change during a drag. The element does not have to be a drop target. `maxScrollSpeed` is `"standard"` or `"fast"`. ([Auto scroll](https://atlassian.design/components/pragmatic-drag-and-drop/optional-packages/auto-scroll/about))

### Keyboard

The accessibility guidelines say the core package does not add accessible controls, and they recommend against arrow-key directional movement. The reasons they list include screen-reader mode switching, operations that take many keystrokes, and controls that do not fit every layout. They tell you to put the same outcome on buttons or menus. The virtualization guide does not add a different keyboard model. ([Accessibility](https://atlassian.design/components/pragmatic-drag-and-drop/accessibility-guidelines))

### The react-window pattern in react-beautiful-dnd

Atlassian's earlier library documents virtual lists directly, with `react-window` and `react-virtualized` examples. It says to consider a virtual list above about 500 items. It says `react-beautiful-dnd` has no virtualizer of its own. Overscan of at least one is required, so a drag on the last visible row can still see another item. `Droppable` is set to `mode="virtual"`. `renderClone` is required, because the original draggable can unmount when it leaves the window; the clone is what the pointer drags. For a single list, the usual placeholder node is not inserted, because the list's height comes from `itemCount` and `itemSize` rather than from the sum of the mounted nodes. ([virtual-lists.md](https://github.com/atlassian/react-beautiful-dnd/blob/master/docs/patterns/virtual-lists.md))

The `react-window` list story uses `FixedSizeList` with `itemSize={100}`. Each row renders `Draggable` with `index={index}` from the row renderer. `onDragEnd` calls `reorder(quotes, result.source.index, result.destination.index)`. The clone reads `quotes[rubric.source.index]`. ([list.jsx](https://github.com/atlassian/react-beautiful-dnd/blob/master/stories/src/virtual/react-window/list.jsx))

The destination index is the `index` prop of the droppable row under the pointer, not a measurement of every row. The story's rows are fixed height. The pattern doc's note that height is `itemSize * itemCount` is the fixed-size virtualizer contract. A variable-size list still reorders by that `index` prop, as long as each mounted row passes its data index; the published list story does not demonstrate variable heights.

## 5. React Aria

The Virtualizer docs page does not mention drag-and-drop. Its list example wraps a `ListBox` in `Virtualizer` with `ListLayout` and does not pass `dragAndDropHooks`. It says `ListLayout` supports fixed or variable rows, and that variable rows need `estimatedRowSize` so the scrollbar can be sized. It says to set the same `orientation` on the collection so keyboard navigation matches the layout. It does not describe reorder. ([Virtualizer](https://react-aria.adobe.com/Virtualizer))

The ListBox drag example and the drag-and-drop guide do not mention `Virtualizer`. Reorder is `onReorder`: if `e.target.dropPosition` is `"before"`, `list.moveBefore(e.target.key, e.keys)`; if `"after"`, `list.moveAfter`. The move is by item key in the collection, not by a pixel measurement of every row. ([ListBox](https://react-aria.adobe.com/ListBox), [Drag and Drop](https://react-aria.adobe.com/dnd))

The library source does combine them, which the docs pages do not show side by side. The Virtualizer pull request says wrapping a collection in `Virtualizer` keeps the rest of the API, and that Virtualizer delegates keyboard navigation and drag and drop to the layout. ([PR #6518](https://github.com/adobe/react-spectrum/pull/6518)) Drop indicators are rendered by the collection renderer from `getDropTargetLayoutInfo`, and they are not part of the visible layout infos. ([PR #6631](https://github.com/adobe/react-spectrum/pull/6631)) `ListLayout` exposes `getDropTargetFromPoint(x, y, isValid)`. ([PR #7700](https://github.com/adobe/react-spectrum/pull/7700)) `ListBox` reads `isVirtualized` from the collection renderer and passes it to `useListBox`. A drag preview renders only when `renderDragPreview` is set; otherwise the preview slot is empty. ([ListBox.tsx](https://github.com/adobe/react-spectrum/blob/main/packages/react-aria-components/src/ListBox.tsx)) A later fix is specifically "When dragAndDropHooks are applied to a ListBox in a Virtualizer". ([PR #9150](https://github.com/adobe/react-spectrum/pull/9150))

### Keyboard

The drag-and-drop guide says keyboard and screen reader interactions have full parity with pointer dragging. Enter starts a drag, Tab moves between drop targets, Enter drops, Escape cancels. Inside a droppable collection, ArrowUp and ArrowDown select a drop position on or between items. The guide does not mention virtualization. ([Drag and Drop](https://react-aria.adobe.com/dnd)) A virtualizer fix persists the focused key during drag and drop so keyboard focus is not lost when only one of the before/after positions is rendered. ([PR #6644](https://github.com/adobe/react-spectrum/pull/6644))

### Variable row height

`ListLayout` documents variable rows through `estimatedRowSize` (the Virtualizer page) and `estimatedRowHeight` (the layout options in the docs PR). The drop target comes back from the layout's geometry for a point, then the collection moves keys. This note does not quote the body of `getDropTargetFromPoint`; the public contract is the point-to-target method plus `moveBefore` / `moveAfter`.

## 6. Production apps

No first-party engineering post or source file turned up, in the searches for this note, that describes both a virtualized list and drag reorder for Linear, Notion, Todoist, or Firefox bookmarks.

Linear's changelog records drag-and-drop of issues and, in 2025, scrolling a list while dragging. Those entries do not describe windowing. ([Improved Drag & Drop](https://linear.app/changelog/2023-04-27-improved-drag-and-drop), [changelog, October 2025](https://linear.app/changelog/page/5)) They are not evidence of a virtual-list technique.

Chrome's drag-and-drop guide computes the destination from mounted siblings. For a vertical list it compares the pointer with each sibling's `offsetTop + offsetHeight / 2`, and inserts before the first sibling whose midpoint is below the pointer. That walk requires the siblings to be in the DOM. The guide does not mention a virtualizer. ([Drag and drop](https://developer.chrome.com/docs/modern-web-guidance/guides/ui-behaviors/drag-and-drop))

Chrome's dynamic-sort guide is about applying an already chosen order to DOM nodes. It says that above roughly a thousand items, virtualize instead of keeping every node, and skip the view transition when virtualizing. It does not say how a drag would choose the index inside that window. ([Dynamic sort](https://developer.chrome.com/docs/modern-web-guidance/guides/ui-behaviors/dynamic-sort))

The Chrome bookmarks API documents `BookmarkTreeNode.index` and `bookmarks.move(id, { parentId, index })`. It does not describe how the bookmarks manager renders or reorders its UI. ([chrome.bookmarks](https://developer.chrome.com/docs/extensions/reference/api/bookmarks))

Firefox's bookmarks source doc describes the Places API and undo transactions. It does not describe a virtual list. ([Bookmarks.sys.mjs](https://firefox-source-docs.mozilla.org/browser/places/Bookmarks.html))

## 7. Keyboard reorder on a virtual list

| Library | What it documents | What that means once most rows are unmounted |
| --- | --- | --- |
| Motion, current docs | Arrows move focus; Space grabs; arrows move the grabbed item one place in the list; Home and End go to the ends; Escape restores. ([Reorder](https://motion.dev/docs/react-reorder)) | `main` source filters an ungrabbed move to rendered items, and a grabbed move to items that have a measurement. The docs page does not say this. ([Group.tsx](https://github.com/motiondivision/motion/blob/main/packages/framer-motion/src/components/Reorder/Group.tsx)) Version 10.16.5 has no keyboard handler in `Group`. |
| dnd-kit virtual story | `KeyboardSensor` plus `sortableKeyboardCoordinates`. ([5-Virtualized.story.tsx](https://github.com/clauderic/dnd-kit/blob/master/stories/2%20-%20Presets/Sortable/5-Virtualized.story.tsx)) | The getter only considers droppables that currently have a rect, then returns that rect's coordinates. It does not index the full id array. ([sortableKeyboardCoordinates.ts](https://github.com/clauderic/dnd-kit/blob/master/packages/sortable/src/sensors/keyboard/sortableKeyboardCoordinates.ts)) |
| Pragmatic drag and drop | Avoid arrow-key directional controls. Use a button or menu that performs the same move. ([Accessibility](https://atlassian.design/components/pragmatic-drag-and-drop/accessibility-guidelines)) | The virtualization guide does not add a keyboard path. |
| React Aria | Enter grabs, arrows choose a before/after/on position inside the collection, Enter drops, Escape cancels. ([Drag and Drop](https://react-aria.adobe.com/dnd)) | The virtualizer persists the focused key so focus survives when the drop indicator is the only extra node. ([PR #6644](https://github.com/adobe/react-spectrum/pull/6644)) The data move is still `moveBefore` / `moveAfter` on keys. |
| TanStack Virtual | No keyboard reorder. `scrollToIndex` scrolls an index into view. ([Virtualizer](https://tanstack.com/virtual/latest/docs/api/virtualizer)) | After the id array changes, `scrollToIndex` is how the row that now holds focus gets mounted again. |

The shared data operation, wherever a library actually reorders, is a move in the id array (or a move-before/move-after on keys). Focus follows only if something then scrolls that index into the window and focuses the mounted node. Measuring every row is not part of that operation.

## Comparison

| Library | Mechanism | Dragged row | Auto-scroll | Variable row height |
| --- | --- | --- | --- | --- |
| Motion 10.16.5 | `onReorder` receives only measured values. ([v10.16.5 Group](https://github.com/motiondivision/motion/blob/v10.16.5/packages/framer-motion/src/components/Reorder/Group.tsx)) | Stays in the list. | Documented for a scrollable ancestor. ([Reorder](https://motion.dev/docs/react-reorder)) | Swap uses measured neighbor boxes. Unmeasured ids are dropped from the callback. |
| Motion `main` (15.0.1) | Adjacent swap among registered layout boxes, written back into those slots of `values`. Unmeasured ids stay put. ([Group.tsx](https://github.com/motiondivision/motion/blob/main/packages/framer-motion/src/components/Reorder/Group.tsx)) | Stays the `Reorder.Item`. The fixture uses in-flow padding spacers, fixed height, `overscan: 0`. | `autoScrollIfNeeded` on the scrollable ancestor, 50px edge, velocity-gated. | Only registered boxes participate. Unmount does not forget the last box. The fixture does not vary height. |
| TanStack Virtual | No drag library. `getVirtualItemForOffset` binary-searches `start` offsets built from measured sizes or `estimateSize`. ([virtual-core 3.13.6](https://github.com/TanStack/virtual/blob/@tanstack/react-virtual@3.13.6/packages/virtual-core/src/index.ts)) | The virtualizer does not drag. | Not provided. `scrollToIndex` scrolls to an index. | `size` is the estimate until `measureElement`. Later `start`s move when an earlier row is remeasured. |
| dnd-kit virtual story | `arrayMove` by `items.indexOf` of the active id and the over id. The over id is a mounted droppable. | `DragOverlay` portaled to `document.body`. `stickyIndices` keeps the source index mounted. | `autoScroll` defaults to `true`. | Story is fixed `itemSize` 64. The strategy shifts by the active rect's height. |
| Pragmatic drag and drop | `getReorderDestinationIndex` from `startIndex`, `indexOfTarget`, and the closest edge of the target element. | The source element may unmount. Listen on a drop target that stays mounted. | `autoScrollForElements` on a registered scroller. | Not discussed. The edge is of the mounted target element. |
| react-beautiful-dnd + react-window | `reorder(list, source.index, destination.index)`. The row passes its data `index` into `Draggable`. | `renderClone`, because the source can unmount. Fixed `itemSize` 100 in the list story. | Not restated in the virtual-list pattern doc. | The published list is fixed size. The index prop does not depend on `itemSize`. |
| React Aria `Virtualizer` + `ListBox` | `moveBefore` / `moveAfter` on the target key. The layout maps a point with `getDropTargetFromPoint`. | Optional `renderDragPreview`. The docs example of Virtualizer does not show it. | Not described on the Virtualizer page. | `estimatedRowSize` / `estimatedRowHeight` until measured. |

## What fits this extension

The id array (`collectionOrder` / `itemsOrder`) is already the order every library above writes. The list already has a TanStack virtualizer at 3.13.6, and that version already has `getVirtualItemForOffset`. A destination index is that lookup on pointer Y plus the scroll offset, then a before/after choice from the hit item's `start` and `size`, using the same forward-versus-back adjustment `getReorderDestinationIndex` spells out. That adjustment is a few lines on the two indexes. It does not require the hitbox package, dnd-kit, or a second drag framework.

`Reorder.Group` is the wrong engine for this window. The installed 10.16.5 callback contains only measured values, so writing it back drops every id that was not mounted. Current `main` keeps those ids, and the docs still do not mention virtualization. Even on `main`, a swap is an adjacent exchange of registered layout boxes, the dragged node is the row itself, and the only virtual fixture uses fixed heights and in-flow padding spacers. This list positions rows absolutely. Those are different layouts, and the fixture does not show them together.

dnd-kit, Pragmatic drag and drop, and React Aria each show that the dragged row has to survive the source row unmounting: a portal overlay, a clone, or a preview, with hit-testing on rows that are actually mounted. Their examples are also the long way around. They replace the row, the keyboard model, and the drag stack to obtain an index in an id array, which the virtualizer's measurements already provide. None of their official examples is a smaller change than that index update on the list this extension already renders.

The window and the drag stay independent. Virtualize when the row count is above about 30 or the content is taller than the scroll parent, with `overscan` 10. The virtualizer's own default overscan is 1; 10 is within the documented knob. Drag runs only when `canDrag` is true: search empty and sort at the default. A drag does not mount the rows the virtualizer skipped.

Auto-scroll is the scroll parent this list already uses. Motion and Pragmatic both scroll that element when the pointer is in an edge band. As it scrolls, `measureElement` fills in real heights for the newly mounted rows, and the next offset lookup sees those starts. `scrollToIndex` is what brings the moved id back on screen.

Keyboard follows the same array. Arrow keys move the grabbed id by one index in `collectionOrder` or `itemsOrder`. `scrollToIndex` on the new index mounts it, and focus goes to that node. That is the outcome Motion's docs describe for a fully mounted list, done with the virtualizer's scroll-to-index instead of with `Reorder`'s rendered-item filter. Pragmatic's published advice is a menu of move actions rather than arrows; this list already has arrow reorder on the short path, so the virtual path should keep that behavior.

Variable heights are the part the fixed-size stories do not cover. Trust `size` after `measureElement`, and `estimateSize` only past the last measured row. A drop indicator that changes a row's border or padding changes `start` for every later index and moves the hit target under the pointer. An indicator that does not change row size leaves the measurements stable while the pointer is down.
