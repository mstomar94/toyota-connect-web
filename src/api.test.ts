import { afterEach, describe, expect, it, vi } from "vitest";
import { operation } from "./api";

afterEach(() => vi.unstubAllGlobals());

describe("cancelled client reads", () => {
  it("does not dispatch a read disposed by a mount-effect replay in the same turn", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    const pending = operation(
      "vehicle-status",
      "TEST-VEHICLE",
      {},
      controller.signal,
    );
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("rejects an already-aborted scope before contacting the gateway", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    controller.abort();
    await expect(
      operation("garage", null, {}, controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("cannot expire the active session when an old 401 body finishes after cancellation", async () => {
    const events = new EventTarget();
    const expired = vi.fn();
    events.addEventListener("toyota-session-expired", expired);
    vi.stubGlobal("window", events);
    let resolveBody!: (value: unknown) => void;
    const reading = new Promise<unknown>((resolve) => {
      resolveBody = resolve;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ status: 401, ok: false, json: () => reading })),
    );
    const controller = new AbortController();
    const request = operation(
      "vehicle-status",
      "OLD-VEHICLE",
      {},
      controller.signal,
    );
    await Promise.resolve();
    controller.abort();
    resolveBody({
      error: { code: "SESSION_EXPIRED", message: "Old account expired." },
    });
    await expect(request).rejects.toMatchObject({ name: "AbortError" });
    expect(expired).not.toHaveBeenCalled();
  });
});
