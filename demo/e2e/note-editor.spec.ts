import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { goBack, itemRow, openCollection } from "../src/lib/library-actions";
import { createExtensionTest, expect } from "./fixtures/extension";
import { RICH_NOTES, buildRichNotesLibrary } from "./fixtures/rich-notes-library";

const test = createExtensionTest(buildRichNotesLibrary(), RICH_NOTES.richShelfTitle);

const SHOTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../output/note-editor");

const shot = (app: Page, name: string) =>
    app.screenshot({ path: path.join(SHOTS, `${name}.png`), type: "png" });

/** A real PNG drawn in the page, so upload goes through FileReader like a user file. */
const makePng = async (app: Page): Promise<Buffer> => {
    const base64 = await app.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.width = 320;
        canvas.height = 180;
        const context = canvas.getContext("2d");
        if (!context) return "";
        const gradient = context.createLinearGradient(0, 0, 320, 180);
        gradient.addColorStop(0, "#38bdf8");
        gradient.addColorStop(1, "#a78bfa");
        context.fillStyle = gradient;
        context.fillRect(0, 0, 320, 180);
        context.fillStyle = "#ffffff";
        context.font = "bold 28px sans-serif";
        context.fillText("Uploaded", 90, 100);
        return canvas.toDataURL("image/png").split(",")[1] ?? "";
    });
    return Buffer.from(base64, "base64");
};

const rgb = (hex: string) => {
    const value = hex.replace("#", "");
    const [red, green, blue] = [0, 2, 4].map((at) => Number.parseInt(value.slice(at, at + 2), 16));
    return `rgb(${red}, ${green}, ${blue})`;
};

test.describe("note editor", () => {
    test.describe.configure({ mode: "serial" });

    test("note rows show a five-line preview and right click only opens the menu", async ({
        app,
    }) => {
        await app.setViewportSize({ width: 576, height: 900 });
        await openCollection(app, RICH_NOTES.richShelfId);
        const linkNote = itemRow(app, RICH_NOTES.linkNoteId);
        const sticky = itemRow(app, RICH_NOTES.stickyId);
        await expect(linkNote).toBeVisible();

        const preview = linkNote.locator("[data-item-note]");
        await expect(preview).toContainText("Reading plan");
        await expect(preview).toContainText("migration guide");
        await expect(preview.locator("h2")).toHaveCount(1);
        await expect(
            preview.locator('ul[data-type="taskList"] input[type="checkbox"]')
        ).toHaveCount(2);
        const previewBox = await preview.boundingBox();
        expect(previewBox?.height).toBeGreaterThan(96);
        expect(previewBox?.height).toBeLessThanOrEqual(240);
        const stickyBox = await sticky.locator("[data-item-note]").boundingBox();
        expect(stickyBox?.height).toBeGreaterThanOrEqual(96);
        expect(stickyBox?.height).toBeLessThanOrEqual(240);
        await expect(itemRow(app, RICH_NOTES.plainId)).toHaveClass(/h-24/);
        await shot(app, "01-list-previews");

        await preview.click({ button: "right" });
        await sticky.locator("[data-item-note]").click({ button: "right" });
        await expect(app.getByRole("menu")).toHaveCount(1);
        await expect(app.getByRole("menuitem", { name: "Open note" })).toBeVisible();
        await expect(app.getByRole("dialog")).toHaveCount(0);
        await shot(app, "02-right-click-menu-only");
        await app.keyboard.press("Escape");

        await preview.click();
        await expect(app.getByRole("tab", { name: "Note" })).toHaveAttribute(
            "data-state",
            "active"
        );
        const surface = app.locator("[data-note-surface]");
        await expect(surface).toHaveCSS("background-color", rgb("#d5e6f5"));
        await expect(surface.locator("h2")).toHaveText("Reading plan");
        await expect(surface.locator("[data-note-image] img")).toHaveCount(1);
        await shot(app, "03-open-existing-note");
        await app.keyboard.press("Escape");
        await expect(app.getByRole("alertdialog")).toHaveCount(0);
        await expect(app.getByRole("dialog")).toHaveCount(0);
    });

    test("toolbar follows the Simple Editor groups, with tooltips and menus", async ({ app }) => {
        await app.locator('button[aria-label="New note"]').click();
        const dialog = app.getByRole("dialog");
        const surface = app.locator("[data-note-surface]");
        const editor = app.locator(".ProseMirror");
        await editor.waitFor({ state: "visible" });

        await expect(surface).toHaveCSS("background-color", rgb("#0a0a0a"));
        await expect(dialog).toHaveCSS("background-color", rgb("#0a0a0a"));

        const labels = await app
            .getByRole("toolbar", { name: "Note formatting" })
            .locator("button")
            .evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")));
        expect(labels).toEqual([
            "Undo",
            "Redo",
            "Text style",
            "List",
            "Quote",
            "Code block",
            "Bold",
            "Italic",
            "Strikethrough",
            "Code",
            "Underline",
            "Text color and highlight",
            "Link",
            "Align left",
            "Align center",
            "Align right",
            "Justify",
            "Horizontal line",
            "Insert image",
        ]);

        await app.getByRole("button", { name: "Bold" }).hover();
        await expect(app.getByRole("tooltip")).toContainText("Ctrl+B");
        await shot(app, "04-toolbar-tooltip");

        await editor.click();
        await editor.pressSequentially("Weekly plan");
        await app.getByRole("button", { name: "Text style" }).click();
        await expect(app.getByRole("menuitem", { name: /Heading 1/ })).toBeVisible();
        await shot(app, "05-text-style-menu");
        await app.getByRole("menuitem", { name: /Heading 1/ }).click();
        await expect(editor.locator("h1")).toHaveText("Weekly plan");

        await editor.press("End");
        await editor.press("Enter");
        await app.getByRole("button", { name: "List" }).click();
        await app.getByRole("menuitem", { name: /Task list/ }).click();
        await editor.pressSequentially("Book the venue");
        await expect(editor.locator('ul[data-type="taskList"]')).toHaveCount(1);

        await editor.press("Enter");
        await editor.press("Enter");
        await editor.pressSequentially("Read the docs");
        await editor.press("Shift+Home");
        await app.getByRole("button", { name: "Link" }).click();
        const linkInput = app.getByLabel("Link URL");
        await expect(linkInput).toBeFocused();
        await shot(app, "06-link-popover");
        await linkInput.fill("https://example.com/docs");
        await linkInput.press("Enter");
        const link = editor.locator('a[href="https://example.com/docs"]');
        await expect(link).toHaveText("Read the docs");

        const opened = app.context().waitForEvent("page");
        await link.click();
        const tab = await opened;
        expect(tab.url()).toContain("example.com/docs");
        await tab.close();
        await app.bringToFront();

        await editor.press("End");
        await editor.press("Shift+Home");
        await app.getByRole("button", { name: "Text color and highlight" }).click();
        await expect(app.getByText("Highlight", { exact: true })).toBeVisible();
        await shot(app, "07-color-popover");
        await app.getByRole("button", { name: "#dc2626" }).click();
        await expect(editor.locator('span[style*="color"]')).toHaveCount(1);
        await app.keyboard.press("Escape");
        await expect(app.getByText("Highlight", { exact: true })).toHaveCount(0);

        await app.getByRole("button", { name: "#d5e6f5" }).click();
        await expect(surface).toHaveCSS("background-color", rgb("#d5e6f5"));
    });

    test("image block uploads, embeds, and resizes like editorcn", async ({ app }) => {
        const editor = app.locator(".ProseMirror");
        await editor.press("Control+End");
        await editor.press("Enter");
        await app.getByRole("button", { name: "Insert image" }).click();
        const placeholder = app.locator("[data-image-placeholder]");
        await expect(placeholder).toBeVisible();
        await expect(placeholder.getByRole("tab", { name: "Upload" })).toHaveAttribute(
            "aria-selected",
            "true"
        );
        await shot(app, "08-image-placeholder-upload");

        await placeholder.locator("[data-image-upload]").setInputFiles({
            name: "upload.png",
            mimeType: "image/png",
            buffer: await makePng(app),
        });
        const image = app.locator("[data-note-image]").first();
        await expect(image.locator("img")).toBeVisible();
        await expect(placeholder).toHaveCount(0);

        await image.locator("img").click();
        await expect(app.getByRole("button", { name: "Remove image" })).toBeVisible();
        await shot(app, "09-image-selected");

        const frame = image.locator("div.group\\/image");
        const before = (await frame.boundingBox())?.width ?? 0;
        const handle = image.locator('[aria-label="Resize image"]').last();
        const box = await handle.boundingBox();
        if (!box) throw new Error("resize handle not visible");
        await app.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await app.mouse.down();
        await app.mouse.move(box.x - 60, box.y + box.height / 2, { steps: 6 });
        await app.mouse.up();
        const after = (await frame.boundingBox())?.width ?? 0;
        expect(after).toBeLessThan(before - 60);
        await expect(frame).toHaveAttribute("style", /width: \d+(\.\d+)?%/);
        await app.getByRole("button", { name: "Align left" }).last().click();
        await expect(image).toHaveClass(/justify-start/);
        await shot(app, "10-image-resized-left");

        await editor.press("Control+End");
        await app.getByRole("button", { name: "Insert image" }).click();
        await placeholder.getByRole("tab", { name: "Embed link" }).click();
        const embedInput = placeholder.getByLabel("Embed image link");
        await expect(embedInput).toBeFocused();
        await embedInput.fill("not a url");
        await embedInput.press("Enter");
        await expect(placeholder.getByText("Enter a valid image URL")).toBeVisible();
        await shot(app, "11-image-placeholder-embed");
        await embedInput.fill("https://example.com/missing.png");
        await placeholder.getByRole("button", { name: "Embed image" }).click();
        await expect(app.locator("[data-note-image]")).toHaveCount(2);
        await expect(placeholder).toHaveCount(0);
    });

    test("closing a dirty note asks in an app dialog, then save shows the preview", async ({
        app,
    }) => {
        await app.keyboard.press("Escape");
        const confirm = app.getByRole("alertdialog");
        await expect(confirm).toContainText("Discard unsaved changes?");
        await shot(app, "12-discard-confirm");
        await confirm.getByRole("button", { name: "Keep editing" }).click();
        await expect(app.getByRole("dialog")).toBeVisible();

        await app.getByRole("button", { name: "Save" }).click();
        await expect(app.getByText("Added to collection")).toBeVisible();
        const created = app.locator("[data-sticky]", { hasText: "Weekly plan" });
        await expect(created).toBeVisible();
        await expect(created.locator("[data-item-note] h1")).toHaveText("Weekly plan");
        await expect(created.locator("[data-item-note] img").first()).toBeVisible();
        await expect(created.locator("[data-item-note] a")).toHaveCount(0);
        await shot(app, "13-saved-note-row");
    });

    test("virtual list keeps note rows from overlapping", async ({ app }) => {
        await goBack(app);
        await openCollection(app, RICH_NOTES.bigShelfId);
        await expect(app.getByText("Big row 0", { exact: true })).toBeVisible();
        const scroller = app.locator("[data-url-id]").first();
        await scroller.hover();
        for (let step = 0; step < 6; step++) await app.mouse.wheel(0, 1600);
        await app.waitForTimeout(300);
        const boxes = await app.locator("[data-url-id]").evaluateAll((rows) =>
            rows
                .map((row) => row.getBoundingClientRect())
                .filter((rect) => rect.bottom > 0 && rect.top < window.innerHeight)
                .map((rect) => ({ top: rect.top, bottom: rect.bottom }))
                .sort((a, b) => a.top - b.top)
        );
        expect(boxes.length).toBeGreaterThan(2);
        for (let index = 1; index < boxes.length; index++) {
            expect(boxes[index].top).toBeGreaterThanOrEqual(boxes[index - 1].bottom - 1);
        }
        await shot(app, "14-virtual-list-scrolled");
    });
});
