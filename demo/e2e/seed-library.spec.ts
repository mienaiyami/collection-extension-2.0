import {
    chooseSort,
    clearSearch,
    collectionRow,
    collectionSearch,
    fillCollectionSearch,
    fillItemSearch,
    goBack,
    openCollection,
    openSettings,
    selectCollection,
    toggleFilters,
    toggleSortDirection,
} from "../src/lib/library-actions";
import { DEEP_SEARCH_TOKEN, SEED_IDS, buildSeedStorage } from "../src/lib/seed";
import { createExtensionTest, expect } from "./fixtures/extension";

const test = createExtensionTest(buildSeedStorage(), "Alpha Docs");

test.describe("demo seed", () => {
    test.describe.configure({ mode: "serial" });

    test("title search hides collections that do not match", async ({ app }) => {
        await fillCollectionSearch(app, "Design");
        await expect(collectionRow(app, SEED_IDS.gammaDesign)).toBeVisible();
        await expect(collectionRow(app, SEED_IDS.alphaDocs)).toHaveCount(0);
        await clearSearch(app);
        await expect(collectionRow(app, SEED_IDS.alphaDocs)).toBeVisible();
    });

    test("sorts by name in both directions, then by item count", async ({ app }) => {
        await toggleFilters(app);
        await chooseSort(app, "Name");
        await expect(app.locator("[data-collection-id]").first()).toHaveAttribute(
            "data-collection-id",
            SEED_IDS.alphaDocs
        );
        await toggleSortDirection(app);
        await expect(app.locator("[data-collection-id]").first()).toHaveAttribute(
            "data-collection-id",
            SEED_IDS.zetaResearch
        );
        await chooseSort(app, "Item count");
        await expect(app.locator("[data-collection-id]").first()).toHaveAttribute(
            "data-collection-id",
            SEED_IDS.bulkLinks
        );
    });

    test("modified and date sorts keep every collection mounted", async ({ app }) => {
        await chooseSort(app, "Modified");
        await expect(app.locator("[data-collection-id]")).toHaveCount(9);
        await chooseSort(app, "Date");
        await expect(app.locator("[data-collection-id]")).toHaveCount(9);
    });

    test("deep search survives opening the match and coming back", async ({ app }) => {
        await chooseSort(app, "Title + items");
        await fillCollectionSearch(app, DEEP_SEARCH_TOKEN);
        await expect(app.getByText("Matched via items")).toBeVisible();
        await expect(collectionRow(app, SEED_IDS.zetaResearch)).toHaveCount(1);
        await openCollection(app, SEED_IDS.zetaResearch);
        await expect(app.getByText("Paper A (newer)")).toBeVisible();
        await goBack(app);
        await expect(collectionSearch(app)).toHaveValue(DEEP_SEARCH_TOKEN);
        await expect(app.getByText("Matched via items")).toBeVisible();
        await clearSearch(app);
        await chooseSort(app, "Default");
        await expect(collectionRow(app, SEED_IDS.alphaDocs)).toBeVisible();
    });

    test("multi-select shows the count, extends with shift, and select-all reaches the overflow menu", async ({
        app,
    }) => {
        await selectCollection(app, SEED_IDS.alphaDocs);
        await selectCollection(app, SEED_IDS.betaTools);
        await expect(app.getByText("2 selected")).toBeVisible();
        await selectCollection(app, SEED_IDS.gammaDesign, ["Shift"]);
        for (const collectionId of [
            SEED_IDS.alphaDocs,
            SEED_IDS.betaTools,
            SEED_IDS.zetaResearch,
            SEED_IDS.deltaNews,
            SEED_IDS.gammaDesign,
        ]) {
            await expect(collectionRow(app, collectionId)).toHaveClass(/ring-2/);
        }
        await expect(collectionRow(app, SEED_IDS.omegaArchive)).not.toHaveClass(/ring-2/);
        await app.keyboard.press("Control+A");
        await expect(collectionRow(app, SEED_IDS.bulkLinks)).toHaveClass(/ring-2/);
        await app.getByTitle("More actions").click();
        await expect(app.getByRole("menuitem", { name: "Copy Data" })).toBeVisible();
        await app.keyboard.press("Escape");
        await app.keyboard.press("Escape");
        await expect(collectionRow(app, SEED_IDS.alphaDocs)).not.toHaveClass(/ring-2/);
    });

    test("open-many warning can be cancelled", async ({ app }) => {
        await selectCollection(app, SEED_IDS.bulkLinks);
        await app.getByRole("button", { name: "Open" }).click();
        await expect(app.getByText("Open many links?")).toBeVisible();
        await app.getByRole("button", { name: "Cancel" }).click();
        await expect(app.getByText("Open many links?")).toBeHidden();
        await expect(collectionRow(app, SEED_IDS.bulkLinks)).toBeVisible();
        await app.keyboard.press("Escape");
    });

    test("remove-duplicates dialog can be cancelled before any link is deleted", async ({
        app,
    }) => {
        await selectCollection(app, SEED_IDS.zetaResearch);
        await app.getByTitle("More actions").click();
        await app.getByRole("menuitem", { name: "Remove duplicates" }).click();
        await expect(app.getByText("Remove duplicates?")).toBeVisible();
        await app.getByRole("button", { name: "Keep most recent" }).click();
        await expect(app.getByText("Confirm remove duplicates")).toBeVisible();
        await app.getByRole("button", { name: "Cancel" }).click();
        await app.keyboard.press("Escape");
        await openCollection(app, SEED_IDS.zetaResearch);
        await expect(app.getByText("Paper A (older)")).toBeVisible();
        await expect(app.getByText("Paper A (newer)")).toBeVisible();
        await goBack(app);
    });

    test("item name sort and item search", async ({ app }) => {
        await openCollection(app, SEED_IDS.zetaResearch);
        await toggleFilters(app);
        await chooseSort(app, "Name");
        await expect(app.locator("[data-url-id]").first()).toContainText("Citation List");
        await fillItemSearch(app, "Paper");
        await expect(app.getByText("Paper A (newer)")).toBeVisible();
        await expect(app.getByText("Methodology Draft")).toHaveCount(0);
        await clearSearch(app);
        await expect(app.getByText("Methodology Draft")).toBeVisible();
    });

    test("edit dialog cancel leaves the link title unchanged", async ({ app }) => {
        await app.locator("[data-url-id]").filter({ hasText: "Methodology Draft" }).click({
            button: "right",
        });
        await app.getByRole("menuitem", { name: "Edit link" }).click();
        await expect(app.getByRole("heading", { name: "Edit" })).toBeVisible();
        await app.locator("#edit-item-title").fill("Methodology Draft (edited)");
        app.once("dialog", (dialog) => dialog.accept());
        await app.getByRole("button", { name: "Cancel" }).click();
        await expect(app.getByRole("heading", { name: "Edit" })).toBeHidden();
        await expect(app.getByText("Methodology Draft", { exact: true })).toBeVisible();
        await expect(app.getByText("Methodology Draft (edited)")).toHaveCount(0);
        // item menu stays open under the dialog and keeps the page from taking clicks
        await app.keyboard.press("Escape");
        await expect.poll(() => app.evaluate(() => document.body.style.pointerEvents)).toBe("");
        await goBack(app);
    });

    test("settings switches language and toggles auto-remove duplicates", async ({ app }) => {
        await openSettings(app);
        await app.getByRole("button", { name: "English" }).click();
        await app.getByText("Français").click();
        await expect(app.getByText("Langue")).toBeVisible();
        await app.getByRole("button", { name: "Français" }).click();
        await app.getByRole("menuitem").filter({ hasText: "English" }).click();
        await expect(app.getByText("Language")).toBeVisible();
        await app.getByText("Auto-remove older duplicate URLs").scrollIntoViewIfNeeded();
        await app.locator("#auto-remove-dups").click();
        await expect(app.locator("#auto-remove-dups")).toBeChecked();
    });
});
