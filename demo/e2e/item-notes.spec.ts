import {
    chooseSort,
    clearSearch,
    fillCollectionSearch,
    fillItemSearch,
    goBack,
    itemRow,
    openCollection,
    toggleFilters,
} from "../src/lib/library-actions";
import { createExtensionTest, expect } from "./fixtures/extension";
import { NOTES_LIBRARY, buildNotesLibrary } from "./fixtures/notes-library";

const test = createExtensionTest(buildNotesLibrary(), NOTES_LIBRARY.title);

test.describe("item notes", () => {
    test.describe.configure({ mode: "serial" });

    test("existing links still render as fixed rows and still filter by title", async ({ app }) => {
        await app.setViewportSize({ width: 576, height: 900 });
        await openCollection(app, NOTES_LIBRARY.collectionId);
        const docs = itemRow(app, NOTES_LIBRARY.docsId);
        const internal = itemRow(app, NOTES_LIBRARY.internalId);
        await expect(docs).toBeVisible();
        await expect(internal).toBeVisible();
        await expect(docs).toHaveClass(/h-24/);
        await expect(docs).toHaveClass(/grid/);
        await expect(docs.locator("[data-item-note]")).toHaveCount(0);
        await expect(internal).toHaveClass(/h-24/);

        await docs.click({ button: "right" });
        await expect(app.getByRole("menuitem", { name: "Open in new tab" })).toBeVisible();
        await app.keyboard.press("Escape");

        await fillItemSearch(app, NOTES_LIBRARY.docsTitle);
        await expect(docs).toBeVisible();
        await expect(internal).toHaveCount(0);
        await clearSearch(app);
        await expect(internal).toBeVisible();
        await expect(docs).toHaveClass(/grid/);
    });

    test("adds a note under a non-http link without changing its URL", async ({ app }) => {
        const internal = itemRow(app, NOTES_LIBRARY.internalId);
        await internal.click({ button: "right" });
        await app.getByRole("menuitem", { name: "Add note" }).click();
        const editor = app.locator(".ProseMirror");
        await editor.waitFor({ state: "visible" });
        await editor.click();
        await editor.pressSequentially("Why this internal page");
        await app.getByRole("button", { name: "Save" }).click();
        await expect(app.getByText("Item updated")).toBeVisible();

        await expect(internal.getByText(NOTES_LIBRARY.internalUrl)).toBeVisible();
        await expect(internal.locator("[data-item-note]")).toContainText("Why this internal page");
        await internal.locator("[data-item-note]").click();
        await expect(app.getByRole("tab", { name: "Note" })).toHaveAttribute(
            "data-state",
            "active"
        );
        await app.keyboard.press("Escape");
        await expect(internal).not.toHaveClass(/h-24/);
        await expect(itemRow(app, NOTES_LIBRARY.docsId)).toHaveClass(/h-24/);
        await expect(itemRow(app, NOTES_LIBRARY.docsId).locator("[data-item-note]")).toHaveCount(0);
    });

    test("creates a sticky, expands it, and finds it from item search and deep search", async ({
        app,
    }) => {
        await expect(app.getByText("Item updated")).toBeHidden();
        await app.locator('button[aria-label="New note"]').click();
        const editor = app.locator(".ProseMirror");
        await editor.waitFor({ state: "visible" });
        await editor.click();
        await editor.pressSequentially("Amber header for the shelf");
        await app.getByRole("button", { name: "Save" }).click();
        await expect(app.getByText("Added to collection")).toBeVisible();

        const sticky = app.locator("[data-sticky]");
        await expect(sticky).toBeVisible();
        await expect(sticky).toContainText("Amber header for the shelf");
        await sticky.click({ button: "right" });
        await expect(app.getByRole("menuitem", { name: "Open in new tab" })).toHaveCount(0);
        await app.keyboard.press("Escape");

        await fillItemSearch(app, "Amber header");
        await expect(sticky).toBeVisible();
        await expect(itemRow(app, NOTES_LIBRARY.docsId)).toHaveCount(0);
        await clearSearch(app);

        await goBack(app);
        await toggleFilters(app);
        await chooseSort(app, "Title + items");
        await fillCollectionSearch(app, "internal page");
        await expect(app.getByText("Matched via items")).toBeVisible();
        await expect(app.getByText(NOTES_LIBRARY.title)).toBeVisible();
    });
});
