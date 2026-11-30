import { afterEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile as executeFile } from "node:child_process";
import { promisify } from "node:util";
import {
  copyVerifiedApk,
  decompileProvider,
  extractApiKey,
  parseArguments,
  setupFromApk,
  writePrivateFiles,
} from "./setup-apk.mjs";
import { loadConfig } from "../gateway/config.mjs";

const execFile = promisify(executeFile);
const rootDirectory = dirname(dirname(fileURLToPath(import.meta.url)));
const secret = "S".repeat(40);
const temporaryRoots = [];
const provider = `package com.toyota.oneapp.network.dataproviders;
public class NetworkDataProviderIml {
  public String getAppSyncApiKey() { return "${"A".repeat(40)}"; }
  public String apiKey() { return "${secret}"; }
}`;

/** Use synthetic APK/source fixtures; no real key, APK or decompiled code is committed. */
async function fixture() {
  const root = await fs.realpath(
    await fs.mkdtemp(join(tmpdir(), "toyota-setup-test-")),
  );
  temporaryRoots.push(root);
  await fs.mkdir(join(root, "config"));
  await fs.writeFile(join(root, ".gitignore"), "*.private.json\n*.apk\n");
  for (const name of ["api.example.json", "auth.example.json"])
    await fs.copyFile(
      join(rootDirectory, "config", name),
      join(root, "config", name),
    );
  await execFile("git", ["init", "-q", "--initial-branch=main", root]);
  await execFile("git", [
    "-C",
    root,
    "config",
    "core.excludesFile",
    "/dev/null",
  ]);
  const apkPath = join(root, "synthetic.apk");
  await fs.writeFile(apkPath, "synthetic input, not an APK");
  const temporary = [];
  const steps = {
    prepareApk: vi.fn((input, output) => fs.copyFile(input, output)),
    decompile: vi.fn(async ({ outputPath, temporary: directory }) => {
      temporary.push(directory);
      expect((await fs.stat(directory)).mode & 0o777).toBe(0o700);
      await fs.writeFile(outputPath, provider);
    }),
  };
  return { root, apkPath, steps, temporary };
}

/** Remove only isolated fixtures created by this test file. */
afterEach(async () => {
  await Promise.all(
    temporaryRoots
      .splice(0)
      .map((root) => fs.rm(root, { recursive: true, force: true })),
  );
});

describe("local APK setup", () => {
  it("creates ignored 0600 configs accepted by the gateway without modifying public templates", async () => {
    const { root, apkPath, steps, temporary } = await fixture();
    const before = await fs.readFile(
      join(root, "config/api.example.json"),
      "utf8",
    );
    await setupFromApk({ root, apkPath }, steps);
    const apiPath = join(root, "config/api.private.json");
    const authPath = join(root, "config/auth.private.json");
    expect(JSON.parse(await fs.readFile(apiPath, "utf8")).apiKey).toBe(secret);
    expect(
      await fs.readFile(join(root, "config/api.example.json"), "utf8"),
    ).toBe(before);
    for (const path of [apiPath, authPath])
      expect((await fs.stat(path)).mode & 0o777).toBe(0o600);
    expect(
      (
        await execFile("git", [
          "-C",
          root,
          "status",
          "--porcelain",
          "--untracked-files=all",
        ])
      ).stdout,
    ).not.toContain(".private.json");
    const config = await loadConfig({
      TOYOTA_API_CONFIG: apiPath,
      TOYOTA_AUTH_CONFIG: authPath,
    });
    expect(config.ready).toBe(true);
    expect(config.writesEnabled).toBe(false);
    await expect(fs.stat(temporary[0])).rejects.toHaveProperty(
      "code",
      "ENOENT",
    );
  });

  it("rejects an unknown APK before invoking JADX and leaves no private output", async () => {
    const { root, apkPath, steps } = await fixture();
    await expect(
      setupFromApk({ root, apkPath }, { decompile: steps.decompile }),
    ).rejects.toThrow("Unsupported APK checksum");
    expect(steps.decompile).not.toHaveBeenCalled();
    await expect(
      fs.stat(join(root, "config/api.private.json")),
    ).rejects.toHaveProperty("code", "ENOENT");
  });

  it("refuses existing config without reading or changing it", async () => {
    const { root, apkPath, steps } = await fixture();
    const path = join(root, "config/auth.private.json");
    await fs.writeFile(path, "existing configuration");
    await expect(setupFromApk({ root, apkPath }, steps)).rejects.toThrow(
      "already exists",
    );
    expect(await fs.readFile(path, "utf8")).toBe("existing configuration");
    expect(steps.prepareApk).not.toHaveBeenCalled();
  });

  it("rejects tracked private paths even when ignore rules match", async () => {
    const { root, apkPath, steps } = await fixture();
    await fs.writeFile(join(root, "config/api.private.json"), "synthetic");
    await execFile("git", [
      "-C",
      root,
      "add",
      "--force",
      "config/api.private.json",
    ]);
    await expect(setupFromApk({ root, apkPath }, steps)).rejects.toThrow(
      "ignored and untracked",
    );
    expect(steps.prepareApk).not.toHaveBeenCalled();
  });

  it("refuses to write when ignore rules are missing", async () => {
    const { root, apkPath, steps } = await fixture();
    await fs.writeFile(join(root, ".gitignore"), "");
    await expect(setupFromApk({ root, apkPath }, steps)).rejects.toThrow(
      "ignored and untracked",
    );
    expect(steps.prepareApk).not.toHaveBeenCalled();
  });

  it("refuses a symlinked config directory", async () => {
    const { root, apkPath, steps } = await fixture();
    await fs.rename(join(root, "config"), join(root, "elsewhere"));
    await fs.symlink(join(root, "elsewhere"), join(root, "config"));
    await expect(setupFromApk({ root, apkPath }, steps)).rejects.toThrow(
      "real directory",
    );
    expect(steps.prepareApk).not.toHaveBeenCalled();
  });

  it("rejects a tracked input APK without changing its index entry", async () => {
    const { root, apkPath, steps } = await fixture();
    await execFile("git", ["-C", root, "add", "--force", "synthetic.apk"]);
    await expect(setupFromApk({ root, apkPath }, steps)).rejects.toThrow(
      "input APK must be outside",
    );
    expect(
      (await execFile("git", ["-C", root, "ls-files"])).stdout.trim(),
    ).toBe("synthetic.apk");
    expect(steps.prepareApk).not.toHaveBeenCalled();
  });

  it("requires an in-checkout input file to be ignored even with a misleading extension", async () => {
    const { root, apkPath, steps } = await fixture();
    const input = join(root, "unignored.bin");
    await fs.rename(apkPath, input);
    await expect(setupFromApk({ root, apkPath: input }, steps)).rejects.toThrow(
      "input APK must be outside",
    );
    expect(steps.prepareApk).not.toHaveBeenCalled();
  });

  it("cleans private temporary exports after extraction fails", async () => {
    const { root, apkPath, steps, temporary } = await fixture();
    const original = steps.decompile;
    steps.decompile = async (options) => {
      await original(options);
      await fs.writeFile(options.outputPath, "unrecognized provider");
    };
    await expect(setupFromApk({ root, apkPath }, steps)).rejects.toThrow(
      "could not be verified",
    );
    await expect(fs.stat(temporary[0])).rejects.toHaveProperty(
      "code",
      "ENOENT",
    );
    await expect(
      fs.stat(join(root, "config/api.private.json")),
    ).rejects.toHaveProperty("code", "ENOENT");
  });

  it("rechecks ignore rules after JADX finishes", async () => {
    const { root, apkPath, steps } = await fixture();
    const original = steps.decompile;
    steps.decompile = async (options) => {
      await original(options);
      await fs.writeFile(join(root, ".gitignore"), "");
    };
    await expect(setupFromApk({ root, apkPath }, steps)).rejects.toThrow(
      "ignored and untracked",
    );
    await expect(
      fs.stat(join(root, "config/api.private.json")),
    ).rejects.toHaveProperty("code", "ENOENT");
  });

  it("allows only one concurrent setup and preserves the winning configuration", async () => {
    const { root, apkPath, steps } = await fixture();
    const outcomes = await Promise.allSettled([
      setupFromApk({ root, apkPath }, steps),
      setupFromApk({ root, apkPath }, steps),
    ]);
    expect(
      outcomes.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      JSON.parse(
        await fs.readFile(join(root, "config/api.private.json"), "utf8"),
      ).apiKey,
    ).toBe(secret);
    expect(
      JSON.parse(
        await fs.readFile(join(root, "config/auth.private.json"), "utf8"),
      ).appVersion,
    ).toBe("5.1.5");
  });

  it("rolls back its first file when a second destination appears and preserves that other file", async () => {
    const { root } = await fixture();
    const authPath = join(root, "config/auth.private.json");
    await fs.writeFile(authPath, "another setup owns this file");
    await expect(
      writePrivateFiles(root, [{ apiKey: secret }, {}]),
    ).rejects.toThrow("Existing files were preserved");
    await expect(
      fs.stat(join(root, "config/api.private.json")),
    ).rejects.toHaveProperty("code", "ENOENT");
    expect(await fs.readFile(authPath, "utf8")).toBe(
      "another setup owns this file",
    );
  });

  it("rolls back both exclusively created files when serialization fails", async () => {
    const { root } = await fixture();
    const circular = {};
    circular.self = circular;
    await expect(
      writePrivateFiles(root, [{ apiKey: secret }, circular]),
    ).rejects.toThrow("Could not create both");
    for (const file of ["api.private.json", "auth.private.json"])
      await expect(fs.stat(join(root, "config", file))).rejects.toHaveProperty(
        "code",
        "ENOENT",
      );
  });

  it("does not disclose captured JADX output when the tool fails", async () => {
    const { root, apkPath } = await fixture();
    const tool = join(root, "fake jadx");
    await fs.writeFile(
      tool,
      `#!${process.execPath}\nprocess.stderr.write(${JSON.stringify(secret)}); process.exit(1);\n`,
      { mode: 0o700 },
    );
    const temporary = join(root, "temporary");
    await fs.mkdir(temporary);
    const error = await decompileProvider({
      apkPath,
      temporary,
      outputPath: join(temporary, "provider.java"),
      jadx: tool,
    }).catch((error) => error);
    expect(error.message).toContain("output is withheld");
    expect(error.message + error.stack).not.toContain(secret);
  });

  it("rejects empty APK files and creates snapshots with restrictive permissions", async () => {
    const { root, apkPath } = await fixture();
    const snapshot = join(root, "snapshot.apk");
    await expect(copyVerifiedApk(apkPath, snapshot)).rejects.toThrow(
      "Unsupported APK checksum",
    );
    expect((await fs.stat(snapshot)).mode & 0o777).toBe(0o600);
    await fs.writeFile(apkPath, "");
    await expect(
      copyVerifiedApk(apkPath, join(root, "empty.apk")),
    ).rejects.toThrow("nonempty APK");
  });

  it("selects only the provider apiKey literal and refuses ambiguous or dynamic results", () => {
    expect(extractApiKey(provider)).toBe(secret);
    expect(() =>
      extractApiKey(provider.replace("apiKey()", "anotherKey()")),
    ).toThrow("could not be verified");
    expect(() =>
      extractApiKey(provider.replace(`return "${secret}"`, "return lookup()")),
    ).toThrow("could not be verified");
    expect(() => extractApiKey(provider + provider)).toThrow(
      "could not be verified",
    );
  });

  it("parses explicit paths without adding shell interpretation or checksum overrides", () => {
    expect(
      parseArguments(["/path with spaces/app.apk", "--jadx", "/tools/jadx"]),
    ).toEqual({ apkPath: "/path with spaces/app.apk", jadx: "/tools/jadx" });
    expect(parseArguments(["--help"])).toEqual({ help: true });
    for (const args of [
      [],
      ["a.apk", "b.apk"],
      ["a.apk", "--jadx"],
      ["a.apk", "--force"],
      ["a.apk", "--sha256", secret],
    ])
      expect(() => parseArguments(args)).toThrow();
  });

  it("runs CLI help from a filesystem alias without requiring JADX or reading an APK", async () => {
    const { root } = await fixture();
    await fs.mkdir(join(root, "scripts"));
    await fs.copyFile(
      join(rootDirectory, "scripts/setup-apk.mjs"),
      join(root, "scripts/setup-apk.mjs"),
    );
    const link = join(root, "aliased-setup.mjs");
    await fs.symlink(join(root, "scripts/setup-apk.mjs"), link);
    const result = await execFile(process.execPath, [link, "--help"]);
    expect(result.stdout).toContain("Usage: npm run setup:apk");
    expect(result.stdout).toContain("Existing files are never overwritten");
    expect(result.stderr).toBe("");
  });
});
