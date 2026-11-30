import type { BrowserContext, Route } from "@playwright/test";

/** One Drive sync file. `libraryVersion` is omitted on a pre-version file. */
export type MockDriveFile = {
    libraryVersion?: number;
    collectionData: unknown[];
    deletedCollectionData: unknown[];
    timestamp: number;
};

/** In-memory Drive the extension talks to instead of Google. */
export type DriveMock = {
    file: MockDriveFile | null;
    uploads: MockDriveFile[];
};

/**
 * Reads the sync JSON out of a multipart upload body.
 * The file part is the object that carries `collectionData`. Collection titles in these
 * tests do not contain braces, so a brace scan is enough.
 */
export const readUploadedSyncJson = (raw: string): MockDriveFile | undefined => {
    const marker = '"collectionData"';
    const at = raw.lastIndexOf(marker);
    if (at < 0) return undefined;
    const start = raw.lastIndexOf("{", at);
    if (start < 0) return undefined;
    let depth = 0;
    for (let index = start; index < raw.length; index++) {
        const char = raw[index];
        if (char === "{") depth += 1;
        else if (char === "}") {
            depth -= 1;
            if (depth === 0) {
                return JSON.parse(raw.slice(start, index + 1)) as MockDriveFile;
            }
        }
    }
    return undefined;
};

const fulfillProfile = (route: Route) =>
    route.fulfill({
        json: {
            user: {
                displayName: "Drive Tester",
                emailAddress: "drive@example.com",
                photoLink: "https://example.com/avatar.png",
            },
        },
    });

const fulfillFileList = (route: Route, drive: DriveMock) =>
    route.fulfill({
        json: { files: drive.file ? [{ id: "mock-drive-file" }] : [] },
    });

const fulfillDownload = (route: Route, drive: DriveMock) => {
    if (!drive.file) return route.fulfill({ status: 404, body: "missing" });
    return route.fulfill({ json: drive.file });
};

const fulfillUpload = (route: Route, drive: DriveMock) => {
    const uploaded = readUploadedSyncJson(route.request().postData() ?? "");
    if (!uploaded) return route.fulfill({ status: 400, body: "no sync json" });
    drive.uploads.push(uploaded);
    drive.file = uploaded;
    return route.fulfill({ json: { id: "mock-drive-file" } });
};

/** Routes one Google API call to the in-memory Drive file. */
const answerGoogleDrive = (route: Route, drive: DriveMock) => {
    const url = route.request().url();
    const method = route.request().method();
    if (url.includes("/drive/v3/about")) return fulfillProfile(route);
    if (url.includes("/drive/v3/files") && method === "GET" && !url.includes("alt=media")) {
        return fulfillFileList(route, drive);
    }
    if (url.includes("alt=media")) return fulfillDownload(route, drive);
    if (url.includes("/upload/drive/") && (method === "POST" || method === "PATCH")) {
        return fulfillUpload(route, drive);
    }
    return route.fulfill({ status: 404, body: url });
};

/**
 * Answers Drive list, download, upload, and profile calls from `drive`.
 * Uploads replace `drive.file` and are appended to `drive.uploads`.
 */
export const installDriveMock = async (
    context: BrowserContext,
    drive: DriveMock
): Promise<void> => {
    await context.route("https://www.googleapis.com/**", (route) =>
        answerGoogleDrive(route, drive)
    );
    await context.route(
        "https://collection-extension-gdrive-auth.mienaiyami.workers.dev/**",
        async (route) => {
            await route.fulfill({
                json: {
                    access_token: "e2e-access-token",
                    expires_in: 3600,
                    refresh_token: "e2e-refresh-token",
                },
            });
        }
    );
};
