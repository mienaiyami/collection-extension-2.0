import { writeFileSync } from "node:fs";
import path from "node:path";
import react from "@vitejs/plugin-react-swc";
import { type PluginOption, defineConfig } from "vite";
import packageJson from "./package.json";

const isDev = process.env.NODE_ENV === "development";
/*
 * Package scripts set BROWSER before Vite starts. Only the Firefox script
 * selects an event-page background. Any other value keeps the service-worker
 * background, and the Chromium script sets one so a leftover shell value cannot.
 */
const isFirefox = process.env.BROWSER === "firefox";

const manifest = {
    manifest_version: 3,
    name: packageJson.productName,
    author: packageJson.author.name,
    homepage_url: packageJson.author.url,
    version: packageJson.version,
    description: packageJson.description,
    background: isFirefox
        ? { scripts: ["background.js"], type: "module" }
        : { service_worker: "background.js", type: "module" },
    action: {
        default_popup: "index.html",
    },
    side_panel: {
        default_path: "side_panel.html",
    },
    sidebar_action: {
        default_panel: "side_panel.html",
        default_title: "Collections",
    },
    browser_specific_settings: {
        gecko: {
            id: "collections@mienaiyami.extensions",
            strict_min_version: "109.0",
        },
    },
    permissions: [
        "tabs",
        "activeTab",
        "storage",
        "scripting",
        "unlimitedStorage",
        "alarms",
        "sidePanel",
        "contextMenus",
        "identity",
    ],
    commands: {
        "add-current-tab-to-active-collection": {
            suggested_key: {
                default: "Ctrl+Shift+A",
            },
            description: "Add current tab to active/opened collection in side panel",
        },
        _execute_sidebar_action: {
            suggested_key: {
                default: "Ctrl+Shift+Y",
            },
            description: "Open side panel",
        },
    },
    host_permissions: ["<all_urls>"],
    icons: {
        16: "/icon16.png",
        32: "/icon32.png",
        48: "/icon48.png",
        128: "/icon128.png",
    },
} as chrome.runtime.ManifestV3;

const manifestPlugin = (): PluginOption => {
    return {
        name: "make-extension-manifest",
        buildEnd() {
            writeFileSync(
                path.join(path.resolve("./public"), "manifest.json"),
                JSON.stringify(manifest, null, "\t")
            );
        },
    };
};
const htmlDuplicationPlugin = (): PluginOption => {
    return {
        name: "html-duplication",
        writeBundle(options, bundle) {
            const sidePanelHtmlPath = path.join(options.dir, "side_panel.html");
            const indexHtml = bundle["index.html"];
            if (indexHtml.type !== "asset") throw new Error("index.html not found");
            writeFileSync(sidePanelHtmlPath, indexHtml.source);
        },
    };
};

export default defineConfig({
    plugins: [react(), htmlDuplicationPlugin(), manifestPlugin()],
    resolve: {
        alias: {
            "@": path.resolve(__dirname, "./src"),
        },
    },

    build: {
        /* Extension runtimes only (gecko strict_min_version 109). Vite's default
         * includes safari14; esbuild 0.28+ errors on destructuring for Safari <14.1
         * because it will not downlevel that syntax (evanw/esbuild#4436). */
        target: ["chrome109", "firefox109", "edge109"],
        minify: !isDev,
        rollupOptions: {
            input: {
                index: path.resolve(__dirname, "./index.html"),
                side_panel: path.resolve(__dirname, "./index.html"),
                background: path.resolve(__dirname, "./src/background.ts"),
                content: path.resolve(__dirname, "./src/content.ts"),
            },
            output: {
                entryFileNames: (asset) => {
                    if (["background", "content"].includes(asset.name)) return "[name].js";
                    return "assets/[name]-[hash].js";
                },
            },
        },
    },
});
