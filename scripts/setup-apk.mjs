import * as fs from "node:fs/promises";
import { constants } from "node:fs";
import { createHash } from "node:crypto";
import { execFile as executeFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** Only the investigated APK is accepted; matching a filename/version label is insufficient. */
export const SUPPORTED_APK = Object.freeze({
  version: "5.1.5",
  build: "219",
  sha256: "39bad167967ef5bee775c53b424f53b051a3d7ef4843d3791f3834a42b2c9636",
});

const projectDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const providerClass =
  "com.toyota.oneapp.network.dataproviders.NetworkDataProviderIml";
const privateFiles = ["config/api.private.json", "config/auth.private.json"];
const execFile = promisify(executeFile);

/** Only explicitly authored messages may reach the CLI; raw tool errors can contain credentials. */
export class SetupError extends Error {}

/** Run bounded local Git checks without invoking a shell or forwarding subprocess diagnostics. */
async function git(root, args) {
  return execFile("git", ["-C", root, ...args], {
    timeout: 10_000,
    maxBuffer: 64 * 1024,
  });
}

/** Refuse existing, tracked, redirected or non-ignored outputs before inspecting any credential. */
async function checkDestination(root) {
  const directory = await fs.lstat(join(root, "config"));
  if (!directory.isDirectory() || directory.isSymbolicLink())
    throw new SetupError("The config directory must be a real directory.");
  try {
    const top = await git(root, ["rev-parse", "--show-toplevel"]);
    if ((await fs.realpath(top.stdout.trim())) !== root) throw new Error();
    const tracked = await git(root, ["ls-files", "--", ...privateFiles]);
    if (tracked.stdout.trim()) throw new Error();
    for (const path of privateFiles)
      await git(root, ["check-ignore", "--quiet", "--no-index", "--", path]);
  } catch {
    throw new SetupError(
      "Use a Git clone of this project. Both private config paths must be ignored and untracked; setup will not change Git settings or the index.",
    );
  }
  for (const path of privateFiles) {
    try {
      await fs.lstat(join(root, path));
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    throw new SetupError(
      "A private config already exists. Setup never overwrites existing files; keep your configuration or move it aside yourself before retrying.",
    );
  }
}

/** An APK inside the checkout must also be ignored and untracked, since it contains the key. */
async function checkInput(root, apkPath) {
  const path = relative(root, await fs.realpath(resolve(apkPath)));
  if (path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path)) return;
  try {
    const tracked = await git(root, ["ls-files", "--", path]);
    if (tracked.stdout.trim()) throw new Error();
    await git(root, ["check-ignore", "--quiet", "--no-index", "--", path]);
  } catch {
    throw new SetupError(
      "The input APK must be outside the checkout or in an ignored, untracked path. Setup will not change Git settings or the index.",
    );
  }
}

/** Hash a bounded, private snapshot so JADX reads exactly the bytes that passed verification. */
export async function copyVerifiedApk(apkPath, destination) {
  const input = await fs.open(resolve(apkPath), "r");
  try {
    const info = await input.stat();
    const maximum = 128 * 1024 * 1024;
    if (!info.isFile() || info.size === 0 || info.size > maximum)
      throw new SetupError("Supply a nonempty APK file smaller than 128 MiB.");
    const output = await fs.open(destination, "wx", 0o600);
    try {
      await output.chmod(0o600);
      const hash = createHash("sha256");
      const buffer = Buffer.alloc(1024 * 1024);
      let total = 0;
      for (;;) {
        const { bytesRead } = await input.read(buffer, 0, buffer.length, null);
        if (!bytesRead) break;
        total += bytesRead;
        if (total > maximum)
          throw new SetupError("The APK exceeds the 128 MiB limit.");
        const chunk = buffer.subarray(0, bytesRead);
        hash.update(chunk);
        await output.writeFile(chunk);
      }
      if (hash.digest("hex") !== SUPPORTED_APK.sha256)
        throw new SetupError(
          "Unsupported APK checksum. Only the investigated Toyota i-Connect 5.1.5/build 219 APK is supported; see README for its SHA-256. No config was created.",
        );
    } finally {
      await output.close();
    }
  } finally {
    await input.close();
  }
}

/** Export one class with local JADX; capture all output and isolate its configuration/cache/temp files. */
export async function decompileProvider({
  apkPath,
  outputPath,
  temporary,
  jadx,
}) {
  const directories = Object.fromEntries(
    ["CONFIG", "CACHE", "TMP"].map((name) => [
      `JADX_${name}_DIR`,
      join(temporary, name.toLowerCase()),
    ]),
  );
  for (const path of Object.values(directories)) {
    await fs.mkdir(path, { mode: 0o700 });
    await fs.chmod(path, 0o700);
  }
  try {
    await execFile(
      jadx.includes("/") ? resolve(jadx) : jadx,
      [
        "--config",
        "none",
        "--no-res",
        "--deobf-cfg-file-mode",
        "ignore",
        "--single-class",
        providerClass,
        "--single-class-output",
        outputPath,
        apkPath,
      ],
      {
        cwd: temporary,
        env: {
          ...process.env,
          ...directories,
          JADX_DISABLE_ALL_SECURITY_FLAGS: "false",
          JADX_DISABLE_XML_SECURITY: "false",
          JADX_DISABLE_ZIP_SECURITY: "false",
        },
        timeout: 90_000,
        maxBuffer: 1024 * 1024,
      },
    );
  } catch (error) {
    throw new SetupError(
      error.code === "ENOENT"
        ? "JADX CLI was not found. Install JADX 1.5.7 and Java 11+, or pass --jadx /path/to/bin/jadx."
        : "JADX could not export the provider class within its limits. Check the JADX/Java installation. Tool output is withheld because it may contain credentials.",
    );
  }
}

/** Read only the known provider's single literal apiKey method, never an AppSync key or arbitrary string. */
export function extractApiKey(source) {
  const matches = [
    ...source.matchAll(
      /\bpublic\s+(?:final\s+)?String\s+apiKey\s*\(\s*\)\s*\{\s*return\s+"([a-zA-Z0-9]{40})"\s*;\s*\}/g,
    ),
  ];
  if (
    !/\bpackage\s+com\.toyota\.oneapp\.network\.dataproviders\s*;/.test(
      source,
    ) ||
    !/\bclass\s+NetworkDataProviderIml\b/.test(source) ||
    matches.length !== 1
  )
    throw new SetupError(
      "The expected single literal apiKey() method could not be verified. No config was created; use the manual README procedure to investigate.",
    );
  return matches[0][1];
}

/** Create each file exclusively at 0600; roll back only files created by this attempt if a later write fails. */
export async function writePrivateFiles(root, values) {
  const created = [];
  try {
    for (const [index, relative] of privateFiles.entries()) {
      const path = join(root, relative);
      const handle = await fs.open(
        path,
        constants.O_WRONLY |
          constants.O_CREAT |
          constants.O_EXCL |
          constants.O_NOFOLLOW,
        0o600,
      );
      try {
        const { ino, dev } = await handle.stat();
        created.push({ path, ino, dev });
        await handle.chmod(0o600);
        await handle.writeFile(JSON.stringify(values[index], null, 2) + "\n");
        await handle.sync();
      } finally {
        await handle.close();
      }
    }
  } catch {
    const cleanup = await Promise.allSettled(
      created.map(async ({ path, ino, dev }) => {
        try {
          const current = await fs.lstat(path);
          if (current.ino !== ino || current.dev !== dev) throw new Error();
          await fs.unlink(path);
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
        }
      }),
    );
    throw new SetupError(
      cleanup.some((result) => result.status === "rejected")
        ? "Writing config failed and a private output could not be removed. Inspect the private files before retrying."
        : "Could not create both private files exclusively. Existing files were preserved; check permissions or another setup process before retrying.",
    );
  }
}

/** Prepare ignored credentials locally without changing runtime configuration, sessions, or public templates.
 * The two operation overrides allow synthetic tests without committing APKs or real credentials.
 */
export async function setupFromApk(
  { apkPath, jadx = "jadx", root = projectDirectory },
  { prepareApk = copyVerifiedApk, decompile = decompileProvider } = {},
) {
  if (process.platform === "win32")
    throw new SetupError(
      "Use macOS, Linux or WSL for the required Unix file permissions.",
    );
  root = await fs.realpath(root);
  await checkDestination(root);
  await checkInput(root, apkPath);
  const api = JSON.parse(
    await fs.readFile(join(root, "config/api.example.json"), "utf8"),
  );
  const auth = JSON.parse(
    await fs.readFile(join(root, "config/auth.example.json"), "utf8"),
  );
  if (
    api.apiKey !== null ||
    api.staticHeaders?.["X-APPVERSION"] !== SUPPORTED_APK.version ||
    auth.appVersion !== SUPPORTED_APK.version ||
    String(auth.versionCode) !== SUPPORTED_APK.build
  )
    throw new SetupError(
      "Restore the committed 5.1.5 config examples before running setup.",
    );
  const temporary = await fs.mkdtemp(join(tmpdir(), "toyota-connect-setup-"));
  try {
    await fs.chmod(temporary, 0o700);
    const snapshot = join(temporary, "input.apk");
    const outputPath = join(temporary, "NetworkDataProviderIml.java");
    await prepareApk(apkPath, snapshot);
    await decompile({ apkPath: snapshot, outputPath, temporary, jadx });
    const info = await fs.lstat(outputPath);
    if (!info.isFile() || info.size > 1024 * 1024)
      throw new SetupError(
        "JADX did not produce a bounded provider source file.",
      );
    api.apiKey = extractApiKey(await fs.readFile(outputPath, "utf8"));
    await checkDestination(root);
    await writePrivateFiles(root, [api, auth]);
    return [...privateFiles];
  } finally {
    await fs.rm(temporary, { recursive: true, force: true });
  }
}

/** Parse the small CLI surface without accepting output paths, shell fragments or checksum bypasses. */
export function parseArguments(args) {
  if (args.length === 1 && ["--help", "-h"].includes(args[0]))
    return { help: true };
  const options = {};
  for (let index = 0; index < args.length; index++) {
    const value = args[index];
    if (
      value === "--jadx" &&
      args[index + 1] &&
      !args[index + 1].startsWith("-") &&
      !options.jadx
    )
      options.jadx = args[++index];
    else if (!value.startsWith("-") && !options.apkPath)
      options.apkPath = value;
    else
      throw new SetupError(
        "Usage: npm run setup:apk -- /path/to/app.apk [--jadx /path/to/bin/jadx]",
      );
  }
  if (!options.apkPath)
    throw new SetupError(
      "Supply an APK path. Run npm run setup:apk -- --help for usage.",
    );
  return options;
}

/** Print only controlled diagnostics; neither child output nor raw errors reach the terminal. */
export async function runCli(args) {
  try {
    const options = parseArguments(args);
    if (options.help) {
      console.log(`Usage: npm run setup:apk -- /path/to/app.apk [--jadx /path/to/bin/jadx]
Requires local JADX 1.5.7 and Java 11+ on macOS/Linux/WSL.
Supported: Toyota i-Connect ${SUPPORTED_APK.version}, build ${SUPPORTED_APK.build}
APK SHA-256: ${SUPPORTED_APK.sha256}
Creates ignored config/api.private.json and config/auth.private.json with permissions 0600.
Existing files are never overwritten. The API key is never printed.`);
    } else {
      await setupFromApk(options);
      console.log(
        "Created config/api.private.json and config/auth.private.json (0600). API key was not printed. Set TOYOTA_API_CONFIG and TOYOTA_AUTH_CONFIG as described in README, then start the gateway when ready.",
      );
    }
    return 0;
  } catch (error) {
    console.error(
      error instanceof SetupError
        ? error.message
        : "Local setup failed. Check the APK path, file permissions and tool installation. Raw diagnostics are withheld to avoid exposing credentials.",
    );
    return 1;
  }
}

const invokedPath = process.argv[1]
  ? await fs.realpath(process.argv[1]).catch(() => null)
  : null;
if (invokedPath === fileURLToPath(import.meta.url))
  process.exitCode = await runCli(process.argv.slice(2));
