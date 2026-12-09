/**
 * Moves one entry from `fromIndex` to `toIndex` in the current array.
 * Returns the same array when the indexes do not describe a move.
 */
export const moveItem = <T>(items: T[], fromIndex: number, toIndex: number): T[] => {
    if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= items.length ||
        toIndex >= items.length
    ) {
        return items;
    }
    const next = items.slice();
    const [moved] = next.splice(fromIndex, 1);
    if (moved === undefined) return items;
    next.splice(toIndex, 0, moved);
    return next;
};

/**
 * Drop index for a pointer over one virtual row, in the same index space as {@link moveItem}.
 * The near half of the hit row inserts before it. The far half inserts after it.
 * A missing hit returns `startIndex` so the list stays put.
 *
 * The destination is a slot in the array before the dragged entry is removed.
 * Moving toward the end already slides the hit toward the start, so that direction
 * uses the hit index on the far half and the index before it on the near half.
 */
export const reorderDestinationIndex = (
    startIndex: number,
    hitIndex: number,
    pointerOffset: number,
    hitStart: number,
    hitSize: number
): number => {
    if (startIndex < 0 || hitIndex < 0 || hitSize <= 0) return startIndex;
    if (startIndex === hitIndex) return startIndex;
    const onFarHalf = pointerOffset >= hitStart + hitSize / 2;
    if (startIndex < hitIndex) return onFarHalf ? hitIndex : hitIndex - 1;
    return onFarHalf ? hitIndex + 1 : hitIndex;
};
