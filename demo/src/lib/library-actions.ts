/**
 * Clicks and locators shared by the demo tours and the end-to-end specs.
 * Tours add their own pacing and screenshots. Specs add assertions.
 * Each helper returns the caller's own locator type.
 */

type Clickable = {
    click: (options?: {
        modifiers?: Array<"Alt" | "Control" | "Meta" | "Shift">;
    }) => Promise<unknown>;
};

type RowTarget<Row> = {
    locator: (selector: string) => Row;
};

/** Collection row keyed by its storage id. */
export const collectionRow = <Row extends Clickable>(
    page: RowTarget<Row>,
    collectionId: string
): Row => page.locator(`[data-collection-id="${collectionId}"]`);

/** Link row keyed by its storage id. */
export const itemRow = <Row extends Clickable>(page: RowTarget<Row>, itemId: string): Row =>
    page.locator(`[data-url-id="${itemId}"]`);

type PlaceholderPage<Field> = {
    getByPlaceholder: (text: string) => Field;
};

/** Collection-list search field. */
export const collectionSearch = <Field>(page: PlaceholderPage<Field>): Field =>
    page.getByPlaceholder("Search collections…");

/** Open-collection search field. */
export const itemSearch = <Field>(page: PlaceholderPage<Field>): Field =>
    page.getByPlaceholder("Search items…");

/** Replaces the collection-list query in one step. Tours type into {@link collectionSearch} instead. */
export const fillCollectionSearch = (
    page: PlaceholderPage<{ fill: (value: string) => Promise<unknown> }>,
    query: string
) => collectionSearch(page).fill(query);

/** Replaces the open-collection query in one step. */
export const fillItemSearch = (
    page: PlaceholderPage<{ fill: (value: string) => Promise<unknown> }>,
    query: string
) => itemSearch(page).fill(query);

type LabelPage = {
    getByLabel: (text: string) => { click: () => Promise<unknown> };
};

/** Clears whichever search field is on screen. */
export const clearSearch = (page: LabelPage) => page.getByLabel("Clear search").click();

/** Opens or closes the sort and search-mode panel. */
export const toggleFilters = (page: LabelPage) => page.getByLabel("Toggle filters").click();

type RadioPage = {
    getByRole: (role: "radio", options: { name: string }) => { click: () => Promise<unknown> };
};

/**
 * Picks a sort or search-mode radio by its visible name.
 * The filter panel has to be open.
 */
export const chooseSort = (page: RadioPage, name: string) =>
    page.getByRole("radio", { name }).click();

/** Flips the current sort between ascending and descending. */
export const toggleSortDirection = (page: LabelPage) =>
    page.getByLabel("Toggle sort direction").click();

/** Opens a collection from the list. */
export const openCollection = <Row extends Clickable>(page: RowTarget<Row>, collectionId: string) =>
    collectionRow(page, collectionId).click();

type ButtonPage = {
    locator: (selector: string) => { click: () => Promise<unknown> };
};

/** Returns from the open collection to the list. */
export const goBack = (page: ButtonPage) =>
    page.locator("button:has(svg.lucide-chevron-left)").click();

/** Opens the settings screen from the collection list. */
export const openSettings = (page: ButtonPage) =>
    page.locator("button:has(svg.lucide-settings)").click();

type SelectableRow = Clickable & {
    locator: (selector: string) => Clickable;
};

/** Toggles a collection checkbox. Pass `Shift` to extend a range from the current anchor. */
export const selectCollection = <Row extends SelectableRow>(
    page: RowTarget<Row>,
    collectionId: string,
    modifiers?: Array<"Alt" | "Control" | "Meta" | "Shift">
) =>
    collectionRow(page, collectionId)
        .locator("label")
        .click(modifiers ? { modifiers } : undefined);
