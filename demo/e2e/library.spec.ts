import type { Page } from "@playwright/test";
import {
    chooseSort,
    clearSearch,
    collectionRow,
    fillCollectionSearch,
    fillItemSearch,
    selectCollection,
    toggleFilters,
    toggleSortDirection,
} from "../src/lib/library-actions";
import { expect, test } from "./fixtures/extension";
import { LARGE_LIBRARY } from "./fixtures/large-library";

const mountedIds = (page: Page) =>
    page
        .locator("[data-collection-id]")
        .evaluateAll((elements) =>
            elements.map((element) => element.getAttribute("data-collection-id") ?? "")
        );

const scroller = (page: Page) =>
    page
        .locator("div.overflow-y-auto")
        .filter({ has: page.locator("[data-collection-id]") })
        .first();

test.describe("large library", () => {
    test.describe.configure({ mode: "serial" });

    test("mounts a window instead of every collection", async ({ app }) => {
        const count = await app.locator("[data-collection-id]").count();
        const total = LARGE_LIBRARY.fillerCount + 5;
        expect(count).toBeLessThan(total);
        expect(count).toBeGreaterThan(12);
        await expect(collectionRow(app, LARGE_LIBRARY.tailId)).toHaveCount(0);
        await expect(collectionRow(app, LARGE_LIBRARY.bulkId)).toHaveCount(1);
    });

    test("recycles rows when the list scrolls to the tail", async ({ app }) => {
        const before = await mountedIds(app);
        await scroller(app).evaluate((element) => {
            element.scrollTop = element.scrollHeight;
        });
        await expect(collectionRow(app, LARGE_LIBRARY.tailId)).toBeVisible();
        expect(await app.locator("[data-collection-id]").count()).toBeLessThan(
            LARGE_LIBRARY.fillerCount
        );
        await expect(collectionRow(app, before[0] ?? "")).toHaveCount(0);
        await scroller(app).evaluate((element) => {
            element.scrollTop = 0;
        });
        await expect(collectionRow(app, LARGE_LIBRARY.bulkId)).toBeVisible();
    });

    test("keeps a selection on rows that were off screen", async ({ app }) => {
        await app.keyboard.press("Control+A");
        await scroller(app).evaluate((element) => {
            element.scrollTop = element.scrollHeight;
        });
        await expect(collectionRow(app, LARGE_LIBRARY.tailId)).toBeVisible();
        await expect(collectionRow(app, LARGE_LIBRARY.tailId)).toHaveClass(/ring-2/);
        await app.keyboard.press("Escape");
        await expect(collectionRow(app, LARGE_LIBRARY.tailId)).not.toHaveClass(/ring-2/);
        await scroller(app).evaluate((element) => {
            element.scrollTop = 0;
        });
        await expect(collectionRow(app, LARGE_LIBRARY.bulkId)).toBeVisible();
    });

    test("shift-click selects only the visible range", async ({ app }) => {
        const ids = await mountedIds(app);
        expect(ids.length).toBeGreaterThanOrEqual(5);
        const anchor = ids[0] as string;
        const end = ids[3] as string;
        const outside = ids[4] as string;
        await selectCollection(app, anchor);
        await selectCollection(app, end, ["Shift"]);
        for (const id of [anchor, ids[1], ids[2], end]) {
            await expect(collectionRow(app, id as string)).toHaveClass(/ring-2/);
        }
        await expect(collectionRow(app, outside)).not.toHaveClass(/ring-2/);
        await app.keyboard.press("Escape");
    });

    test("title search returns both collections that share a title", async ({ app }) => {
        await fillCollectionSearch(app, LARGE_LIBRARY.twinTitle);
        await expect(collectionRow(app, LARGE_LIBRARY.twinAId)).toBeVisible();
        await expect(collectionRow(app, LARGE_LIBRARY.twinBId)).toBeVisible();
        await expect(collectionRow(app, LARGE_LIBRARY.bulkId)).toHaveCount(0);
        await clearSearch(app);
        await expect(collectionRow(app, LARGE_LIBRARY.bulkId)).toBeVisible();
    });

    test("item-count sort descending puts the large collection first", async ({ app }) => {
        await toggleFilters(app);
        await chooseSort(app, "Item count");
        await toggleSortDirection(app);
        await expect(collectionRow(app, LARGE_LIBRARY.bulkId)).toBeVisible();
        const first = (await mountedIds(app))[0];
        expect(first).toBe(LARGE_LIBRARY.bulkId);
    });

    test("name sort puts Bulk Dupes at the head when ascending", async ({ app }) => {
        await toggleSortDirection(app);
        await chooseSort(app, "Name");
        await expect(collectionRow(app, LARGE_LIBRARY.bulkId)).toBeVisible();
        const firstId = (await mountedIds(app))[0] ?? "";
        await expect(collectionRow(app, firstId).locator("span").first()).toHaveText(
            LARGE_LIBRARY.bulkTitle
        );
    });

    test("deep search matches a token that exists only in a link URL", async ({ app }) => {
        await chooseSort(app, "Title + items");
        await fillCollectionSearch(app, LARGE_LIBRARY.deepToken);
        await expect(app.getByText("Matched via items")).toBeVisible();
        await expect(collectionRow(app, LARGE_LIBRARY.quietId)).toHaveCount(1);
        await expect(collectionRow(app, LARGE_LIBRARY.bulkId)).toHaveCount(0);
        await clearSearch(app);
        await chooseSort(app, "Default");
        await expect(collectionRow(app, LARGE_LIBRARY.bulkId)).toBeVisible();
    });

    test("virtualizes links inside the bulk collection", async ({ app }) => {
        await collectionRow(app, LARGE_LIBRARY.bulkId).locator("span").first().click();
        await expect(app.getByText(LARGE_LIBRARY.sharedOldTitle)).toBeVisible();
        const itemCount = await app.locator("[data-url-id]").count();
        expect(itemCount).toBeLessThan(240);
        expect(itemCount).toBeGreaterThan(12);
        await expect(app.getByText("Bulk link 200")).toHaveCount(0);
    });

    test("item search hides links that do not match", async ({ app }) => {
        await fillItemSearch(app, "Shared");
        await expect(app.getByText(LARGE_LIBRARY.sharedNewTitle)).toBeVisible();
        await expect(app.getByText("Bulk link 0", { exact: true })).toHaveCount(0);
        await clearSearch(app);
        await expect(app.getByText("Bulk link 0", { exact: true })).toBeVisible();
    });

    test("removes duplicate links and keeps the newest", async ({ app }) => {
        await app.locator("[data-url-id] label").first().click();
        await app.getByTitle("More actions").click();
        await app.getByRole("menuitem", { name: "Remove duplicates" }).click();
        await app.getByRole("button", { name: "Keep most recent" }).click();
        await app.getByRole("button", { name: "Remove duplicates" }).click();
        await expect(app.getByText(LARGE_LIBRARY.sharedOldTitle)).toBeHidden();
        await expect(app.getByText(LARGE_LIBRARY.sharedMidTitle)).toBeHidden();
        await expect(app.getByText(LARGE_LIBRARY.sharedNewTitle)).toBeVisible();
    });
});
