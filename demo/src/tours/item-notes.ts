import { hold, runTour, typeSlowly } from "../lib/launch";
import {
    chooseSort,
    clearSearch,
    collectionSearch,
    goBack,
    itemSearch,
    openCollection,
    toggleFilters,
} from "../lib/library-actions";
import { SEED_IDS } from "../lib/seed";

/**
 * Paced walk of a normal link row, a note added under it, a sticky, and deep search.
 * Output: `demo/output/{screenshots,video}/item-notes/`
 */
await runTour("item-notes", async ({ page, shot }) => {
    await shot("01-existing-collections", 1200);

    await openCollection(page, SEED_IDS.alphaDocs);
    await page.getByText("Getting Started").waitFor({ state: "visible" });
    await hold(800);
    await shot("02-existing-link-rows", 1400);

    await page.getByText("Getting Started").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Add note" }).click();
    const editor = page.locator(".ProseMirror");
    await editor.waitFor({ state: "visible" });
    await editor.click();
    await typeSlowly(editor, "Read this before the API guide", 40);
    await hold(600);
    await shot("03-note-editor", 1200);
    await page.getByRole("button", { name: "Save" }).click();
    await page.getByText("Read this before the API guide").waitFor({ state: "visible" });
    await hold(800);
    await shot("04-note-under-link", 1400);

    await page.getByText("Item updated").waitFor({ state: "hidden" });
    await page.locator('button[aria-label="New note"]').click();
    const stickyEditor = page.locator(".ProseMirror");
    await stickyEditor.waitFor({ state: "visible" });
    await stickyEditor.click();
    await typeSlowly(stickyEditor, "Section: setup notes", 40);
    await hold(500);
    await page.getByRole("button", { name: "Save" }).click();
    await page.getByText("Section: setup notes").waitFor({ state: "visible" });
    await hold(800);
    await shot("05-sticky-in-list", 1400);

    await typeSlowly(itemSearch(page), "setup notes", 50);
    await hold(700);
    await shot("06-item-search-sticky", 1200);
    await clearSearch(page);
    await hold(400);

    await goBack(page);
    await page.getByText("Alpha Docs").waitFor({ state: "visible" });
    await toggleFilters(page);
    await chooseSort(page, "Title + items");
    await typeSlowly(collectionSearch(page), "API guide", 45);
    await page.getByText("Matched via items").waitFor({ state: "visible" });
    await hold(800);
    await shot("07-deep-search-note", 1400);
});
