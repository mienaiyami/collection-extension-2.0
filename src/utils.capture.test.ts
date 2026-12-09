import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type browser from "webextension-polyfill";
import {
    captureTabImage,
    getImgFromTab,
    screenshotActiveTabThumbnail,
    screenshotFailureMessageKey,
} from "./utils";

const harness = vi.hoisted(() => {
    const captureVisibleTab = vi.fn();
    const captureTab = vi.fn();
    const query = vi.fn();
    const executeScript = vi.fn();
    const tabs: {
        captureVisibleTab: typeof captureVisibleTab;
        captureTab?: typeof captureTab;
        query: typeof query;
    } = { captureVisibleTab, captureTab, query };
    return { captureVisibleTab, captureTab, query, executeScript, tabs };
});

vi.mock("webextension-polyfill", () => ({
    default: {
        tabs: harness.tabs,
        scripting: {
            executeScript: harness.executeScript,
        },
    },
}));

const tab = (patch: Partial<browser.Tabs.Tab>): browser.Tabs.Tab =>
    ({ id: 1, active: true, windowId: 7, ...patch }) as browser.Tabs.Tab;

describe("captureTabImage", () => {
    beforeEach(() => {
        harness.tabs.captureTab = harness.captureTab;
        harness.captureVisibleTab.mockReset();
        harness.captureTab.mockReset();
        harness.query.mockReset();
    });

    it("uses the visible-tab API for the active tab's window", async () => {
        harness.captureVisibleTab.mockResolvedValue("data:visible");
        harness.captureTab.mockRejectedValue(new Error("Missing host permission for the tab"));

        await expect(captureTabImage(tab({}))).resolves.toBe("data:visible");
        expect(harness.captureVisibleTab).toHaveBeenCalledWith(7);
        expect(harness.captureTab).not.toHaveBeenCalled();
    });

    it("does not try the tab-id API when the visible-tab call rejects", async () => {
        harness.captureVisibleTab.mockRejectedValue(new Error("Missing activeTab permission"));
        harness.captureTab.mockResolvedValue("data:tab");

        await expect(captureTabImage(tab({ id: 2 }))).rejects.toThrow(
            "Missing activeTab permission"
        );
        expect(harness.captureTab).not.toHaveBeenCalled();
    });

    it("skips the visible-tab API for an inactive tab", async () => {
        harness.captureVisibleTab.mockResolvedValue("data:wrong");
        harness.captureTab.mockResolvedValue("data:tab");

        await expect(captureTabImage(tab({ id: 3, active: false }))).resolves.toBe("data:tab");
        expect(harness.captureVisibleTab).not.toHaveBeenCalled();
        expect(harness.captureTab).toHaveBeenCalledWith(3);
    });

    it("returns an empty string for an inactive tab when the tab-id API is absent", async () => {
        harness.tabs.captureTab = undefined;
        harness.captureVisibleTab.mockResolvedValue("data:wrong");

        await expect(captureTabImage(tab({ active: false }))).resolves.toBe("");
        expect(harness.captureVisibleTab).not.toHaveBeenCalled();
    });

    it("rejects an inactive tab when the tab-id API rejects", async () => {
        harness.captureTab.mockRejectedValue(new Error("Missing host permission for the tab"));

        await expect(captureTabImage(tab({ active: false }))).rejects.toThrow(
            "Missing host permission for the tab"
        );
        expect(harness.captureVisibleTab).not.toHaveBeenCalled();
    });
});

describe("screenshotActiveTabThumbnail", () => {
    beforeEach(() => {
        harness.tabs.captureTab = harness.captureTab;
        harness.captureVisibleTab.mockReset();
        harness.captureTab.mockReset();
        harness.query.mockReset();
    });

    it("reports a Firefox permission error instead of using the favicon", async () => {
        harness.query.mockResolvedValue([
            {
                id: 1,
                active: true,
                windowId: 7,
                url: "https://example.com",
                favIconUrl: "https://example.com/favicon.ico",
            },
        ]);
        harness.captureVisibleTab.mockRejectedValue(new Error("Missing activeTab permission"));
        vi.spyOn(console, "error").mockImplementation(() => {});

        await expect(screenshotActiveTabThumbnail()).resolves.toEqual({
            ok: false,
            messageKey: "messages.screenshotFailedFirefox",
        });
        expect(harness.captureTab).not.toHaveBeenCalled();
        vi.restoreAllMocks();
    });
});

describe("screenshotFailureMessageKey", () => {
    it("uses the Firefox message for a permission refusal", () => {
        expect(screenshotFailureMessageKey(new Error("Missing activeTab permission"))).toBe(
            "messages.screenshotFailedFirefox"
        );
        expect(screenshotFailureMessageKey(new Error("Missing host permission for the tab"))).toBe(
            "messages.screenshotFailedFirefox"
        );
    });

    it("uses the generic message for other failures", () => {
        expect(screenshotFailureMessageKey(new Error("tab closed"))).toBe(
            "messages.screenshotFailed"
        );
    });
});

describe("getImgFromTab", () => {
    beforeEach(() => {
        harness.tabs.captureTab = harness.captureTab;
        harness.captureVisibleTab.mockReset();
        harness.captureTab.mockReset();
        harness.executeScript.mockReset();
        vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("uses the favicon when capture is refused", async () => {
        harness.executeScript.mockResolvedValue([{ result: "" }]);
        harness.captureVisibleTab.mockRejectedValue(new Error("Missing activeTab permission"));

        await expect(
            getImgFromTab(
                tab({
                    url: "https://example.com",
                    favIconUrl: "https://example.com/favicon.ico",
                })
            )
        ).resolves.toBe("https://example.com/favicon.ico");
    });
});
