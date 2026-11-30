import { hold, runTour, typeSlowly } from "../lib/launch";
/**
 * Short paced highlight reel (search / sort / deep match / items / settings).
 * Output: `demo/output/{screenshots,video}/basic/`
 */
import {
    chooseSort,
    clearSearch,
    collectionSearch,
    goBack,
    itemSearch,
    openCollection,
    openSettings,
    toggleFilters,
} from "../lib/library-actions";
import { DEEP_SEARCH_TOKEN, SEED_IDS } from "../lib/seed";

await runTour("basic", async ({ page, shot }) => {
    await shot("01-collection-list", 1400);

    await typeSlowly(collectionSearch(page), "Zeta", 90);
    await page.getByText("Zeta Research").waitFor({ state: "visible" });
    await hold(900);
    await shot("02-search-title", 1300);

    await clearSearch(page);
    await page.getByText("Alpha Docs").waitFor({ state: "visible" });
    await hold(700);

    await toggleFilters(page);
    await hold(800);
    await chooseSort(page, "Name");
    await hold(1000);
    await shot("03-sort-by-name", 1400);

    await chooseSort(page, "Item count");
    await hold(1100);
    await shot("04-sort-by-item-count", 1300);

    await chooseSort(page, "Title + items");
    await hold(600);
    await typeSlowly(collectionSearch(page), DEEP_SEARCH_TOKEN, 75);
    await page.getByText("Matched via items").waitFor({ state: "visible" });
    await hold(1000);
    await shot("05-deep-search-match", 1500);

    await clearSearch(page);
    await chooseSort(page, "Default");
    await hold(700);

    await openCollection(page, SEED_IDS.zetaResearch);
    await page.getByText("Paper A (newer)").waitFor({ state: "visible" });
    await hold(1000);
    await shot("06-collection-items", 1500);

    await typeSlowly(itemSearch(page), "Paper A", 80);
    await hold(900);
    await shot("07-item-search", 1300);

    await clearSearch(page);
    await hold(500);

    await goBack(page);
    await page.getByText("Shopping List").waitFor({ state: "visible" });
    await hold(800);

    await openSettings(page);
    await page.getByText("Language").waitFor({ state: "visible" });
    await hold(900);
    await shot("08-settings", 1500);

    await hold(600);
});
