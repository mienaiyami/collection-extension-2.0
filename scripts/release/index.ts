import { exec, spawn } from "node:child_process";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import pkgJSON from "../../package.json";
import { assertReleaseEnv, needsChromiumZip, parseReleaseSkips, runRelease } from "./lib";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
dotenv.config({ path: path.join(ROOT, ".env") });

const log = (...args: string[]) => {
    console.log(`[${new Date().toISOString()}] ${args.join(" ")}`);
};

const tagAndPush = (): Promise<void> =>
    new Promise((resolve) => {
        log(`Tagging v${pkgJSON.version} and pushing tags.`);
        const push = () => {
            const gitSpawn = exec("git push --tags", { cwd: ROOT });
            gitSpawn.stderr?.on("data", (data) => {
                process.stdout.write(`\x1b[91m${data}\x1b[0m`);
            });
            gitSpawn.on("close", (code) => {
                log(`push tags: exited with code ${code}.`);
                if (code === 1) process.exit(1);
                resolve();
            });
        };
        const gitSpawn = exec(`git tag -a v${pkgJSON.version} -m"v${pkgJSON.version}"`, {
            cwd: ROOT,
        });
        gitSpawn.stderr?.on("data", (data) => {
            process.stdout.write(`\x1b[91m${data}\x1b[0m`);
        });
        gitSpawn.on("close", (code) => {
            log(`git tag: exited with code ${code}.`);
            if (code === 1) process.exit(1);
            push();
        });
    });

/**
 * Runs a CLI and rejects on non-zero exit instead of exiting the process,
 * so other stores publishing concurrently are not killed mid-upload.
 */
const runCommand = (
    label: string,
    command: string,
    args: string[],
    options: { cwd: string; env?: NodeJS.ProcessEnv }
): Promise<void> =>
    new Promise((resolve, reject) => {
        /* shell:true so Windows resolves .cmd shims like web-ext.cmd (execFile ENOENT = -4058). */
        const child = spawn(command, args, { ...options, shell: true, stdio: "inherit" });
        child.on("error", reject);
        child.on("close", (code) => {
            log(`${label}: exited with code ${code}.`);
            if (code === 0) resolve();
            else reject(new Error(`${label} exited with code ${code}`));
        });
    });

/**
 * Rebuilds dist with the Firefox package script before AMO sign.
 * That script sets BROWSER itself, so a value inherited from the release
 * process cannot select a different background.
 */
const buildFirefoxDist = (): Promise<void> => {
    log("Building Firefox dist...");
    return runCommand("firefox build", "pnpm", ["run", "build:firefox"], {
        cwd: ROOT,
    });
};

/**
 * Submits the listed version to AMO. Listed signing has nothing to download, so
 * waiting for approval (web-ext default) would only block the release.
 */
const signFirefoxAddon = (): Promise<void> => {
    log("Signing Firefox add-on...");
    return runCommand(
        "sign addon",
        "web-ext",
        [
            "sign",
            "--channel=listed",
            "--approval-timeout=0",
            `--api-key=${process.env.AMO_JWT_ISSUER}`,
            `--api-secret=${process.env.AMO_JWT_SECRET}`,
        ],
        { cwd: path.join(ROOT, "dist") }
    );
};

const skips = parseReleaseSkips(process.argv.slice(2));
assertReleaseEnv(process.env, skips);

/**
 * Chromium zip for Chrome and Edge. Firefox builds later, and only when that
 * store is selected, because its dist replaces this one.
 */
const buildChromiumZip = (): Promise<void> => {
    log("Building Chromium zip...");
    return runCommand("chromium zip", "pnpm", ["run", "build:zip"], { cwd: ROOT });
};

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
});

const release = async () => {
    if (needsChromiumZip(skips, process.env)) await buildChromiumZip();
    const answer = await new Promise<string>((resolve) => {
        rl.question(
            "\x1b[91mMake sure to edit and commit package.json with version change before starting.\x1b[0m",
            resolve
        );
    });
    if (answer !== "") return;
    await runRelease({
        env: process.env,
        version: pkgJSON.version,
        cwd: ROOT,
        fetch,
        sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
        log,
        tagAndPush,
        buildFirefoxDist,
        signFirefoxAddon,
        skips,
    });
};

release()
    .catch((error) => {
        console.error("\x1b[91mRelease failed:", error, "\x1b[0m");
        process.exitCode = 1;
    })
    .finally(() => {
        rl.close();
    });
