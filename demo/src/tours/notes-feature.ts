/**
 * Full notes walk: editor, fill, images, preview, sticky, and search.
 * Output: `demo/output/{screenshots,video}/notes-feature/`
 * Promote with the ffmpeg steps in `demo/README.md` to `github/notes-feature.gif`.
 */
import type { Page } from "playwright";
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

const editorOf = (page: Page) => page.locator(".ProseMirror");

/** A small PNG so the upload path is a real file, not a pasted URL. */
const makePng = async (page: Page): Promise<Buffer> => {
    const base64 = await page.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.width = 320;
        canvas.height = 160;
        const context = canvas.getContext("2d");
        if (!context) return "";
        const gradient = context.createLinearGradient(0, 0, 320, 160);
        gradient.addColorStop(0, "#38bdf8");
        gradient.addColorStop(1, "#a78bfa");
        context.fillStyle = gradient;
        context.fillRect(0, 0, 320, 160);
        context.fillStyle = "#ffffff";
        context.font = "bold 28px sans-serif";
        context.fillText("Uploaded", 90, 92);
        return canvas.toDataURL("image/png").split(",")[1] ?? "";
    });
    return Buffer.from(base64, "base64");
};

await runTour("notes-feature", async ({ page, shot }) => {
    await shot("01-collections", 1400);

    await openCollection(page, SEED_IDS.alphaDocs);
    await page.getByText("Getting Started").waitFor({ state: "visible" });
    await hold(800);
    await shot("02-plain-links", 1400);

    await page.getByText("Getting Started").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Add note" }).waitFor({ state: "visible" });
    await hold(700);
    await shot("03-add-note-menu", 1200);
    await page.getByRole("menuitem", { name: "Add note" }).click();

    const editor = editorOf(page);
    await editor.waitFor({ state: "visible" });
    await hold(700);
    await shot("04-editor-plain", 1400);

    await page.getByRole("tab", { name: "Link" }).click();
    await page.getByLabel("Title").waitFor({ state: "visible" });
    await hold(600);
    await shot("05-link-tab", 1100);
    await page.getByRole("tab", { name: "Note" }).click();
    await editor.waitFor({ state: "visible" });
    await hold(400);

    await page.getByRole("button", { name: "Bold" }).hover();
    await page.getByRole("tooltip").waitFor({ state: "visible" });
    await hold(500);
    await shot("06-toolbar-tooltip", 1000);
    await page.mouse.move(8, 8);
    await hold(300);

    await editor.click();
    await typeSlowly(editor, "Reading plan", 45);
    await page.getByRole("button", { name: "Text style" }).click();
    await page.getByRole("menuitem", { name: /Heading 1/ }).waitFor({ state: "visible" });
    await hold(500);
    await shot("07-text-style-menu", 1100);
    await page.getByRole("menuitem", { name: /Heading 1/ }).click();
    await hold(500);

    await editor.press("End");
    await editor.press("Enter");
    await editor.pressSequentially("Start with the migration guide", { delay: 28 });
    await editor.press("Shift+Home");
    await page.getByRole("button", { name: "Bold" }).click();
    await hold(250);
    await page.getByRole("button", { name: "Italic" }).click();
    await hold(250);
    await page.getByRole("button", { name: "Underline" }).click();
    await hold(400);
    await shot("08-inline-marks", 1100);

    await editor.press("End");
    await editor.press("Enter");
    await page.getByRole("button", { name: "List" }).click();
    await page.getByRole("menuitem", { name: /Task list/ }).waitFor({ state: "visible" });
    await hold(450);
    await shot("09-list-menu", 1000);
    await page.getByRole("menuitem", { name: /Task list/ }).click();
    await editor.pressSequentially("Skim the changelog", { delay: 28 });
    await editor.press("Enter");
    await editor.pressSequentially("Try the editor", { delay: 28 });
    await hold(500);
    await shot("10-task-list", 1100);

    await editor.press("Enter");
    await editor.press("Enter");
    await editor.pressSequentially("Read the docs", { delay: 28 });
    await editor.press("Shift+Home");
    await page.getByRole("button", { name: "Link", exact: true }).click();
    const linkInput = page.getByLabel("Link URL");
    await linkInput.waitFor({ state: "visible" });
    await linkInput.fill("https://example.com/docs");
    await hold(500);
    await shot("11-link-popover", 1100);
    await linkInput.press("Enter");
    await editor.locator('a[href="https://example.com/docs"]').waitFor({ state: "visible" });
    await hold(700);
    await shot("12-link-in-note", 1100);

    await editor.press("End");
    await editor.press("Shift+Home");
    await page.getByRole("button", { name: "Text color and highlight" }).click();
    await page.getByText("Highlight", { exact: true }).waitFor({ state: "visible" });
    await hold(500);
    await shot("13-text-color", 1100);
    await page.getByRole("button", { name: "#dc2626" }).click();
    await page.keyboard.press("Escape");
    await hold(400);

    await page.getByRole("button", { name: "#d5e6f5" }).click();
    await hold(500);
    await shot("14-note-fill", 1100);
    await page.getByRole("button", { name: "No color" }).click();
    await hold(500);
    await shot("15-no-fill", 1000);
    await page.getByRole("button", { name: "#f4e4c1" }).click();
    await hold(400);

    await editor.press("Control+End");
    await editor.press("Enter");
    await page.getByRole("button", { name: "Horizontal line" }).click();
    await hold(400);
    await page.getByRole("button", { name: "Insert image" }).click();
    const placeholder = page.locator("[data-image-placeholder]");
    await placeholder.waitFor({ state: "visible" });
    await hold(500);
    await shot("16-image-upload", 1100);
    await placeholder.getByRole("tab", { name: "Embed link" }).click();
    await hold(500);
    await shot("17-image-embed", 1000);
    await placeholder.getByRole("tab", { name: "Upload" }).click();
    await placeholder.locator("[data-image-upload]").setInputFiles({
        name: "upload.png",
        mimeType: "image/png",
        buffer: await makePng(page),
    });
    const image = page.locator("[data-note-image]").first();
    await image.locator("img").waitFor({ state: "visible" });
    await image.locator("img").click();
    await page.getByRole("button", { name: "Remove image" }).waitFor({ state: "visible" });
    await hold(400);
    await shot("18-image-selected", 1100);

    const handle = image.locator('[aria-label="Resize image"]').last();
    const handleBox = await handle.boundingBox();
    if (handleBox) {
        await page.mouse.move(
            handleBox.x + handleBox.width / 2,
            handleBox.y + handleBox.height / 2
        );
        await page.mouse.down();
        await page.mouse.move(handleBox.x - 50, handleBox.y + handleBox.height / 2, { steps: 8 });
        await page.mouse.up();
    }
    await page.getByRole("button", { name: "Align left" }).last().click();
    await hold(500);
    await shot("19-image-resized", 1200);

    await page.keyboard.press("Escape");
    await page.getByRole("alertdialog").waitFor({ state: "visible" });
    await hold(600);
    await shot("20-discard-confirm", 1200);
    await page.getByRole("button", { name: "Keep editing" }).click();
    await hold(400);
    await page.getByRole("button", { name: "Save" }).click();
    await page.locator("[data-item-note]").getByText("Reading plan").waitFor({ state: "visible" });
    await hold(800);
    await shot("21-note-under-link", 1500);

    await page.locator("[data-item-note]").first().click({ button: "right" });
    await page.getByRole("menuitem", { name: "Open note" }).waitFor({ state: "visible" });
    await page.getByRole("menuitem", { name: "Copy", exact: true }).waitFor({ state: "visible" });
    await hold(600);
    await shot("22-preview-menu-only", 1200);
    await page.keyboard.press("Escape");
    await hold(400);

    await page.locator('button[aria-label="New note"]').click();
    const stickyEditor = editorOf(page);
    await stickyEditor.waitFor({ state: "visible" });
    await page.getByRole("button", { name: "#d7ead8" }).click();
    await stickyEditor.click();
    await stickyEditor.pressSequentially("Section: setup notes", { delay: 32 });
    await hold(500);
    await shot("23-sticky-editor", 1200);
    await page.getByRole("button", { name: "Save" }).click();
    await page.getByText("Section: setup notes").waitFor({ state: "visible" });
    await hold(800);
    await shot("24-sticky-row", 1400);

    await typeSlowly(itemSearch(page), "setup notes", 45);
    await page.getByText("Section: setup notes").waitFor({ state: "visible" });
    await hold(700);
    await shot("25-search-note", 1200);
    await clearSearch(page);
    await hold(400);

    await goBack(page);
    await page.getByText("Alpha Docs").waitFor({ state: "visible" });
    await toggleFilters(page);
    await chooseSort(page, "Title + items");
    await typeSlowly(collectionSearch(page), "migration guide", 40);
    await page.getByText("Matched via items").waitFor({ state: "visible" });
    await hold(800);
    await shot("26-deep-search", 1500);
});
