import { describe, expect, it } from "vitest";
import { moveItem, reorderDestinationIndex } from "./reorder-index";

describe("reorderDestinationIndex", () => {
    it("places a downward drag after the hit row on the far half", () => {
        expect(reorderDestinationIndex(0, 2, 250, 200, 80)).toBe(2);
    });

    it("places a downward drag before the hit row on the near half", () => {
        expect(reorderDestinationIndex(0, 2, 210, 200, 80)).toBe(1);
    });

    it("places an upward drag before the hit row on the near half", () => {
        expect(reorderDestinationIndex(3, 1, 110, 100, 80)).toBe(1);
    });

    it("places an upward drag after the hit row on the far half", () => {
        expect(reorderDestinationIndex(3, 1, 170, 100, 80)).toBe(2);
    });

    it("keeps the start index when the pointer is still on that row", () => {
        expect(reorderDestinationIndex(1, 1, 150, 100, 80)).toBe(1);
    });

    it("keeps the start index when the hit is unusable", () => {
        expect(reorderDestinationIndex(1, -1, 0, 0, 80)).toBe(1);
        expect(reorderDestinationIndex(1, 0, 0, 0, 0)).toBe(1);
    });
});

describe("moveItem", () => {
    const rows = ["a", "b", "c", "d"];

    it("moves an entry to a later index after the removal shift", () => {
        expect(moveItem(rows, 0, 2)).toEqual(["b", "c", "a", "d"]);
        expect(rows).toEqual(["a", "b", "c", "d"]);
    });

    it("moves an entry to an earlier index", () => {
        expect(moveItem(rows, 3, 1)).toEqual(["a", "d", "b", "c"]);
    });

    it("returns the same array when nothing moves", () => {
        expect(moveItem(rows, 1, 1)).toBe(rows);
        expect(moveItem(rows, -1, 1)).toBe(rows);
    });
});
