import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

const base = process.env.TEST_URL || "http://127.0.0.1:5173";
const catalog = JSON.parse(
  await fs.readFile(
    new URL("../gateway/contracts.json", import.meta.url),
    "utf8",
  ),
);
const artifacts = fileURLToPath(
  new URL("../work/browser-checks/", import.meta.url),
);
await fs.mkdir(artifacts, { recursive: true });
await fs.mkdir(new URL("../evidence/", import.meta.url), { recursive: true });
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { channel: "chrome" }),
  headless: true,
});
const outcomes = [];

/** Synthetic identities are test fixtures only and are never included in the production bundle. */
const vehicles = [
  {
    vin: "TESTVIN0000000001",
    modelName: "Test hybrid",
    registrationNumber: "TEST HYBRID",
    evVehicle: false,
    generation: "17CYPLUS",
    features: { trips: 1, tripsLite: 0, tirePressure: 1 },
    remoteServiceCapabilities: {
      powerWindowCapable: true,
      headLightCapable: false,
      climateScheduleCapable: false,
      dlockUnlockCapable: true,
    },
  },
  {
    vin: "TESTVIN0000000002",
    modelName: "Test EV",
    registrationNumber: "TEST EV",
    evVehicle: true,
    generation: "24CY",
    features: { trips: 0, tripsLite: 1, tirePressure: 0 },
    remoteServiceCapabilities: {
      powerWindowCapable: false,
      headLightCapable: true,
      climateScheduleCapable: true,
    },
  },
];

/** Each scenario owns a fresh context so mock session state cannot leak between tests. */
async function scenario(name, run) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const page = await context.newPage();
  // Local test tiles keep deterministic browser scenarios independent of OSM availability; no account position is sent.
  await context.route("https://tile.openstreetmap.org/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#e9eee4"/><path d="M0 70h256M80 0v256M0 210h256M215 0v256" stroke="#fff" stroke-width="15"/><path d="M0 70h256M80 0v256M0 210h256M215 0v256" stroke="#d8d8cc" stroke-width="2"/><text x="100" y="130" font-family="sans-serif" font-size="11" fill="#71806b">Test map tile</text></svg>',
    }),
  );
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await run(page, context);
    assert.deepEqual(errors, []);
    outcomes.push({ name, passed: true });
    console.log(`PASS ${name}`);
  } finally {
    await context.close();
  }
}

/** Reading values and pending placeholders should fit without restoring caption-era space. */
async function assertCompactReadings(page, selector, width) {
  const cards = await page.locator(selector).evaluateAll((elements) =>
    elements.map((element) => ({
      height: element.getBoundingClientRect().height,
      fits:
        element.scrollWidth <= element.clientWidth &&
        element.scrollHeight <= element.clientHeight,
    })),
  );
  assert.equal(cards.length, 3);
  for (const card of cards) {
    assert.equal(card.fits, true, `Clipped reading at ${width}px`);
    assert.ok(
      card.height <= (width <= 760 ? 80 : 120),
      `Reading reserves unnecessary space at ${width}px: ${card.height}px`,
    );
  }
}

/** Compact sign-in artwork must flow below its heading rather than overlap it. */
async function assertConnectArtwork(page) {
  const fits = await page.locator(".live-connect-art").evaluate((element) => {
    const title = element
      .querySelector(".connect-art-title")
      .getBoundingClientRect();
    const image = element.querySelector("img").getBoundingClientRect();
    const caption = element
      .querySelector(".connect-art-caption")
      .getBoundingClientRect();
    return (
      title.bottom <= image.top &&
      image.bottom <= caption.top &&
      element.scrollWidth <= element.clientWidth &&
      element.scrollHeight <= element.clientHeight
    );
  });
  assert.equal(fits, true, "Sign-in artwork overlaps or clips its content");
}

/** Exercise real native picker activation across the visible vehicle card, not only programmatic option selection. */
async function assertVehiclePickerHitArea(page) {
  // Native browser pickers require the test page, rather than a previously closed context, to own focus.
  await page.bringToFront();
  const selector = page.getByRole("combobox", {
    name: "Select vehicle",
    exact: true,
  });
  const targets = await page.locator(".sidebar-vehicle").evaluate((card) => {
    const bounds = card.getBoundingClientRect();
    /** Sample visible content centres and empty padding where a user can click the selector. */
    const centre = (selector) => {
      const rect = card.querySelector(selector).getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    };
    return [
      {
        label: "left padding",
        x: bounds.left + 4,
        y: bounds.top + bounds.height / 2,
      },
      { label: "vehicle icon", ...centre(".vehicle-avatar") },
      { label: "vehicle name", ...centre("strong") },
      { label: "registration", ...centre("#selected-vehicle-registration") },
      { label: "dropdown icon", ...centre(":scope > svg") },
      {
        label: "bottom padding",
        x: bounds.left + bounds.width / 2,
        y: bounds.bottom - 4,
      },
    ];
  });
  for (const { label, x, y } of targets) {
    assert.equal(
      await selector.evaluate(
        (element, point) =>
          document.elementFromPoint(point.x, point.y) === element,
        { x, y },
      ),
      true,
      `${label} does not target the vehicle selector`,
    );
  }
  const arrow = targets.find((target) => target.label === "dropdown icon");
  await selector.focus();
  await page.mouse.click(arrow.x, arrow.y);
  await page.waitForFunction(
    () =>
      document
        .querySelector('select[aria-label="Select vehicle"]')
        .matches(":open"),
    undefined,
    { timeout: 2000 },
  );
  await page.keyboard.press("Escape");
  await page.waitForFunction(
    () =>
      !document
        .querySelector('select[aria-label="Select vehicle"]')
        .matches(":open"),
    undefined,
    { timeout: 2000 },
  );
  await page.keyboard.press("Tab");
}

/** Mock the local gateway only; tests never contact Toyota or send real vehicle writes. */
async function mockGateway(
  page,
  {
    authenticated = true,
    operationHandler,
    otpFlow = false,
    operationCatalog = catalog,
  } = {},
) {
  let loggedIn = authenticated;
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    let data;
    let status = 200;
    if (path === "/api/session")
      data = {
        authenticated: loggedIn,
        csrfToken: "test-csrf",
        expiresAt: Date.now() + 3600_000,
        profile: loggedIn
          ? { name: "Test owner", email: "test@example.invalid" }
          : null,
        writesEnabled: false,
        configuration: { ready: true, issues: [] },
      };
    else if (path === "/api/catalog") data = operationCatalog;
    else if (path === "/api/auth/start") {
      if (otpFlow)
        data = {
          complete: false,
          stage: "identify",
          submitLabel: "Send verification code",
          messages: [],
          inputs: [
            {
              name: "channel",
              label: "Sign-in method",
              type: "choice",
              choices: ["Email", "Indian mobile number"],
            },
            {
              name: "identifier",
              label: "Existing Toyota account email or mobile number",
              type: "text",
            },
            {
              name: "existingAccount",
              label: "I am signing in to my existing Toyota account",
              type: "checkbox",
            },
          ],
        };
      else {
        status = 502;
        data = {
          error: {
            code: "UPSTREAM_UNREACHABLE",
            message: "Toyota sign-in host is unreachable.",
          },
        };
      }
    } else if (path === "/api/auth/continue" && otpFlow) {
      const values = route.request().postDataJSON().values;
      if (values.identifier) {
        assert.equal(values.existingAccount, "on");
        data = {
          complete: false,
          stage: "otp",
          submitLabel: "Verify code & sign in",
          messages: ["Toyota accepted the code request."],
          inputs: [
            {
              name: "otp",
              label: "Verification code",
              type: "text",
              inputMode: "numeric",
            },
          ],
        };
      } else if (values.otp !== "123456") {
        status = 400;
        data = {
          error: {
            code: "OTP_INVALID",
            message: "Toyota did not accept that verification code.",
          },
        };
      } else {
        loggedIn = true;
        data = { complete: true, stage: null, messages: [], inputs: [] };
      }
    } else if (path.startsWith("/api/operations/")) {
      const id = path.split("/").pop();
      const input = route.request().postDataJSON();
      if (operationHandler && (await operationHandler({ id, input, route })))
        return;
      if (id === "garage") data = { payload: vehicles };
      else if (id === "vehicle-status")
        data = {
          payload: {
            occurrenceDate: "2026-11-29T00:00:00Z",
            telemetry: {
              fugage: { value: 31, unit: "%" },
              rage: { value: 550, unit: "km" },
              odo: { value: 5178, unit: "km" },
            },
            vehicleStatus: [
              {
                category:
                  input.vin === vehicles[0].vin ? "Hybrid status" : "EV status",
                sections: [
                  {
                    section: "Front door",
                    values: [{ value: "Locked & closed", status: 0 }],
                  },
                ],
              },
            ],
          },
        };
      else if (id === "telemetry")
        data = {
          payload: {
            evParameters: { batteryPercentage: 80 },
            odometer: { value: 900, unit: "km" },
          },
        };
      else data = { payload: [] };
    } else {
      status = 404;
      data = {
        error: { code: "UNMOCKED", message: "Operation is not mocked." },
      };
    }
    await route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(data),
    });
  });
}

try {
  await scenario(
    "a clone without extracted artwork or fonts renders neutral login artwork and fits narrow screens",
    async (page) => {
      await page.route(
        /\/assets\/(?:toyota-logo\.webp|hycross\.webp|ToyotaType-(?:Regular|Bold)\.ttf)(?:\?.*)?$/,
        (route) =>
          route.fulfill({
            status: 404,
            body: "Optional local asset is absent",
          }),
      );
      await mockGateway(page, { authenticated: false });
      await page.goto(base);
      await page.waitForFunction(() => {
        const logo = document.querySelector(".login-header .brand img");
        const vehicle = document.querySelector(".live-connect-art > img");
        return (
          logo?.getAttribute("src") === "/assets/brand-mark.svg" &&
          logo.complete &&
          logo.naturalWidth > 0 &&
          vehicle?.getAttribute("src") === "/assets/vehicle-illustration.svg" &&
          vehicle.complete &&
          vehicle.naturalWidth > 0
        );
      });
      for (const width of [1440, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        await assertConnectArtwork(page);
        assert.equal(
          await page
            .locator("body")
            .evaluate((element) => element.scrollWidth <= innerWidth),
          true,
        );
      }
      assert.equal(
        await page
          .getByRole("heading", { name: "Sign in to Toyota", exact: true })
          .count(),
        1,
      );
      assert.equal(await page.getByRole("navigation").count(), 0);
    },
  );
  await scenario(
    "Find my car uses native status coordinates with an interactive OSM map, source time, responsive bounds and vehicle isolation",
    async (page) => {
      const reads = [];
      const tileReferrers = [];
      page.on("request", (request) => {
        if (request.url().startsWith("https://tile.openstreetmap.org/"))
          tileReferrers.push(request.headers().referer);
      });
      // Exercise the built gateway's restrictive document policy without changing or restarting the live gateway.
      await page.route(
        (url) => url.origin === new URL(base).origin && url.pathname === "/",
        async (route) => {
          const response = await route.fetch();
          await route.fulfill({
            response,
            headers: {
              ...response.headers(),
              "referrer-policy": "same-origin",
            },
          });
        },
      );
      let invalid = false;
      await mockGateway(page, {
        operationHandler: async ({ id, input, route }) => {
          reads.push({ id, ...input });
          if (id === "location") {
            await route.fulfill({
              status: 403,
              json: {
                error: {
                  code: "UPSTREAM_REJECTED",
                  message: "Legacy location must not be used.",
                },
              },
            });
            return true;
          }
          if (id !== "vehicle-status") return false;
          await route.fulfill({
            json: {
              payload: {
                latitude: invalid
                  ? null
                  : input.vin === vehicles[0].vin
                    ? "28.6129"
                    : 0,
                longitude: input.vin === vehicles[0].vin ? "77.2295" : 0,
                address: "Test reported position",
                locationAcquisitionDatetime: "2026-11-28T05:30:00Z",
                occurrenceDate: "2026-11-29T00:00:00Z",
              },
            },
          });
          return true;
        },
      });
      await page.goto(base + "/?map-preview=private-test-value#location");
      const map = page.getByRole("region", {
        name: "Vehicle location map",
        exact: true,
      });
      await map.locator(".vehicle-map-pin").waitFor();
      await map.locator(".leaflet-tile-loaded").first().waitFor();
      assert.ok(tileReferrers.length > 0);
      assert.equal(
        tileReferrers.every(
          (referrer) => referrer === new URL(base).origin + "/",
        ),
        true,
        "Map tiles must receive only the app origin, even under the production document policy",
      );
      const mapLink = page.getByRole("link", {
        name: "Open in OpenStreetMap",
        exact: true,
      });
      assert.equal(
        new URL(await mapLink.getAttribute("href")).searchParams.get("mlat"),
        "28.6129",
      );
      assert.equal(
        new URL(await mapLink.getAttribute("href")).searchParams.get("mlon"),
        "77.2295",
      );
      assert.equal(
        await page
          .getByText("28.612900°, 77.229500°", { exact: true })
          .isVisible(),
        true,
      );
      assert.equal(
        await page
          .locator(
            '.vehicle-location-time time[datetime="2026-11-28T05:30:00Z"]',
          )
          .count(),
        1,
      );
      assert.equal(
        await page
          .locator(
            '.app-subheader summary time[datetime="2026-11-29T00:00:00Z"]',
          )
          .count(),
        1,
      );
      await map.getByRole("button", { name: "Zoom in", exact: true }).click();
      await page.waitForFunction(() =>
        [...document.querySelectorAll(".leaflet-tile-loaded")].some((tile) =>
          tile.src.includes("/17/"),
        ),
      );
      await page.waitForFunction(
        () =>
          !document
            .querySelector(".vehicle-map-canvas")
            .classList.contains("leaflet-zoom-anim"),
      );
      await page
        .getByRole("button", { name: "Recenter on vehicle", exact: true })
        .click();
      await page.waitForFunction(() =>
        [...document.querySelectorAll(".leaflet-tile-loaded")].some((tile) =>
          tile.src.includes("/16/"),
        ),
      );
      for (const width of [1440, 1100, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        if (width <= 760)
          await page.waitForFunction(
            () =>
              document.querySelector(".sidebar").getBoundingClientRect()
                .right <= 1,
          );
        await page.waitForFunction(() => {
          const canvas = document
            .querySelector(".vehicle-map-canvas")
            .getBoundingClientRect();
          const marker = document
            .querySelector(".vehicle-map-pin")
            .getBoundingClientRect();
          return (
            Math.abs(
              marker.left + marker.width / 2 - canvas.left - canvas.width / 2,
            ) <= 2 &&
            Math.abs(
              marker.top + marker.height / 2 - canvas.top - canvas.height / 2,
            ) <= 2
          );
        });
        assert.equal(
          await page
            .locator("body")
            .evaluate((element) => element.scrollWidth <= innerWidth),
          true,
          `Map overflow at ${width}px`,
        );
        assert.equal(
          await map
            .getByRole("link", { name: "OpenStreetMap", exact: true })
            .isVisible(),
          true,
        );
        if (width === 1440 || width === 390)
          await page.screenshot({
            path:
              artifacts +
              `/location-${width === 1440 ? "desktop" : "mobile"}.png`,
            fullPage: false,
          });
      }
      await page.getByLabel("Select vehicle").selectOption(vehicles[1].vin);
      await page.getByText("0.000000°, 0.000000°", { exact: true }).waitFor();
      await map.locator(".vehicle-map-pin").waitFor();
      assert.equal(await map.locator(".vehicle-map-pin").count(), 1);
      assert.equal(
        new URL(await mapLink.getAttribute("href")).searchParams.get("mlat"),
        "0",
      );
      assert.equal(
        await page.getByText("28.612900°, 77.229500°", { exact: true }).count(),
        0,
      );
      invalid = true;
      await page
        .getByRole("button", { name: "Refresh location", exact: true })
        .click();
      await page
        .getByRole("heading", { name: "Location unavailable", exact: true })
        .waitFor();
      assert.equal(await map.count(), 0);
      assert.equal(await mapLink.count(), 0);
      assert.equal(
        reads.some(({ id }) => id === "location"),
        false,
      );
      assert.equal(
        reads.some(
          ({ id }) => catalog.find((operation) => operation.id === id)?.write,
        ),
        false,
      );
      assert.deepEqual([...new Set(reads.map(({ id }) => id))].sort(), [
        "garage",
        "vehicle-status",
      ]);
    },
  );
  await scenario(
    "map tile failures keep reported coordinates and retry only the basemap",
    async (page) => {
      let failTiles = true;
      let statusReads = 0;
      await page.route("https://tile.openstreetmap.org/**", async (route) => {
        if (failTiles)
          await route.fulfill({ status: 503, body: "Map unavailable" });
        else await route.fallback();
      });
      await mockGateway(page, {
        operationHandler: async ({ id, route }) => {
          if (id !== "vehicle-status") return false;
          statusReads += 1;
          await route.fulfill({
            json: {
              payload: {
                latitude: 0,
                longitude: 0,
                occurrenceDate: "2026-11-29T00:00:00Z",
                locationAcquisitionDatetime: "2026-11-29T00:00:00Z",
              },
            },
          });
          return true;
        },
      });
      await page.goto(base + "/#location");
      await page
        .getByRole("alert")
        .filter({ hasText: "Some map tiles could not load" })
        .waitFor();
      assert.equal(
        await page
          .getByText("0.000000°, 0.000000°", { exact: true })
          .isVisible(),
        true,
      );
      assert.equal(
        await page
          .getByRole("link", { name: "Open in OpenStreetMap", exact: true })
          .isVisible(),
        true,
      );
      assert.equal(
        await page.locator(".vehicle-location-time time").count(),
        0,
      );
      const before = statusReads;
      failTiles = false;
      await page
        .getByRole("button", { name: "Retry map", exact: true })
        .click();
      await page.locator(".leaflet-tile-loaded").first().waitFor();
      assert.equal(await page.getByRole("alert").count(), 0);
      assert.equal(await page.locator(".vehicle-map-pin").count(), 1);
      assert.equal(statusReads, before);
    },
  );
  await scenario(
    "one navigation vehicle selector controls every route and remains usable from the mobile menu",
    async (page) => {
      const reads = [];
      await mockGateway(page, {
        operationHandler: async ({ id, input }) => {
          reads.push({ id, ...input });
          return false;
        },
      });
      await page.goto(base + "/#overview");
      const selector = page.getByRole("combobox", {
        name: "Select vehicle",
        exact: true,
      });
      await selector.waitFor();
      assert.equal(await selector.count(), 1);
      assert.equal(
        await page
          .locator(".sidebar")
          .evaluate((element) => element.getBoundingClientRect().width),
        280,
      );
      assert.equal(
        await page
          .locator(".main-shell")
          .evaluate((element) => element.getBoundingClientRect().left),
        280,
      );
      assert.equal(
        await page
          .locator("aside")
          .getByRole("combobox", { name: "Select vehicle", exact: true })
          .count(),
        1,
      );
      assert.equal(
        await page.locator("main select[aria-label='Select vehicle']").count(),
        0,
      );
      await assertVehiclePickerHitArea(page);
      await selector.selectOption(vehicles[1].vin);
      await page
        .getByRole("navigation", { name: "Main navigation", exact: true })
        .getByRole("button", { name: "Vehicle health", exact: true })
        .click();
      assert.equal(await selector.inputValue(), vehicles[1].vin);
      assert.equal(
        await page.locator("#selected-vehicle-registration").innerText(),
        vehicles[1].registrationNumber,
      );
      await page.setViewportSize({ width: 320, height: 844 });
      await page.waitForFunction(
        () =>
          document.querySelector(".sidebar").getBoundingClientRect().right <= 1,
      );
      await page
        .getByRole("button", { name: "Open navigation", exact: true })
        .click();
      await page.waitForFunction(
        () =>
          document.querySelector(".sidebar").getBoundingClientRect().left >= 0,
      );
      await assertVehiclePickerHitArea(page);
      assert.equal(
        await selector.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          return (
            rect.left >= 0 && rect.right <= innerWidth && rect.height >= 44
          );
        }),
        true,
      );
      await selector.focus();
      assert.equal(
        await selector.evaluate(
          (element) => element === document.activeElement,
        ),
        true,
      );
      await selector.selectOption(vehicles[0].vin);
      assert.equal(await selector.count(), 1);
      assert.equal(await selector.inputValue(), vehicles[0].vin);
      assert.equal(
        await page
          .locator(".sidebar")
          .evaluate((element) => element.getBoundingClientRect().width),
        280,
      );
      assert.equal(
        await page
          .locator(".main-shell")
          .evaluate((element) => element.getBoundingClientRect().left),
        0,
      );
      await page.screenshot({
        path: artifacts + "/vehicle-selector-mobile.png",
        fullPage: false,
      });
      await page
        .getByRole("navigation", { name: "Main navigation", exact: true })
        .getByRole("button", { name: "Vehicle health", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Refresh Vehicle Health", exact: true })
        .waitFor();
      assert.equal(
        await page
          .locator("body")
          .evaluate((element) => element.scrollWidth <= innerWidth),
        true,
      );
      assert.equal(
        reads.some(
          (read) =>
            read.id === "vehicle-status" && read.vin === vehicles[0].vin,
        ),
        true,
      );
      assert.equal(
        reads.some(
          (read) =>
            catalog.find((operation) => operation.id === read.id)?.write,
        ),
        false,
      );
    },
  );
  await scenario(
    "shared subheader and native notification/profile popouts preserve live reads, navigation, keyboard focus and mobile bounds",
    async (page) => {
      const notificationReads = [];
      const operations = [];
      await mockGateway(page, {
        operationHandler: async ({ id, input, route }) => {
          operations.push(id);
          if (id !== "notifications") return false;
          notificationReads.push(input);
          await route.fulfill({
            json: {
              payload: [
                {
                  modelDesc: "Test hybrid",
                  notifications: Array.from({ length: 7 }, (_, index) => ({
                    title: `Update ${index + 1}`,
                    message:
                      index === 0
                        ? "<img src=x onerror=alert(1)>"
                        : "Toyota returned this test update.",
                    notificationDate: "2026-11-29T00:00:00Z",
                    isRead: index !== 0,
                  })),
                },
              ],
            },
          });
          return true;
        },
      });
      await page.goto(base + "/#overview");
      await page
        .locator(".app-subheader .header-report-time time")
        .first()
        .waitFor();
      assert.equal(notificationReads.length, 0);
      assert.equal(
        await page.locator(".topbar .header-report-time").count(),
        0,
      );
      assert.equal(await page.locator("footer button").count(), 0);
      const trigger = page
        .getByRole("banner")
        .getByRole("button", { name: "Notifications", exact: true });
      await trigger.click();
      const notifications = page.getByRole("dialog", {
        name: "Notifications",
        exact: true,
      });
      await notifications.getByText("Update 1", { exact: true }).waitFor();
      assert.equal(new URL(page.url()).hash, "#overview");
      assert.deepEqual(notificationReads, [{ vin: null, parameters: {} }]);
      assert.equal(await trigger.getAttribute("aria-expanded"), "true");
      assert.equal(await notifications.locator("li").count(), 5);
      assert.equal(
        await notifications
          .getByText("Showing 5 of 7", { exact: true })
          .isVisible(),
        true,
      );
      assert.equal(
        await notifications
          .getByText("<img src=x onerror=alert(1)>", { exact: true })
          .isVisible(),
        true,
      );
      assert.equal(await notifications.locator("img").count(), 0);
      for (const width of [1440, 1100, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        if (width <= 760)
          await page.waitForFunction(
            () =>
              document.querySelector(".sidebar").getBoundingClientRect()
                .right <= 1,
          );
        const fits = await notifications.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          return (
            rect.left >= 0 &&
            rect.right <= innerWidth &&
            rect.top >= 0 &&
            rect.bottom <= innerHeight &&
            element.scrollWidth <= element.clientWidth
          );
        });
        assert.equal(fits, true, `Notification popout overflow at ${width}px`);
        assert.equal(
          await page
            .getByRole("navigation", { name: "Breadcrumb", exact: true })
            .isVisible(),
          true,
        );
        assert.equal(
          await page.locator(".app-subheader .header-report-time").isVisible(),
          true,
        );
        assert.equal(
          await page
            .locator("body")
            .evaluate((element) => element.scrollWidth <= innerWidth),
          true,
        );
        if (width === 1440 || width === 390)
          await page.screenshot({
            path:
              artifacts +
              `/header-notifications-${width === 1440 ? "desktop" : "mobile"}.png`,
            fullPage: false,
          });
      }
      const profileTrigger = page.getByRole("button", {
        name: "Profile",
        exact: true,
      });
      await profileTrigger.click();
      const profile = page.getByRole("dialog", {
        name: "Your account",
        exact: true,
      });
      await profile.waitFor();
      assert.equal(await notifications.isVisible(), false);
      assert.equal(
        await profile
          .getByText("test@example.invalid", { exact: true })
          .isVisible(),
        true,
      );
      await page.keyboard.press("Escape");
      await profile.waitFor({ state: "hidden" });
      assert.equal(
        await profileTrigger.evaluate(
          (element) => element === document.activeElement,
        ),
        true,
      );
      await profileTrigger.click();
      await page.screenshot({
        path: artifacts + "/header-profile-mobile.png",
        fullPage: false,
      });
      await profile
        .getByRole("button", { name: "Account & settings", exact: true })
        .click();
      await page.waitForURL("**/#settings");
      assert.equal(await page.getByRole("dialog").count(), 0);
      assert.equal(
        await page.locator(".app-subheader [aria-current=page]").innerText(),
        "Settings",
      );
      assert.equal(
        await page
          .locator(".app-subheader .header-report-time time")
          .first()
          .getAttribute("datetime"),
        "2026-11-29T00:00:00Z",
      );
      await page
        .getByRole("banner")
        .getByRole("button", { name: "Notifications", exact: true })
        .click();
      await page
        .getByRole("dialog", { name: "Notifications", exact: true })
        .getByText("Update 1", { exact: true })
        .waitFor();
      await page
        .getByRole("button", { name: "View all notifications", exact: true })
        .click();
      await page.waitForURL("**/#notifications");
      assert.equal(await page.getByRole("dialog").count(), 0);
      await page
        .getByRole("banner")
        .getByRole("button", { name: "Notifications", exact: true })
        .click();
      await page
        .getByRole("dialog", { name: "Notifications", exact: true })
        .getByText("Update 1", { exact: true })
        .waitFor();
      await page
        .getByRole("button", { name: "View all notifications", exact: true })
        .click();
      await page
        .getByRole("dialog", { name: "Notifications", exact: true })
        .waitFor({ state: "hidden" });
      await page.getByRole("button", { name: "Profile", exact: true }).click();
      await page.locator(".page-footer > span").click();
      assert.equal(await page.getByRole("dialog").count(), 0);
      await page.getByRole("button", { name: "Profile", exact: true }).click();
      await page
        .getByRole("dialog", { name: "Your account", exact: true })
        .getByRole("button", { name: "Sign out", exact: true })
        .click();
      await page
        .getByRole("heading", { name: "Sign in to Toyota", exact: true })
        .waitFor();
      assert.equal(await page.locator(".app-header").count(), 0);
      assert.equal(
        await page.getByText("test@example.invalid", { exact: true }).count(),
        0,
      );
      assert.equal(
        operations.some(
          (id) => catalog.find((operation) => operation.id === id)?.write,
        ),
        false,
      );
    },
  );
  await scenario(
    "notification popout retries transient failures to an honest empty state without marking notifications read",
    async (page) => {
      const reads = [];
      await mockGateway(page, {
        operationHandler: async ({ id, input, route }) => {
          if (id !== "notifications") return false;
          reads.push(input);
          await route.fulfill(
            reads.length === 1
              ? {
                  status: 503,
                  json: {
                    error: {
                      code: "UPSTREAM_UNAVAILABLE",
                      message:
                        "Toyota notifications are temporarily unavailable.",
                    },
                  },
                }
              : { json: { payload: [] } },
          );
          return true;
        },
      });
      await page.goto(base + "/#trips");
      await page
        .getByRole("banner")
        .getByRole("button", { name: "Notifications", exact: true })
        .click();
      const panel = page.getByRole("dialog", {
        name: "Notifications",
        exact: true,
      });
      await panel.getByRole("alert").waitFor();
      assert.equal(
        await panel
          .getByRole("heading", { name: "No notifications", exact: true })
          .count(),
        0,
      );
      await panel.getByRole("button", { name: "Retry", exact: true }).click();
      await panel
        .getByRole("heading", { name: "No notifications", exact: true })
        .waitFor();
      assert.deepEqual(
        reads,
        Array.from({ length: 2 }, () => ({ vin: null, parameters: {} })),
      );
      assert.equal(
        await page
          .getByRole("heading", { name: "Sign in to Toyota", exact: true })
          .count(),
        0,
      );
      await panel
        .getByRole("button", { name: "Close notifications", exact: true })
        .click();
      await panel.waitFor({ state: "hidden" });
    },
  );
  await scenario(
    "historical Trips retains its native summary, all older records, and exact parameter-free reads",
    async (page) => {
      let mode = "empty";
      const reads = [];
      await mockGateway(page, {
        operationHandler: async ({ id, input, route }) => {
          if (id === "garage") {
            await route.fulfill({
              json: {
                payload: [
                  { ...vehicles[0], features: { trips: 0, tripsLite: 0 } },
                ],
              },
            });
            return true;
          }
          reads.push({ id, ...input });
          if (id !== "ev-trips") return false;
          const trips =
            mode === "older"
              ? Array.from({ length: 120 }, (_, index) => ({
                  tripId: `TEST-HISTORICAL-${index}`,
                  ...(index === 0 ? { startDate: "2020-01-01" } : {}),
                  distanceDriven: 0,
                  drivingTimeInMinutes: 0,
                  fuelEconomy: 0,
                }))
              : [];
          await route.fulfill({
            json: {
              payload:
                mode === "unknown"
                  ? { items: [] }
                  : {
                      tripSummary:
                        mode === "older"
                          ? { distanceDriven: 0, drivingTimeInMinutes: 0 }
                          : { distanceDriven: 30, drivingTimeInMinutes: 90 },
                      trips,
                    },
            },
          });
          return true;
        },
      });
      await page.goto(base + "/#trips");
      await page
        .getByRole("heading", { name: "No trips available", exact: true })
        .waitFor();
      const summary = page.getByRole("region", {
        name: "Trip summary",
        exact: true,
      });
      assert.equal(
        await summary.getByText("30 km", { exact: true }).isVisible(),
        true,
      );
      assert.equal(
        await summary.getByText("1.5 h", { exact: true }).isVisible(),
        true,
      );
      assert.equal(
        await summary.getByText("20 km/h", { exact: true }).isVisible(),
        true,
      );
      assert.equal(
        await page.getByText("Last 30 days", { exact: true }).count(),
        0,
      );
      assert.equal(await page.locator('input[type="date"]').count(), 0);
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        if (width <= 760)
          await page.waitForFunction(
            () =>
              document.querySelector(".sidebar").getBoundingClientRect()
                .right <= 1,
          );
        assert.equal(
          await page
            .locator("body")
            .evaluate((element) => element.scrollWidth <= innerWidth),
          true,
        );
        if (width !== 320)
          await page.screenshot({
            path:
              artifacts +
              `/trips-summary-${width === 1440 ? "desktop" : "mobile"}.png`,
            fullPage: false,
          });
      }
      mode = "older";
      await page
        .getByRole("button", { name: "Refresh Trips", exact: true })
        .click();
      await page
        .getByRole("heading", { name: "2020-01-01", exact: true })
        .waitFor();
      assert.equal(await page.locator(".live-trip-list > .card").count(), 120);
      assert.equal(
        await page
          .getByRole("heading", { name: "Trip 120", exact: true })
          .count(),
        1,
      );
      assert.equal(
        await summary.getByText("0 km", { exact: true }).isVisible(),
        true,
      );
      assert.equal(
        await summary.getByText("0 h", { exact: true }).isVisible(),
        true,
      );
      assert.equal(
        await summary.getByText("0 km/h", { exact: true }).isVisible(),
        true,
      );
      assert.equal(
        await page
          .locator(".live-trip-list > .card")
          .first()
          .getByText("0 kmpl", { exact: true })
          .isVisible(),
        true,
      );
      mode = "unknown";
      await page
        .getByRole("button", { name: "Refresh Trips", exact: true })
        .click();
      await page
        .getByRole("alert")
        .filter({ hasText: "recognized trip history" })
        .waitFor();
      assert.equal(
        await page
          .getByRole("heading", { name: "No trips available", exact: true })
          .count(),
        0,
      );
      assert.equal(
        await page.getByText("Response details", { exact: true }).isVisible(),
        true,
      );
      assert.deepEqual(
        reads.map(({ id, vin, parameters }) => ({ id, vin, parameters })),
        Array.from({ length: 3 }, () => ({
          id: "ev-trips",
          vin: vehicles[0].vin,
          parameters: {},
        })),
      );
    },
  );
  await scenario(
    "null driving data loads v4 Trips for a hybrid even with zero or unknown trip flags",
    async (page) => {
      const reads = [];
      await mockGateway(page, {
        operationHandler: async ({ id, input, route }) => {
          reads.push({ id, vin: input.vin });
          if (id === "ev-trips") {
            await route.fulfill({
              json: {
                payload: {
                  trips: [
                    {
                      tripId: "TEST-V4",
                      startDateTime:
                        input.vin === vehicles[0].vin
                          ? "2026-11-28T08:30:00Z"
                          : "2026-11-29T08:30:00Z",
                      distanceDriven: 5,
                      drivingTimeInMinutes: 10,
                      energyConsumed: 0,
                    },
                  ],
                },
              },
            });
            return true;
          }
          if (id !== "garage") return false;
          await route.fulfill({
            json: {
              payload: [
                { ...vehicles[0], features: { trips: 0, tripsLite: 0 } },
                { ...vehicles[1], features: { trips: "1", tripsLite: true } },
              ],
            },
          });
          return true;
        },
      });
      await page.goto(base + "/#trips");
      await page
        .getByRole("heading", {
          name: "2026-11-28T08:30:00Z",
          exact: true,
        })
        .waitFor();
      assert.deepEqual(
        reads.filter(({ id }) => id !== "garage"),
        [{ id: "ev-trips", vin: vehicles[0].vin }],
      );
      assert.equal(await page.getByRole("alert").count(), 0);
      assert.equal(
        await page
          .getByRole("button", { name: "Refresh Trips", exact: true })
          .isEnabled(),
        true,
      );
      await page.getByLabel("Select vehicle").selectOption(vehicles[1].vin);
      await page
        .getByRole("heading", {
          name: "2026-11-29T08:30:00Z",
          exact: true,
        })
        .waitFor();
      await page.waitForLoadState("networkidle");
      assert.deepEqual(
        reads.filter(({ id }) => id !== "garage"),
        [
          { id: "ev-trips", vin: vehicles[0].vin },
          { id: "ev-trips", vin: vehicles[1].vin },
        ],
      );
      assert.equal(
        await page
          .getByRole("banner")
          .getByText("Read-only", { exact: true })
          .isVisible(),
        true,
      );
    },
  );
  await scenario(
    "enabled full and lite Trips retain native values and isolate their read operations when switching vehicles",
    async (page) => {
      const reads = [];
      await mockGateway(page, {
        operationHandler: async ({ id, input, route }) => {
          reads.push({ id, vin: input.vin });
          if (id === "driver-score") {
            await route.fulfill({
              json: { payload: { score: 0, displayDriverScore: true } },
            });
            return true;
          }
          if (id === "trips") {
            await route.fulfill({
              json: {
                payload: [
                  {
                    tripId: "TEST-TRIP-FULL",
                    startDate: "2026-11-28",
                    startTime: "08:30",
                    distanceDriven: { value: 0, unit: "mi" },
                    drivingTimeInMinutes: 0,
                    tripScore: 0,
                  },
                ],
              },
            });
            return true;
          }
          if (id === "ev-trips") {
            await route.fulfill({
              json: {
                payload: {
                  trips: [
                    {
                      tripId: "TEST-TRIP-LITE",
                      startDateTime: "2026-11-29T08:30:00Z",
                      distanceDriven: 12.5,
                      drivingTimeInMinutes: 20,
                      energyConsumed: 0,
                    },
                  ],
                },
              },
            });
            return true;
          }
          return false;
        },
      });
      await page.goto(base + "/#trips");
      await page
        .getByRole("heading", { name: "2026-11-28", exact: true })
        .waitFor();
      await page.waitForLoadState("networkidle");
      assert.equal(
        await page
          .locator(".live-trip-list .metric")
          .filter({ hasText: "Distance" })
          .locator("strong")
          .textContent(),
        "0 mi",
      );
      assert.equal(
        await page
          .locator(".live-trip-list .metric")
          .filter({ hasText: "Duration" })
          .locator("strong")
          .textContent(),
        "0 min",
      );
      assert.equal(
        await page
          .locator(".live-trip-list")
          .getByText("0 / 100", { exact: true })
          .isVisible(),
        true,
      );
      assert.deepEqual(
        reads.filter(({ id }) => id !== "garage"),
        [
          { id: "driver-score", vin: vehicles[0].vin },
          { id: "trips", vin: vehicles[0].vin },
        ],
      );
      await page.getByLabel("Select vehicle").selectOption(vehicles[1].vin);
      await page
        .getByRole("heading", { name: "2026-11-29T08:30:00Z", exact: true })
        .waitFor();
      assert.equal(
        await page
          .getByRole("heading", { name: "2026-11-28", exact: true })
          .count(),
        0,
      );
      assert.equal(
        await page
          .locator(".live-trip-list")
          .getByText("12.5 km", { exact: true })
          .isVisible(),
        true,
      );
      assert.equal(
        await page
          .locator(".live-trip-list")
          .getByText("0 kWh", { exact: true })
          .isVisible(),
        true,
      );
      assert.deepEqual(
        reads.filter(({ id }) => id !== "garage"),
        [
          { id: "driver-score", vin: vehicles[0].vin },
          { id: "trips", vin: vehicles[0].vin },
          { id: "ev-trips", vin: vehicles[1].vin },
        ],
      );
      await page.setViewportSize({ width: 320, height: 900 });
      assert.equal(
        await page
          .locator("body")
          .evaluate((element) => element.scrollWidth <= innerWidth),
        true,
      );
    },
  );
  await scenario(
    "absent or failed driving summaries use v4 and an explicit summary retry can select v3",
    async (page) => {
      let summary = "error";
      const reads = [];
      await mockGateway(page, {
        operationHandler: async ({ id, route }) => {
          if (["driver-score", "trips", "ev-trips"].includes(id))
            reads.push(id);
          if (id !== "driver-score") return false;
          await route.fulfill(
            summary === "error"
              ? {
                  status: 503,
                  json: {
                    error: {
                      code: "UPSTREAM_UNAVAILABLE",
                      message: "Driving summary temporarily unavailable.",
                    },
                  },
                }
              : {
                  json: { payload: summary === "empty" ? null : { score: 0 } },
                },
          );
          return true;
        },
      });
      await page.goto(base + "/#trips");
      await page
        .getByRole("heading", { name: "No trips available", exact: true })
        .waitFor();
      await page
        .getByRole("alert")
        .filter({ hasText: "Driving summary temporarily unavailable" })
        .waitFor();
      assert.deepEqual(reads, ["driver-score", "ev-trips"]);
      summary = "present";
      const legacyRead = page.waitForRequest((request) =>
        request.url().endsWith("/api/operations/trips"),
      );
      await page.getByRole("button", { name: "Retry", exact: true }).click();
      await legacyRead;
      await page.waitForLoadState("networkidle");
      assert.deepEqual(reads, [
        "driver-score",
        "ev-trips",
        "driver-score",
        "trips",
      ]);
      summary = "empty";
      await page.reload();
      await page
        .getByRole("heading", { name: "No trips available", exact: true })
        .waitFor();
      assert.deepEqual(reads.slice(-2), ["driver-score", "ev-trips"]);
      assert.equal(await page.getByRole("alert").count(), 0);
    },
  );
  await scenario(
    "a late old-vehicle driving summary cannot switch the selected vehicle to legacy Trips",
    async (page) => {
      let release;
      const pending = new Promise((resolve) => {
        release = resolve;
      });
      const reads = [];
      await mockGateway(page, {
        operationHandler: async ({ id, input, route }) => {
          reads.push({ id, vin: input.vin });
          if (id !== "driver-score") return false;
          await pending;
          await route
            .fulfill({ json: { payload: { score: 80 } } })
            .catch(() => {});
          return true;
        },
      });
      try {
        const started = page.waitForRequest((request) =>
          request.url().endsWith("/api/operations/driver-score"),
        );
        await page.goto(base + "/#trips");
        await started;
        await page.getByLabel("Select vehicle").selectOption(vehicles[1].vin);
        await page
          .getByRole("heading", { name: "No trips available", exact: true })
          .waitFor();
        release();
        await page.waitForLoadState("networkidle");
        assert.deepEqual(
          reads.filter(({ id }) => id !== "garage"),
          [
            { id: "driver-score", vin: vehicles[0].vin },
            { id: "ev-trips", vin: vehicles[1].vin },
          ],
        );
      } finally {
        release();
      }
    },
  );
  await scenario(
    "Overview and Health keep initial and refresh loading inside compact value slots",
    async (page) => {
      let release = () => {};
      let pending = Promise.resolve();
      let empty = false;
      const reads = [];
      await mockGateway(page, {
        operationHandler: async ({ id, route }) => {
          reads.push(id);
          if (!["vehicle-status", "telemetry"].includes(id)) return false;
          await pending;
          await route.fulfill({
            json: {
              payload: empty
                ? {}
                : id === "vehicle-status"
                  ? {
                      telemetry: {
                        fugage: { value: 0, unit: "%" },
                        rage: { value: 0, unit: "km" },
                        odo: { value: 0, unit: "km" },
                      },
                    }
                  : { odometer: { value: 0, unit: "km" } },
            },
          });
          return true;
        },
      });
      try {
        for (const route of ["overview", "health"]) {
          const selector =
            route === "overview" ? ".overview-metric" : ".health-reading";
          empty = false;
          pending = new Promise((resolve) => {
            release = resolve;
          });
          await page.goto(base + "/#" + route);
          await page.locator(`${selector}[aria-busy="true"]`).nth(2).waitFor();
          for (const width of [1440, 390, 320]) {
            await page.setViewportSize({ width, height: 900 });
            if (width <= 760)
              await page.waitForFunction(
                () =>
                  document.querySelector(".sidebar").getBoundingClientRect()
                    .right <= 1,
              );
            await assertCompactReadings(page, selector, width);
            assert.equal(
              await page
                .locator(`${selector} .reading-placeholder[role="status"]`)
                .count(),
              3,
            );
            assert.equal(await page.locator(`${selector} > p`).count(), 0);
            assert.equal(
              await page
                .getByRole("region", { name: "Vehicle readings", exact: true })
                .locator(".overview-loading, .health-loading")
                .count(),
              0,
            );
            if (width !== 320)
              await page
                .getByRole("region", { name: "Vehicle readings", exact: true })
                .screenshot({
                  path:
                    artifacts +
                    `/${route}-readings-loading-${width === 1440 ? "desktop" : "mobile"}.png`,
                });
          }
          release();
          await page
            .getByRole("article", { name: "Odometer", exact: true })
            .getByText("0", { exact: true })
            .waitFor();
          await page.waitForLoadState("networkidle");
          assert.deepEqual(
            await page.locator(`${selector} strong`).allTextContents(),
            ["0", "0", "0"],
          );
          assert.equal(
            await page.locator(`${selector} .reading-placeholder`).count(),
            0,
          );
          assert.equal(await page.locator(`${selector} > p`).count(), 0);
          assert.equal(
            await page.locator(`${selector}[aria-busy="true"]`).count(),
            0,
          );

          empty = true;
          pending = new Promise((resolve) => {
            release = resolve;
          });
          await page
            .getByRole("button", {
              name:
                route === "overview"
                  ? "Refresh live vehicle reads"
                  : "Refresh Vehicle Health",
              exact: true,
            })
            .click();
          await page.locator(`${selector}[aria-busy="true"]`).nth(2).waitFor();
          await assertCompactReadings(page, selector, 320);
          assert.equal(
            await page.locator(`${selector} .reading-placeholder`).count(),
            3,
          );
          assert.equal(await page.locator(`${selector} > p`).count(), 0);
          release();
          await page
            .locator(selector)
            .getByText("Not available", { exact: true })
            .nth(2)
            .waitFor();
          assert.equal(
            await page.locator(`${selector} .reading-placeholder`).count(),
            0,
          );
          assert.equal(
            await page.locator(`${selector}[aria-busy="true"]`).count(),
            0,
          );
          await page.waitForLoadState("networkidle");
        }
        assert.ok(
          reads.every(
            (id) => catalog.find((entry) => entry.id === id)?.write === false,
          ),
        );
      } finally {
        release();
      }
    },
  );
  await scenario(
    "one header report time survives navigation, isolates vehicles, and startup reads dispatch once without cancelled duplicates",
    async (page) => {
      const dispatched = [];
      const cancelled = [];
      const firstTime = "2026-11-27T06:52:48Z";
      const secondTime = "2026-11-28T08:00:00Z";
      let releaseSecond;
      const secondReady = new Promise((resolve) => {
        releaseSecond = resolve;
      });
      page.on("request", (request) => {
        const url = new URL(request.url());
        if (url.pathname.startsWith("/api/")) dispatched.push(url.pathname);
      });
      page.on("requestfailed", (request) => {
        if (new URL(request.url()).pathname.startsWith("/api/"))
          cancelled.push(request.url());
      });
      await mockGateway(page, {
        operationHandler: async ({ id, input, route }) => {
          if (id === "health-report") {
            await route.fulfill({
              json: {
                payload: {
                  vehicleStatus: { recordedDateTime: secondTime },
                  metadata: { createdAt: secondTime },
                },
              },
            });
            return true;
          }
          if (!["vehicle-status", "telemetry"].includes(id)) return false;
          const second = input.vin === vehicles[1].vin;
          if (second) await secondReady;
          const time = second ? secondTime : firstTime;
          await route.fulfill({
            json: {
              payload:
                id === "vehicle-status"
                  ? {
                      occurrenceDate: time,
                      telemetry: {
                        odo: { value: 111, unit: "km" },
                        fugage: { value: 31, unit: "%" },
                        rage: { value: 55, unit: "km" },
                      },
                      vehicleStatus: [],
                    }
                  : {
                      lastTimestamp: time,
                      odometer: { value: 111, unit: "km" },
                      evParameters: { batteryPercentage: 80 },
                    },
            },
          });
          return true;
        },
      });
      try {
        await page.goto(base + "/#overview");
        const header = page.getByRole("banner");
        await header.locator(`summary time[datetime="${firstTime}"]`).waitFor();
        await page
          .getByRole("heading", {
            name: "No appointments",
            exact: true,
          })
          .waitFor();
        await page.getByText("No preferred dealer", { exact: true }).waitFor();
        assert.deepEqual(
          dispatched.sort(),
          [
            "/api/session",
            "/api/catalog",
            ...[
              "garage",
              "vehicle-status",
              "telemetry",
              "preferred-dealer",
              "appointments",
            ].map((id) => "/api/operations/" + id),
          ].sort(),
        );
        assert.deepEqual(cancelled, []);
        assert.equal(
          await page.locator(`time[datetime="${firstTime}"]:visible`).count(),
          1,
        );
        assert.equal(await page.locator(".overview-metrics time").count(), 0);
        assert.equal(
          await page
            .locator(".overview-metrics")
            .getByText(/Vehicle status|Telemetry/, { exact: true })
            .count(),
          0,
        );
        assert.equal(
          await page
            .getByText(/Refreshing retrieves|Source: Toyota|Returned by Toyota/)
            .count(),
          0,
        );
        await header.locator("summary").press("Enter");
        await header
          .getByText("Vehicle status and telemetry share this report time.", {
            exact: true,
          })
          .waitFor();
        await header.locator("summary").press("Enter");
        await page.getByLabel("Select vehicle").selectOption(vehicles[1].vin);
        await header
          .locator("summary")
          .getByText("Reading report time…", { exact: true })
          .waitFor();
        assert.equal(
          await header.locator(`time[datetime="${firstTime}"]`).count(),
          0,
        );
        releaseSecond();
        await header
          .locator(`summary time[datetime="${secondTime}"]`)
          .waitFor();
        await page
          .getByRole("navigation")
          .getByRole("button", { name: "Vehicle health", exact: true })
          .click();
        await page
          .getByRole("button", { name: "Refresh Vehicle Health", exact: true })
          .waitFor();
        // Wait for Health's own read, rather than the previous route's retained header metadata.
        await page
          .getByRole("article", { name: "Odometer", exact: true })
          .getByText("111", { exact: true })
          .waitFor();
        await header
          .locator(`summary time[datetime="${secondTime}"]`)
          .waitFor();
        assert.equal(
          await page
            .locator(".health-reading-grid time, .health-status-card time")
            .count(),
          0,
        );
        assert.equal(
          await page.locator(`time[datetime="${secondTime}"]:visible`).count(),
          1,
        );
        assert.equal(
          await page
            .locator(".health-reading-grid")
            .getByText(/Vehicle status|Telemetry/, { exact: true })
            .count(),
          0,
        );
        await page
          .getByRole("navigation")
          .getByRole("button", { name: "Trips & insights", exact: true })
          .click();
        await header
          .locator(`summary time[datetime="${secondTime}"]`)
          .waitFor();
        assert.equal(
          await page.getByLabel("Select vehicle").inputValue(),
          vehicles[1].vin,
        );
      } finally {
        releaseSecond();
      }
    },
  );
  await scenario(
    "Telemetry popup presents its own readings and units, fits mobile, and refreshes through failure with focus restored",
    async (page) => {
      const reads = [];
      let failing = false;
      await mockGateway(page, {
        operationHandler: async ({ id, route }) => {
          reads.push(id);
          if (id !== "telemetry") return false;
          await route.fulfill(
            failing
              ? {
                  status: 502,
                  json: {
                    error: {
                      code: "UPSTREAM_ERROR",
                      message: "Telemetry read failed.",
                    },
                  },
                }
              : {
                  json: {
                    payload: {
                      lastTimestamp: "2026-11-26T08:00:00Z",
                      odometer: { value: 1234, unit: "mi" },
                      fuelLevel: 0,
                      distanceToEmpty: { value: 22, unit: "mi" },
                      overallEfficiency: { value: 4.2, unit: "L/100km" },
                      displayNextService: false,
                      displayDistanceToEmpty: true,
                      vehicleLocation: { latitude: 0, longitude: 0 },
                      extraTelemetry: "TELEMETRY-DETAIL-ONLY",
                      accessToken: "not-for-display",
                    },
                  },
                },
          );
          return true;
        },
      });
      await page.goto(base + "/#health");
      const opener = page.getByRole("button", {
        name: "Telemetry details",
        exact: true,
      });
      await opener.click();
      const dialog = page.getByRole("dialog", {
        name: "Telemetry details",
        exact: true,
      });
      await dialog
        .getByRole("article", { name: "Odometer", exact: true })
        .getByText("1,234", { exact: true })
        .waitFor();
      await dialog
        .getByRole("article", { name: "Fuel level", exact: true })
        .getByText("0", { exact: true })
        .waitFor();
      assert.equal(
        await dialog
          .locator(".health-detail-source time")
          .getAttribute("datetime"),
        "2026-11-26T08:00:00Z",
      );
      assert.equal(
        await dialog
          .getByRole("article", { name: "Odometer", exact: true })
          .getByText("mi", { exact: true })
          .count(),
        1,
      );
      assert.equal(await dialog.getByText("5,178", { exact: true }).count(), 0);
      assert.equal(
        await dialog
          .getByText("TELEMETRY-DETAIL-ONLY", { exact: true })
          .isVisible(),
        false,
      );
      for (const [width, height] of [
        [1440, 900],
        [390, 844],
        [320, 568],
      ]) {
        await page.setViewportSize({ width, height });
        await page.evaluate(
          () =>
            new Promise((resolve) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => resolve()),
              ),
            ),
        );
        const bounds = await dialog.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          return {
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom,
            viewportWidth: innerWidth,
            viewportHeight: innerHeight,
            overflow: element.scrollWidth > element.clientWidth,
          };
        });
        assert.equal(
          bounds.left >= 0 &&
            bounds.right <= bounds.viewportWidth &&
            bounds.top >= 0 &&
            bounds.bottom <= bounds.viewportHeight + 1 &&
            !bounds.overflow,
          true,
          `Telemetry dialog bounds at ${width}px`,
        );
        if (width !== 320)
          await page.screenshot({
            path:
              artifacts +
              (width === 1440
                ? "/telemetry-dialog-desktop.png"
                : "/telemetry-dialog-mobile.png"),
          });
      }
      await dialog.locator(".health-detail-location > summary").click();
      assert.deepEqual(
        await dialog.locator(".health-detail-location dd").allTextContents(),
        ["0", "0"],
      );
      await dialog.locator(".health-detail-source-fields > summary").click();
      await dialog
        .getByText("TELEMETRY-DETAIL-ONLY", { exact: true })
        .waitFor();
      assert.equal(
        await dialog.getByText("not-for-display", { exact: true }).count(),
        0,
      );
      for (let index = 0; index < 8; index++) {
        await page.keyboard.press("Tab");
        const focus = await dialog.evaluate((element) => ({
          contained: element.contains(document.activeElement),
          documentFocused: document.hasFocus(),
          tag: document.activeElement?.tagName,
          label: document.activeElement?.getAttribute("aria-label"),
          open: element.open,
          modal: element.matches(":modal"),
        }));
        // Browser-toolbar focus is allowed; page controls behind the modal must stay unfocused.
        assert.equal(
          focus.contained || !focus.documentFocused,
          true,
          JSON.stringify({ index, ...focus }),
        );
        assert.equal(focus.modal, true);
      }
      const closeBounds = await dialog
        .getByRole("button", { name: "Close dialog", exact: true })
        .evaluate((element) => {
          const rect = element.getBoundingClientRect();
          return rect.top >= 0 && rect.bottom <= innerHeight;
        });
      assert.equal(closeBounds, true);
      failing = true;
      const before = reads.length;
      await dialog
        .getByRole("button", { name: "Refresh", exact: true })
        .click();
      await dialog
        .getByRole("button", { name: "Retry telemetry details", exact: true })
        .waitFor();
      assert.deepEqual(reads.slice(before), ["telemetry"]);
      failing = false;
      await dialog
        .getByRole("button", { name: "Retry telemetry details", exact: true })
        .click();
      await dialog
        .getByRole("article", { name: "Odometer", exact: true })
        .getByText("1,234", { exact: true })
        .waitFor();
      await page.keyboard.press("Escape");
      await page.waitForFunction(() =>
        document.activeElement?.textContent?.includes("Telemetry details"),
      );
      assert.equal(
        reads.every(
          (id) => catalog.find((entry) => entry.id === id)?.write === false,
        ),
        true,
      );
    },
  );
  await scenario(
    "Full health report popup groups report data, preserves all fields, scrolls on mobile and refreshes only the report",
    async (page) => {
      const reads = [];
      await mockGateway(page, {
        operationHandler: async ({ id, route }) => {
          reads.push(id);
          if (id !== "health-report") return false;
          await route.fulfill({
            json: {
              payload: {
                maintenanceStatus: {
                  lastServiceDate: "2026-09-01T06:00:00Z",
                  lastServiceOdometer: "4400 KM",
                  lastPMServiceDone: "5000 KM",
                  nextPMService: "10000 KM/12 Months",
                  servicePitches: [
                    { value: "DETAIL-PITCH", unit: "KM", operationCode: 7 },
                  ],
                },
                vehicleStatus: {
                  recordedDateTime: "2026-11-25T08:00:00Z",
                  fuelLevel: { value: "0", unit: "%" },
                  distanceDriven: { value: "4400", unit: "KM" },
                  distanceToEmpty: { value: "20", unit: "KM" },
                },
                currentVehicleAlerts: [{ description: "Returned test alert" }],
                serviceCampaigns: [],
                marketingCampaigns: null,
                metadata: {
                  createdAt: "2026-11-27T09:00:00Z",
                  modelName: "Test Toyota",
                  colorDescription: "Test colour",
                  disclaimerNote: "Report source note. ".repeat(25),
                },
                reportMarker: "REPORT-DETAIL-MARKER",
              },
            },
          });
          return true;
        },
      });
      await page.goto(base + "/#health");
      const opener = page.getByRole("button", {
        name: "View full health report",
        exact: true,
      });
      await opener.click();
      const dialog = page.getByRole("dialog", {
        name: "Health report",
        exact: true,
      });
      await dialog
        .getByRole("heading", { name: "Maintenance & service", exact: true })
        .waitFor();
      await dialog
        .getByRole("heading", { name: "Report readings", exact: true })
        .waitFor();
      await dialog
        .getByRole("region", { name: "Maintenance & service", exact: true })
        .getByText("10000 KM/12 Months", { exact: true })
        .waitFor();
      await dialog
        .getByRole("region", { name: "Vehicle alerts", exact: true })
        .getByText("Returned test alert", { exact: true })
        .waitFor();
      assert.equal(
        await dialog
          .locator(".health-detail-source time")
          .getAttribute("datetime"),
        "2026-11-25T08:00:00Z",
      );
      assert.equal(
        await dialog.locator('time[datetime="2026-11-27T09:00:00Z"]').count(),
        1,
      );
      await dialog
        .getByRole("article", { name: "Fuel level", exact: true })
        .getByText("0", { exact: true })
        .waitFor();
      assert.equal(
        await dialog
          .getByText("REPORT-DETAIL-MARKER", { exact: true })
          .isVisible(),
        false,
      );
      for (const [width, height] of [
        [1440, 900],
        [390, 844],
        [320, 568],
      ]) {
        await page.setViewportSize({ width, height });
        await page.evaluate(
          () =>
            new Promise((resolve) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => resolve()),
              ),
            ),
        );
        assert.equal(
          await dialog.evaluate((element) => {
            const rect = element.getBoundingClientRect();
            return (
              rect.left >= 0 &&
              rect.right <= innerWidth &&
              rect.top >= 0 &&
              rect.bottom <= innerHeight + 1 &&
              element.scrollWidth <= element.clientWidth
            );
          }),
          true,
          `Report dialog bounds at ${width}px`,
        );
        if (width !== 320)
          await page.screenshot({
            path:
              artifacts +
              (width === 1440
                ? "/health-report-dialog-desktop.png"
                : "/health-report-dialog-mobile.png"),
          });
      }
      await dialog.locator(".health-detail-source-fields > summary").click();
      await dialog.getByText("REPORT-DETAIL-MARKER", { exact: true }).waitFor();
      assert.equal(
        await dialog
          .getByRole("button", { name: "Close dialog", exact: true })
          .evaluate((element) => {
            const rect = element.getBoundingClientRect();
            return rect.top >= 0 && rect.bottom <= innerHeight;
          }),
        true,
      );
      const before = reads.length;
      await dialog
        .getByRole("button", { name: "Refresh", exact: true })
        .click();
      await dialog
        .getByRole("heading", { name: "Maintenance & service", exact: true })
        .waitFor();
      assert.deepEqual(reads.slice(before), ["health-report"]);
      await page.keyboard.press("Escape");
      await page.waitForFunction(() =>
        document.activeElement?.textContent?.includes(
          "View full health report",
        ),
      );
      assert.equal(
        reads.every(
          (id) => catalog.find((entry) => entry.id === id)?.write === false,
        ),
        true,
      );
    },
  );
  await scenario(
    "Vehicle Health preserves report provenance, read-only tabs, full details, keyboard focus and responsive layouts",
    async (page) => {
      const reads = [];
      await mockGateway(page, {
        operationHandler: async ({ id, input, route }) => {
          reads.push({ id, vin: input.vin });
          if (id === "vehicle-status") {
            await route.fulfill({
              json: {
                payload: {
                  occurrenceDate: "2026-11-27T06:00:00Z",
                  telemetry: {
                    fugage: { value: 42, unit: "%" },
                    rage: { value: 480, unit: "km" },
                    odo: { value: 4850, unit: "km" },
                  },
                  vehicleStatus: [
                    {
                      category: "Driver side",
                      sections: [
                        {
                          section: "Front door",
                          values: [{ value: "Locked & closed" }],
                        },
                        {
                          section: "Rear door",
                          values: [{ value: "Locked & closed" }],
                        },
                      ],
                    },
                    {
                      category: "Passenger side",
                      sections: [
                        {
                          section: "Front door",
                          values: [{ value: "Locked & closed" }],
                        },
                        {
                          section: "Rear door",
                          values: [{ value: "Locked & closed" }],
                        },
                      ],
                    },
                    {
                      category: "Other",
                      sections: [
                        {
                          section: "Trunk",
                          values: [{ value: "Locked & closed" }],
                        },
                        { section: "Headlights", values: [{ value: "Off" }] },
                        {
                          section: "Hidden field",
                          isHidden: true,
                          values: [{ value: "Hidden health status" }],
                        },
                      ],
                    },
                  ],
                },
              },
            });
            return true;
          }
          if (id === "health-report") {
            await route.fulfill({
              json: {
                payload: {
                  maintenanceStatus: {
                    lastServiceDate: "2026-09-01T06:00:00Z",
                    lastServiceOdometer: "4400 KM",
                    lastPMServiceDone: "5000 KM",
                    nextPMService: "10000 KM/12 Months",
                  },
                  currentVehicleAlerts: [],
                  serviceCampaigns: [],
                  vehicleStatus: { recordedDateTime: "2026-11-25T08:00:00Z" },
                  metadata: { createdAt: "2026-11-27T09:00:00Z" },
                  reportMarker: "REPORT-DETAIL-ONLY",
                },
              },
            });
            return true;
          }
          if (id === "health-status") {
            await route.fulfill({
              json: { payload: { warning: [], vin: "TESTVIN" } },
            });
            return true;
          }
          return false;
        },
      });
      await page.goto(base + "/#health");
      await page.getByText("10000 KM/12 Months", { exact: true }).waitFor();
      await page
        .getByRole("article", { name: "Odometer", exact: true })
        .getByText("4,850", { exact: true })
        .waitFor();
      assert.equal(
        await page
          .getByRole("banner")
          .locator(".header-report-time > summary time")
          .getAttribute("datetime"),
        "2026-11-27T06:00:00Z",
      );
      assert.equal(
        await page.getByText("REPORT-DETAIL-ONLY", { exact: true }).count(),
        0,
      );
      assert.equal(
        await page.getByText("Hidden health status", { exact: true }).count(),
        0,
      );
      assert.equal(
        reads.some(
          (read) => read.id === "health-status" || read.id === "recalls",
        ),
        false,
      );
      assert.equal(
        await page
          .locator('.health-report-times time[datetime="2026-11-25T08:00:00Z"]')
          .count(),
        1,
      );
      for (const width of [1440, 1100, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 1000 });
        if (width <= 760)
          await page.waitForFunction(
            () =>
              document.querySelector(".sidebar").getBoundingClientRect()
                .right <= 1,
          );
        assert.equal(
          await page
            .locator("body")
            .evaluate((element) => element.scrollWidth <= innerWidth),
          true,
          `Vehicle Health overflow at ${width}px`,
        );
        await assertCompactReadings(page, ".health-reading", width);
        assert.equal(
          await page
            .getByRole("banner")
            .getByText("Read-only", { exact: true })
            .isVisible(),
          true,
          `Access indicator hidden at ${width}px`,
        );
        if (width === 1440 || width === 390)
          await page.screenshot({
            path:
              artifacts +
              (width === 1440 ? "/health-desktop.png" : "/health-mobile.png"),
            fullPage: true,
          });
      }
      await page
        .getByRole("button", { name: "View full health report", exact: true })
        .click();
      await page
        .getByRole("dialog")
        .locator(".health-detail-source-fields > summary")
        .click();
      await page
        .getByRole("dialog")
        .getByText("REPORT-DETAIL-ONLY", { exact: true })
        .waitFor();
      assert.equal(
        await page
          .getByRole("dialog")
          .evaluate((element) => element.scrollWidth <= element.clientWidth),
        true,
      );
      await page.keyboard.press("Escape");
      await page.waitForFunction(() =>
        document.activeElement?.textContent?.includes(
          "View full health report",
        ),
      );
      await page
        .getByRole("tab", { name: "Health report", exact: true })
        .focus();
      await page.keyboard.press("ArrowRight");
      await page
        .getByRole("heading", {
          name: "0 warnings",
          exact: true,
        })
        .waitFor();
      assert.equal(
        await page
          .getByRole("tab", { name: "Health status", exact: true })
          .getAttribute("aria-selected"),
        "true",
      );
      await page.keyboard.press("End");
      await page
        .getByRole("heading", { name: "0 campaigns", exact: true })
        .waitFor();
      await page.keyboard.press("Home");
      await page.getByText("10000 KM/12 Months", { exact: true }).waitFor();
      const before = reads.length;
      await page
        .getByRole("button", { name: "Refresh Vehicle Health", exact: true })
        .click();
      await page.waitForFunction(
        () =>
          document.querySelector('button[aria-label="Refresh Vehicle Health"]')
            ?.disabled === false,
      );
      assert.deepEqual(
        reads
          .slice(before)
          .map((read) => read.id)
          .sort(),
        ["health-report", "telemetry", "vehicle-status"],
      );
      assert.equal(
        reads.every(
          (read) =>
            catalog.find((entry) => entry.id === read.id)?.write === false,
        ),
        true,
      );
      assert.equal(
        reads
          .filter((read) => read.id !== "garage")
          .every((read) => read.vin === vehicles[0].vin),
        true,
      );
    },
  );
  await scenario(
    "Vehicle Health partial failures retain caution status, retry independently and preserve zero telemetry",
    async (page) => {
      let reportFailing = true;
      let telemetryFailing = true;
      await mockGateway(page, {
        operationHandler: async ({ id, route }) => {
          if (id === "vehicle-status") {
            await route.fulfill({
              json: {
                payload: {
                  vehicleStatus: [
                    {
                      category: "Returned door status",
                      sections: [
                        { section: "Front door", values: [{ value: "Open" }] },
                      ],
                    },
                  ],
                },
              },
            });
            return true;
          }
          if (id === "telemetry") {
            await route.fulfill(
              telemetryFailing
                ? {
                    status: 502,
                    json: {
                      error: {
                        code: "UPSTREAM_ERROR",
                        message: "Telemetry unavailable.",
                      },
                    },
                  }
                : {
                    json: {
                      payload: {
                        lastTimestamp: "2026-11-26T08:00:00Z",
                        fuelLevel: { value: 0, unit: "%" },
                        odometer: { value: 0, unit: "mi" },
                        distanceToEmpty: { value: 0, unit: "mi" },
                      },
                    },
                  },
            );
            return true;
          }
          if (id === "health-report") {
            await route.fulfill(
              reportFailing
                ? {
                    status: 502,
                    json: {
                      error: {
                        code: "UPSTREAM_ERROR",
                        message: "Health report unavailable.",
                      },
                    },
                  }
                : { json: { payload: null } },
            );
            return true;
          }
          return false;
        },
      });
      await page.goto(base + "/#health");
      await page.getByText("Open", { exact: true }).waitFor();
      await page
        .getByRole("button", { name: "Retry health report", exact: true })
        .waitFor();
      await page
        .getByRole("article", { name: "Odometer", exact: true })
        .getByText("Not available", { exact: true })
        .waitFor();
      assert.equal(await page.locator(".health-report-count").count(), 0);
      telemetryFailing = false;
      await page
        .getByRole("button", { name: "Retry telemetry", exact: true })
        .click();
      await page
        .getByRole("article", { name: "Odometer", exact: true })
        .getByText("0", { exact: true })
        .waitFor();
      assert.equal(
        await page
          .getByRole("banner")
          .locator(".header-report-time > summary time")
          .getAttribute("datetime"),
        "2026-11-26T08:00:00Z",
      );
      await page
        .getByRole("article", { name: "Fuel level", exact: true })
        .getByText("0", { exact: true })
        .waitFor();
      reportFailing = false;
      await page
        .getByRole("button", { name: "Retry health report", exact: true })
        .click();
      await page
        .getByRole("heading", {
          name: "Health report unavailable",
          exact: true,
        })
        .waitFor();
      await page.getByText("Open", { exact: true }).waitFor();
      assert.equal(
        await page
          .getByText(/all clear|all secure|everything looks good/i)
          .count(),
        0,
      );
    },
  );
  await scenario(
    "Vehicle Health discards late old-vehicle reports and resets details and tabs when switching vehicles",
    async (page) => {
      let oldRequested = false;
      await mockGateway(page, {
        operationHandler: async ({ id, input, route }) => {
          if (id !== "health-report") return false;
          if (input.vin === vehicles[0].vin) {
            oldRequested = true;
            await new Promise((resolve) => setTimeout(resolve, 650));
            await route
              .fulfill({
                json: {
                  payload: {
                    maintenanceStatus: { nextPMService: "OLD HEALTH RESPONSE" },
                  },
                },
              })
              .catch(() => {});
          } else
            await route.fulfill({
              json: {
                payload: {
                  maintenanceStatus: { nextPMService: "NEW VEHICLE INTERVAL" },
                  currentVehicleAlerts: null,
                  serviceCampaigns: null,
                },
              },
            });
          return true;
        },
      });
      await page.goto(base + "/#health");
      await page.getByLabel("Select vehicle").waitFor();
      assert.equal(oldRequested, true);
      await page.getByLabel("Select vehicle").selectOption(vehicles[1].vin);
      await page.getByText("NEW VEHICLE INTERVAL", { exact: true }).waitFor();
      await page
        .getByRole("article", { name: "Battery level", exact: true })
        .getByText("80", { exact: true })
        .waitFor();
      await page.waitForTimeout(800);
      assert.equal(
        await page.getByText("OLD HEALTH RESPONSE", { exact: true }).count(),
        0,
      );
      assert.equal(
        await page
          .locator(".health-report-count")
          .getByText("Not available", { exact: true })
          .count(),
        2,
      );
      await page
        .getByRole("tab", { name: "Health status", exact: true })
        .click();
      await page
        .getByRole("heading", {
          name: "Health status unavailable",
          exact: true,
        })
        .waitFor();
      await page.getByLabel("Select vehicle").selectOption(vehicles[0].vin);
      assert.equal(
        await page
          .getByRole("tab", { name: "Health report", exact: true })
          .getAttribute("aria-selected"),
        "true",
      );
      await page.getByText("OLD HEALTH RESPONSE", { exact: true }).waitFor();
      await page
        .getByRole("button", { name: "View full health report", exact: true })
        .click();
      await page.getByRole("dialog").waitFor();
      await page.keyboard.press("Escape");
      await page.getByLabel("Select vehicle").selectOption(vehicles[1].vin);
      await page.getByText("NEW VEHICLE INTERVAL", { exact: true }).waitFor();
      assert.equal(await page.getByRole("dialog").count(), 0);
      assert.equal(
        await page
          .getByRole("article", { name: "Fuel level", exact: true })
          .count(),
        0,
      );
    },
  );
  await scenario(
    "Overview compacts real response shapes, preserves report times and keeps every request read-only",
    async (page) => {
      const reads = [];
      await page.route(
        "https://assets.telematicsct.in/overview-test.webp",
        (route) =>
          route.fulfill({
            path: fileURLToPath(
              new URL(
                "../public/assets/vehicle-illustration.svg",
                import.meta.url,
              ),
            ),
            contentType: "image/svg+xml",
          }),
      );
      await mockGateway(page, {
        operationHandler: async ({ id, input, route }) => {
          reads.push({ id, vin: input.vin });
          if (id === "garage") {
            await route.fulfill({
              json: {
                payload: [
                  {
                    ...vehicles[0],
                    image: "https://assets.telematicsct.in/overview-test.webp",
                  },
                  vehicles[1],
                ],
              },
            });
            return true;
          }
          if (id === "vehicle-status") {
            await route.fulfill({
              json: {
                payload: {
                  occurrenceDate: "2026-11-27T06:52:48Z",
                  telemetry: {
                    fugage: { value: 31, unit: "%" },
                    rage: { value: 550, unit: "km" },
                    odo: { value: 5178, unit: "km" },
                  },
                  vehicleStatus: [
                    {
                      category: "Driver side",
                      sections: [
                        {
                          section: "Front door",
                          values: [{ value: "Locked & closed" }],
                        },
                        {
                          section: "Rear door",
                          values: [{ value: "Locked & closed" }],
                        },
                      ],
                    },
                    {
                      category: "Passenger side",
                      sections: [
                        {
                          section: "Front door",
                          values: [{ value: "Locked & closed" }],
                        },
                        {
                          section: "Rear door",
                          values: [{ value: "Locked & closed" }],
                        },
                      ],
                    },
                    {
                      category: "Other",
                      sections: [
                        {
                          section: "Trunk",
                          values: [{ value: "Locked & closed" }],
                        },
                        { section: "Headlights", values: [{ value: "Off" }] },
                        {
                          section: "Hidden field",
                          isHidden: true,
                          values: [{ value: "Hidden status" }],
                        },
                      ],
                    },
                  ],
                },
              },
            });
            return true;
          }
          if (id === "preferred-dealer") {
            await route.fulfill({
              json: {
                payload:
                  input.vin === vehicles[0].vin
                    ? [
                        {
                          dealerName: "Test Toyota partner",
                          address: "Test dealership address",
                          city: "Test city",
                          servicePhoneNumber: "0000 000 000",
                          dealerCode: "DETAIL-ONLY",
                          isRazorPayEnabled: false,
                        },
                      ]
                    : [],
              },
            });
            return true;
          }
          return false;
        },
      });
      await page.goto(base + "/#overview");
      await page
        .getByRole("heading", { name: "Test Toyota partner", exact: true })
        .waitFor();
      await page
        .getByRole("article", { name: "Fuel level", exact: true })
        .getByText("31", { exact: true })
        .waitFor();
      await page
        .getByRole("heading", { name: "No appointments", exact: true })
        .waitFor();
      assert.equal(
        await page
          .getByRole("banner")
          .locator(".header-report-time > summary time")
          .getAttribute("datetime"),
        "2026-11-27T06:52:48Z",
      );
      assert.equal(
        await page.getByText("DETAIL-ONLY", { exact: true }).count(),
        0,
      );
      assert.equal(
        await page.getByText("Hidden status", { exact: true }).count(),
        0,
      );
      await page
        .locator(".overview-stage img")
        .evaluate((image) => image.decode());
      for (const width of [1440, 1100, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 1000 });
        if (width <= 760)
          await page.waitForFunction(
            () =>
              document.querySelector(".sidebar").getBoundingClientRect()
                .right <= 1,
          );
        assert.equal(
          await page
            .locator("body")
            .evaluate((element) => element.scrollWidth <= innerWidth),
          true,
          `Overview overflow at ${width}px`,
        );
        await assertCompactReadings(page, ".overview-metric", width);
        if (width <= 760) {
          const shortcuts = await page
            .locator(".overview-shortcuts button")
            .evaluateAll((buttons) =>
              buttons.map((button) => ({
                height: button.getBoundingClientRect().height,
                fits: button.scrollWidth <= button.clientWidth,
              })),
            );
          assert.ok(
            shortcuts.every((button) => button.height >= 44 && button.fits),
          );
        }
        if (width === 1440 || width === 390)
          await page.screenshot({
            path:
              artifacts +
              (width === 1440
                ? "/overview-desktop.png"
                : "/overview-mobile.png"),
            fullPage: true,
          });
      }
      await page
        .getByRole("button", { name: "Dealer details", exact: true })
        .click();
      await page
        .getByRole("dialog")
        .getByText("DETAIL-ONLY", { exact: true })
        .waitFor();
      assert.equal(
        await page
          .getByRole("dialog")
          .evaluate((element) => element.scrollWidth <= element.clientWidth),
        true,
      );
      await page.keyboard.press("Escape");
      await page.waitForFunction(() =>
        document.activeElement?.textContent?.includes("Dealer details"),
      );
      await page.getByLabel("Select vehicle").selectOption(vehicles[1].vin);
      await page
        .getByRole("article", { name: "Battery level", exact: true })
        .getByText("80", { exact: true })
        .waitFor();
      await page
        .getByRole("heading", {
          name: "No preferred dealer",
          exact: true,
        })
        .waitFor();
      assert.equal(
        await page.getByText("Test Toyota partner", { exact: true }).count(),
        0,
      );
      assert.equal(
        await page
          .getByRole("article", { name: "Fuel level", exact: true })
          .count(),
        0,
      );
      assert.equal(
        reads.every(
          (read) =>
            catalog.find((entry) => entry.id === read.id)?.write === false,
        ),
        true,
      );
      assert.equal(
        reads
          .filter((read) => read.id !== "garage")
          .every((read) =>
            vehicles.some((vehicle) => vehicle.vin === read.vin),
          ),
        true,
      );
    },
  );
  await scenario(
    "Overview partial failures preserve zero telemetry and independent report times through retry",
    async (page) => {
      let statusFailing = true;
      let dealerFailing = true;
      await mockGateway(page, {
        operationHandler: async ({ id, route }) => {
          if (id === "vehicle-status") {
            await route.fulfill(
              statusFailing
                ? {
                    status: 502,
                    json: {
                      error: {
                        code: "UPSTREAM_ERROR",
                        message: "Status read unavailable.",
                      },
                    },
                  }
                : {
                    json: {
                      payload: {
                        occurrenceDate: "2026-11-27T06:52:48Z",
                        telemetry: { fugage: { value: 60, unit: "%" } },
                        vehicleStatus: [],
                      },
                    },
                  },
            );
            return true;
          }
          if (id === "telemetry") {
            await route.fulfill({
              json: {
                payload: {
                  lastTimestamp: "2026-11-26T08:00:00Z",
                  fuelLevel: { value: 0, unit: "%" },
                  distanceToEmpty: { value: 0, unit: "mi" },
                  odometer: { value: 0, unit: "mi" },
                },
              },
            });
            return true;
          }
          if (id === "preferred-dealer") {
            await route.fulfill(
              dealerFailing
                ? {
                    status: 502,
                    json: {
                      error: {
                        code: "UPSTREAM_ERROR",
                        message: "Dealer read unavailable.",
                      },
                    },
                  }
                : { json: { payload: [] } },
            );
            return true;
          }
          return false;
        },
      });
      await page.goto(base + "/#overview");
      await page
        .getByRole("button", { name: "Retry vehicle status", exact: true })
        .waitFor();
      await page
        .getByRole("article", { name: "Fuel level", exact: true })
        .getByText("0", { exact: true })
        .waitFor();
      const odometer = page.getByRole("article", {
        name: "Odometer",
        exact: true,
      });
      await odometer.getByText("0", { exact: true }).waitFor();
      assert.equal(
        await page
          .getByRole("banner")
          .locator(".header-report-time > summary time")
          .getAttribute("datetime"),
        "2026-11-26T08:00:00Z",
      );
      statusFailing = false;
      await page
        .getByRole("button", { name: "Retry vehicle status", exact: true })
        .click();
      await page
        .getByRole("article", { name: "Fuel level", exact: true })
        .getByText("60", { exact: true })
        .waitFor();
      assert.equal(
        await page
          .getByRole("banner")
          .locator(".header-report-detail dl > div")
          .filter({ hasText: "Telemetry" })
          .locator("time")
          .getAttribute("datetime"),
        "2026-11-26T08:00:00Z",
      );
      dealerFailing = false;
      await page
        .getByRole("button", { name: "Retry preferred dealer", exact: true })
        .click();
      await page
        .getByRole("heading", {
          name: "No preferred dealer",
          exact: true,
        })
        .waitFor();
      assert.equal(
        await page.getByText(/all secure|everything looks good/i).count(),
        0,
      );
    },
  );
  await scenario(
    "Overview distinguishes absent telemetry, null appointments and unfamiliar appointment schemas",
    async (page) => {
      let unfamiliar = false;
      const reads = [];
      await mockGateway(page, {
        operationHandler: async ({ id, route }) => {
          reads.push(id);
          if (id === "vehicle-status" || id === "telemetry") {
            await route.fulfill({
              json: {
                payload: {
                  occurrenceDate: "invalid",
                  lastTimestamp: "invalid",
                },
              },
            });
            return true;
          }
          if (id === "appointments") {
            await route.fulfill({
              json: {
                payload: unfamiliar
                  ? { receivedState: "Schema requires review" }
                  : null,
              },
            });
            return true;
          }
          return false;
        },
      });
      await page.goto(base + "/#overview");
      await page
        .getByRole("heading", {
          name: "Appointment information unavailable",
          exact: true,
        })
        .waitFor();
      await page
        .getByRole("banner")
        .locator("summary")
        .getByText("Report time not provided", { exact: true })
        .waitFor();
      await page
        .getByRole("article", { name: "Fuel level", exact: true })
        .getByText("Not available", { exact: true })
        .waitFor();
      assert.equal(await page.locator(".overview-metrics time").count(), 0);
      assert.equal(
        await page.getByText("Invalid Date", { exact: true }).count(),
        0,
      );
      unfamiliar = true;
      await page.reload();
      await page
        .getByRole("heading", {
          name: "Appointment details",
          exact: true,
        })
        .waitFor();
      assert.equal(
        await page.getByText("1 appointment returned", { exact: true }).count(),
        0,
      );
      await page
        .getByRole("button", { name: "View appointment details", exact: true })
        .click();
      await page
        .getByRole("dialog")
        .getByText("Schema requires review", { exact: true })
        .waitFor();
      await page.keyboard.press("Escape");
      const before = reads.length;
      await page
        .getByRole("button", {
          name: "Refresh live vehicle reads",
          exact: true,
        })
        .click();
      await page
        .getByRole("button", {
          name: "Refresh live vehicle reads",
          exact: true,
        })
        .waitFor();
      await page.waitForFunction(
        () =>
          document.querySelector(
            'button[aria-label="Refresh live vehicle reads"]',
          )?.disabled === false,
      );
      assert.deepEqual(reads.slice(before).sort(), [
        "telemetry",
        "vehicle-status",
      ]);
    },
  );
  await scenario(
    "safety profiles preserve saved limits, keyboard access, vehicle isolation and read-only requests",
    async (page) => {
      const reads = [];
      await mockGateway(page, {
        operationHandler: async ({ id, input, route }) => {
          reads.push({ id, vin: input.vin });
          if (id !== "guest-profile") return false;
          await route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
              payload: {
                settings:
                  input.vin === vehicles[0].vin
                    ? [
                        {
                          name: "Test family",
                          active: false,
                          speed: {
                            capable: true,
                            enabled: true,
                            max: "80",
                            min: "0",
                            unit: "km/h",
                          },
                          geoFence: { capable: true, enabled: false },
                        },
                        {
                          name: "Test guest",
                          active: null,
                          speed: { capable: false, enabled: true },
                        },
                      ]
                    : [],
              },
            }),
          });
          return true;
        },
      });
      await page.goto(base + "/#safety");
      const view = page.getByRole("button", {
        name: "View limits for Test family",
        exact: true,
      });
      await view.waitFor();
      assert.equal(await page.getByRole("article").count(), 2);
      await page
        .getByText("0 active · 1 with unknown status", { exact: true })
        .waitFor();
      assert.equal(
        reads.some(
          (read) => read.id === "security-status" || read.id === "rsa-cases",
        ),
        false,
      );
      await view.click();
      const dialog = page.getByRole("dialog");
      await dialog.getByText("80 km/h", { exact: true }).waitFor();
      await dialog.getByText("0 km/h", { exact: true }).waitFor();
      await page.keyboard.press("Escape");
      await page.waitForFunction(
        () =>
          document.activeElement?.getAttribute("aria-label") ===
          "View limits for Test family",
      );
      await page
        .getByRole("tab", { name: "Guest drivers", exact: true })
        .focus();
      await page.keyboard.press("ArrowRight");
      await page
        .getByRole("button", { name: "Immobilization status", exact: true })
        .waitFor();
      assert.equal(
        await page
          .getByRole("tab", { name: "Vehicle security", exact: true })
          .getAttribute("aria-selected"),
        "true",
      );
      await page.keyboard.press("End");
      await page
        .getByRole("button", { name: "Assistance history", exact: true })
        .waitFor();
      await page.keyboard.press("Home");
      await view.waitFor();
      await view.click();
      await dialog.waitFor();
      await page.keyboard.press("Escape");
      await page.getByLabel("Select vehicle").selectOption(vehicles[1].vin);
      await page
        .getByText("No guest-driver profiles yet.", { exact: true })
        .waitFor();
      assert.equal(await page.getByRole("dialog").count(), 0);
      assert.equal(
        await page.getByText("Test family", { exact: true }).count(),
        0,
      );
      assert.equal(
        reads.every(
          (read) =>
            catalog.find((entry) => entry.id === read.id)?.write === false,
        ),
        true,
      );
    },
  );
  await scenario(
    "safety failure retries to an honest empty response and fits a narrow screen",
    async (page) => {
      let attempts = 0;
      let failing = true;
      await mockGateway(page, {
        operationHandler: async ({ id, route }) => {
          if (id !== "guest-profile") return false;
          attempts += 1;
          await route.fulfill({
            status: failing ? 502 : 200,
            contentType: "application/json",
            body: JSON.stringify(
              failing
                ? {
                    error: {
                      code: "UPSTREAM_ERROR",
                      message: "Toyota is temporarily unavailable.",
                    },
                  }
                : { payload: { settings: [] } },
            ),
          });
          return true;
        },
      });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(base + "/#safety");
      await page
        .getByText("We couldn’t load this information.", { exact: true })
        .waitFor();
      failing = false;
      const attemptsBeforeRetry = attempts;
      await page.getByRole("button", { name: /Try again/ }).click();
      await page
        .getByText("No guest-driver profiles yet.", { exact: true })
        .waitFor();
      assert.equal(attempts, attemptsBeforeRetry + 1);
      assert.equal(
        await page
          .locator("body")
          .evaluate((element) => element.scrollWidth <= innerWidth),
        true,
      );
      await page.getByRole("button", { name: "Open navigation" }).click();
      await page
        .getByRole("navigation")
        .getByRole("button", { name: "Settings", exact: true })
        .scrollIntoViewIfNeeded();
      await page
        .getByRole("navigation")
        .getByRole("button", { name: "Settings", exact: true })
        .click();
      await page
        .getByRole("heading", { name: "Settings", exact: true })
        .waitFor();
      assert.equal(
        await page.getByRole("button", { name: "Close navigation" }).count(),
        0,
      );
    },
  );
  await scenario(
    "safety profile cards and details fit mobile and desktop without synthetic runtime fallbacks",
    async (page) => {
      await mockGateway(page, {
        operationHandler: async ({ id, route }) => {
          if (id !== "guest-profile") return false;
          await route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
              payload: {
                settings: [
                  {
                    name: "Test family",
                    active: false,
                    speed: {
                      capable: true,
                      enabled: true,
                      max: "80",
                      unit: "km/h",
                    },
                    geoFence: { capable: true, enabled: false },
                    driveDistance: { capable: false },
                    curfew: { capable: false },
                  },
                  {
                    name: "Test chauffeur",
                    active: false,
                    speed: {
                      capable: true,
                      enabled: true,
                      max: "60",
                      unit: "km/h",
                    },
                  },
                ],
              },
            }),
          });
          return true;
        },
      });
      await page.goto(base + "/#safety");
      await page
        .getByRole("button", {
          name: "View limits for Test family",
          exact: true,
        })
        .waitFor();
      await page.screenshot({
        path: artifacts + "/safety-desktop.png",
        fullPage: true,
      });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForFunction(
        () =>
          document.querySelector(".sidebar").getBoundingClientRect().right <= 1,
      );
      assert.equal(
        await page
          .locator("body")
          .evaluate((element) => element.scrollWidth <= innerWidth),
        true,
      );
      await page.screenshot({
        path: artifacts + "/safety-mobile.png",
        fullPage: true,
      });
      await page
        .getByRole("button", {
          name: "View limits for Test family",
          exact: true,
        })
        .click();
      await page
        .getByRole("dialog")
        .getByText("80 km/h", { exact: true })
        .waitFor();
      assert.equal(
        await page
          .getByRole("dialog")
          .evaluate((element) => element.scrollWidth <= element.clientWidth),
        true,
      );
      await page.screenshot({
        path: artifacts + "/safety-details-mobile.png",
        fullPage: true,
      });
    },
  );
  await scenario(
    "standalone Auth0 OTP form keeps navigation hidden through retries and opens Overview after success",
    async (page) => {
      const reads = [];
      await mockGateway(page, {
        authenticated: false,
        otpFlow: true,
        operationHandler: async ({ id }) => {
          reads.push(id);
          return false;
        },
      });
      await page.goto(base + "/#health");
      await page
        .getByRole("heading", { name: "Sign in to Toyota", exact: true })
        .waitFor();
      assert.equal(await page.getByRole("navigation").count(), 0);
      assert.equal(await page.locator(".topbar, .sidebar").count(), 0);
      assert.deepEqual(reads, []);
      await page
        .getByRole("button", { name: "Continue with Toyota", exact: true })
        .click();
      await page
        .getByLabel("Existing Toyota account email or mobile number", {
          exact: true,
        })
        .fill("owner@example.invalid");
      await page
        .getByRole("checkbox", {
          name: "I am signing in to my existing Toyota account",
        })
        .check();
      await page
        .getByRole("button", { name: "Send verification code", exact: true })
        .click();
      await page
        .getByLabel("Verification code", { exact: true })
        .fill("111111");
      await page
        .getByRole("button", { name: "Verify code & sign in", exact: true })
        .click();
      await page
        .getByRole("alert")
        .filter({ hasText: "Toyota did not accept" })
        .waitFor();
      assert.equal(await page.getByRole("navigation").count(), 0);
      await page
        .getByLabel("Verification code", { exact: true })
        .fill("123456");
      await page
        .getByRole("button", { name: "Verify code & sign in", exact: true })
        .click();
      await page.getByLabel("Select vehicle").waitFor();
      await page.waitForURL("**/#overview");
      assert.equal(
        await page
          .getByRole("navigation", { name: "Main navigation", exact: true })
          .isVisible(),
        true,
      );
      assert.equal(await page.locator(".login-page").count(), 0);
      assert.equal(
        await page
          .getByRole("heading", { name: "Overview", exact: true })
          .evaluate((element) => document.activeElement === element),
        false,
      );
      assert.equal(reads.includes("health-report"), false);
      assert.equal(
        await page.getByLabel("Verification code", { exact: true }).count(),
        0,
      );
    },
  );
  await scenario(
    "standalone login fits desktop and narrow screens with accessible connection diagnostics",
    async (page) => {
      await mockGateway(page, { authenticated: false });
      await page.goto(base + "/#garage");
      await page
        .getByRole("button", { name: "Continue with Toyota", exact: true })
        .waitFor();
      await page
        .locator(".live-connect-art img")
        .evaluate((image) => image.decode());
      for (const width of [1440, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(await page.getByRole("navigation").count(), 0);
        assert.equal(
          await page
            .getByRole("heading", { name: "Sign in to Toyota", exact: true })
            .evaluate(
              (element) =>
                document.activeElement === element ||
                element.hasAttribute("tabindex"),
            ),
          false,
          "Login heading must not receive automatic focus",
        );
        assert.equal(
          await page.getByRole("heading", { name: /sign in/i }).count(),
          1,
        );
        assert.equal(await page.getByRole("heading", { level: 1 }).count(), 1);
        assert.equal(await page.getByLabel("Select vehicle").count(), 0);
        assert.equal(
          await page.getByRole("button", { name: "Open navigation" }).count(),
          0,
        );
        assert.equal(
          await page
            .locator("body")
            .evaluate((element) => element.scrollWidth <= innerWidth),
          true,
          `Login overflow at ${width}px`,
        );
        await assertConnectArtwork(page);
        assert.equal(
          await page
            .getByRole("button", { name: "Continue with Toyota", exact: true })
            .evaluate(
              (element) =>
                element.getBoundingClientRect().height >= 44 &&
                element.scrollWidth <= element.clientWidth,
            ),
          true,
        );
        if (width === 1440 || width === 390)
          await page.screenshot({
            path:
              artifacts + `/login-${width === 1440 ? "desktop" : "mobile"}.png`,
            fullPage: true,
          });
      }
      const details = page.getByRole("button", {
        name: "Connection details",
        exact: true,
      });
      await details.click();
      await page
        .getByRole("dialog", { name: "About this connection" })
        .waitFor();
      assert.equal(
        await page
          .getByRole("dialog")
          .evaluate((element) => element.scrollWidth <= element.clientWidth),
        true,
      );
      await page.keyboard.press("Escape");
      assert.equal(await page.getByRole("dialog").count(), 0);
      assert.equal(
        await details.evaluate((element) => document.activeElement === element),
        true,
      );
    },
  );
  await scenario(
    "disconnected UI has no synthetic data or demo mode and reports live sign-in failure",
    async (page) => {
      await mockGateway(page, { authenticated: false });
      await page.goto(base);
      await page
        .getByRole("button", { name: "Continue with Toyota", exact: true })
        .click();
      await page
        .getByRole("alert")
        .filter({ hasText: "Toyota sign-in host is unreachable." })
        .waitFor();
      assert.equal(await page.getByText(/\bdemo\b/i).count(), 0);
      assert.equal(await page.getByLabel("Select vehicle").count(), 0);
      await assertConnectArtwork(page);
      await page.screenshot({
        path: artifacts + "/disconnected-desktop.png",
        fullPage: true,
      });
    },
  );

  await scenario(
    "all 13 routes render, live reads are scoped, and vehicle writes stay disabled",
    async (page) => {
      const requests = [];
      await mockGateway(page, {
        operationHandler: async ({ id, input }) => {
          requests.push({ id, ...input });
          return false;
        },
      });
      await page.goto(base);
      await page.getByLabel("Select vehicle").waitFor();
      assert.equal(
        (await page.getByText("Test hybrid", { exact: true }).count()) > 0,
        true,
      );
      for (const id of [
        "overview",
        "remote",
        "health",
        "location",
        "trips",
        "service",
        "safety",
        "charging",
        "garage",
        "ownership",
        "explore",
        "notifications",
        "settings",
      ]) {
        await page.goto(base + "/#" + id);
        await page
          .getByRole("navigation")
          .getByRole("button", {
            name:
              id === "overview"
                ? "Overview"
                : id === "remote"
                  ? "Remote control"
                  : id === "health"
                    ? "Vehicle health"
                    : id === "location"
                      ? "Find my car"
                      : id === "trips"
                        ? "Trips & insights"
                        : id === "service"
                          ? "Service & care"
                          : id === "safety"
                            ? "Safety & security"
                            : id === "charging"
                              ? "EV charging"
                              : id === "garage"
                                ? "My garage"
                                : id === "ownership"
                                  ? "Ownership"
                                  : id === "explore"
                                    ? "Explore Toyota"
                                    : id === "notifications"
                                      ? "Notifications"
                                      : "Settings",
            exact: id !== "charging",
          })
          .waitFor();
        assert.deepEqual(
          await page.getByText(/\bdemo\b/i).allTextContents(),
          [],
          `Unexpected content on route ${id}`,
        );
        assert.equal(
          await page
            .getByRole("banner")
            .getByText("Read-only", { exact: true })
            .isVisible(),
          true,
          `Missing header access indicator on ${id}`,
        );
        assert.equal(
          await page
            .getByRole("combobox", { name: "Select vehicle", exact: true })
            .count(),
          1,
          `Repeated vehicle selector on ${id}`,
        );
        assert.equal(
          await page
            .locator("main select[aria-label='Select vehicle']")
            .count(),
          0,
        );
        assert.equal(
          await page
            .getByRole("navigation", { name: "Breadcrumb", exact: true })
            .isVisible(),
          true,
          `Missing subheader on ${id}`,
        );
        assert.equal(
          await page.locator(".app-subheader .header-report-time").isVisible(),
          true,
          `Missing report-time location on ${id}`,
        );
        assert.equal(
          await page
            .locator("footer")
            .getByText("Connection details", { exact: true })
            .count(),
          0,
        );
        assert.equal(
          await page
            .getByText(/read-only|viewing access|writes disabled/i)
            .count(),
          1,
          `Repeated access indication on ${id}`,
        );
        assert.equal(
          await page
            .locator("main")
            .getByText(
              /Refreshing retrieves|Source: Toyota|Returned by Toyota|verified integration|completion contract/,
            )
            .count(),
          0,
          `Repeated explanatory copy on ${id}`,
        );
      }
      await page.goto(base + "/#remote");
      await page.getByRole("button", { name: /Lock \/ unlock/ }).waitFor();
      assert.equal(
        await page.getByRole("button", { name: /Lock \/ unlock/ }).isDisabled(),
        true,
      );
      assert.equal(
        requests.some((request) => request.id === "remote-command"),
        false,
      );
      await page.goto(base + "/#charging");
      await page
        .getByText("Charging is not available.", { exact: true })
        .waitFor();
      await page.getByLabel("Select vehicle").selectOption(vehicles[1].vin);
      await page
        .getByRole("button", { name: "Charging summary", exact: true })
        .waitFor();
      await page.goto(base + "/#remote");
      await page.getByText("Climate schedules", { exact: true }).waitFor();
      assert.equal(
        requests
          .filter((r) =>
            ["vehicle-status", "telemetry", "charge-summary"].includes(r.id),
          )
          .every((r) => vehicles.some((v) => v.vin === r.vin)),
        true,
      );
    },
  );

  await scenario(
    "late old-vehicle responses cannot replace the selected vehicle status",
    async (page) => {
      let oldRequested = false;
      await mockGateway(page, {
        operationHandler: async ({ id, input, route }) => {
          if (id === "vehicle-status" && input.vin === vehicles[0].vin) {
            oldRequested = true;
            await new Promise((resolve) => setTimeout(resolve, 650));
            await route
              .fulfill({
                contentType: "application/json",
                body: JSON.stringify({
                  payload: {
                    vehicleStatus: [
                      { category: "OLD VEHICLE RESPONSE", sections: [] },
                    ],
                  },
                }),
              })
              .catch(() => {});
            return true;
          }
          return false;
        },
      });
      await page.goto(base);
      await page.getByLabel("Select vehicle").waitFor();
      await page.waitForFunction(
        () =>
          document.querySelector('select[aria-label="Select vehicle"]')?.options
            .length === 2,
      );
      assert.equal(oldRequested, true);
      await page.getByLabel("Select vehicle").selectOption(vehicles[1].vin);
      await page
        .getByRole("heading", { name: "EV status", exact: true })
        .waitFor();
      await page.waitForTimeout(800);
      assert.equal(
        await page.getByText("OLD VEHICLE RESPONSE", { exact: true }).count(),
        0,
      );
    },
  );

  await scenario(
    "read form parameters never carry over to another vehicle",
    async (page) => {
      const manualRequests = [];
      await mockGateway(page, {
        operationHandler: async ({ id, input }) => {
          if (id === "manual") manualRequests.push(input);
          return false;
        },
      });
      await page.goto(base + "/#explore");
      await page.locator('input[name="katashikiCode"]').waitFor();
      await page.locator('input[name="katashikiCode"]').fill("TEST-MODEL");
      await page.locator('input[name="suffixCode"]').fill("TEST-GRADE");
      await page.locator('input[name="modelyear"]').fill("2026");
      await page
        .getByRole("button", { name: "Show details", exact: true })
        .click();
      await page.getByText("No data available", { exact: true }).waitFor();
      assert.equal(manualRequests.length, 1);
      await page.getByLabel("Select vehicle").selectOption(vehicles[1].vin);
      await page.waitForTimeout(100);
      assert.equal(
        await page.locator('input[name="katashikiCode"]').inputValue(),
        "",
      );
      assert.equal(manualRequests.length, 1);
    },
  );

  await scenario(
    "sign-out immediately hides account data even if the gateway sign-out fails",
    async (page) => {
      await mockGateway(page);
      await page.goto(base + "/#settings");
      await page.getByLabel("Select vehicle").waitFor();
      await page.getByRole("button", { name: "Sign out", exact: true }).click();
      await page
        .getByRole("button", { name: "Continue with Toyota", exact: true })
        .waitFor();
      assert.equal(await page.getByLabel("Select vehicle").count(), 0);
      assert.equal(await page.getByRole("navigation").count(), 0);
      await page
        .getByRole("alert")
        .filter({ hasText: "local account view is closed" })
        .waitFor();
    },
  );
  await scenario(
    "expired sessions hide all vehicle data instead of substituting a successful response",
    async (page) => {
      await mockGateway(page, {
        operationHandler: async ({ id, route }) => {
          if (id !== "vehicle-status") return false;
          await route.fulfill({
            status: 401,
            contentType: "application/json",
            body: JSON.stringify({
              error: { code: "SESSION_EXPIRED", message: "Sign in again." },
            }),
          });
          return true;
        },
      });
      await page.goto(base);
      await page
        .getByText("Your Toyota session expired. Sign in again.", {
          exact: true,
        })
        .waitFor();
      await page
        .getByRole("button", { name: "Continue with Toyota", exact: true })
        .waitFor();
      assert.equal(await page.getByLabel("Select vehicle").count(), 0);
      assert.equal(await page.getByRole("navigation").count(), 0);
    },
  );

  await scenario(
    "transient session renewal failure preserves the account and allows an explicit read retry",
    async (page) => {
      let attempts = 0;
      let recovered = false;
      const requests = [];
      await mockGateway(page, {
        operationHandler: async ({ id, input, route }) => {
          requests.push({ id, ...input });
          if (id !== "vehicle-status") return false;
          attempts += 1;
          await route.fulfill({
            status: recovered ? 200 : 503,
            contentType: "application/json",
            body: JSON.stringify(
              !recovered
                ? {
                    error: {
                      code: "REFRESH_UNAVAILABLE",
                      message:
                        "Toyota session renewal is temporarily unavailable. Your local session was retained; retry the read when connectivity returns.",
                    },
                  }
                : {
                    payload: {
                      latitude: 0,
                      longitude: 0,
                      locationAcquisitionDatetime: "2026-11-29T00:00:00Z",
                    },
                  },
            ),
          });
          return true;
        },
      });
      await page.goto(base + "/#location");
      await page
        .getByRole("alert")
        .filter({ hasText: "Your local session was retained" })
        .waitFor();
      assert.equal(await page.getByLabel("Select vehicle").isVisible(), true);
      assert.equal(
        await page
          .getByRole("button", { name: "Continue with Toyota", exact: true })
          .count(),
        0,
      );
      const beforeRetry = attempts;
      assert.equal(beforeRetry > 0, true);
      // StrictMode can abort an initial mount read; recovery begins only at the user's retry.
      recovered = true;
      await page.getByRole("button", { name: "Retry", exact: true }).click();
      await page
        .getByRole("link", { name: "Open in OpenStreetMap", exact: true })
        .waitFor();
      assert.equal(attempts, beforeRetry + 1);
      assert.equal(
        await page.getByLabel("Select vehicle").inputValue(),
        vehicles[0].vin,
      );
      assert.deepEqual(
        [...new Set(requests.map((request) => request.id))].sort(),
        ["garage", "vehicle-status"],
      );
    },
  );

  await scenario(
    "mobile navigation, layout bounds and keyboard popover focus work",
    async (page) => {
      await mockGateway(page);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(base);
      await page.getByLabel("Select vehicle").waitFor();
      const bounds = await page.locator("body").evaluate((element) => ({
        width: innerWidth,
        scroll: element.scrollWidth,
      }));
      assert.equal(bounds.scroll <= bounds.width, true);
      await page.getByRole("button", { name: "Open navigation" }).click();
      await page.getByRole("button", { name: "Close navigation" }).waitFor();
      await page
        .getByRole("navigation")
        .getByRole("button", { name: "Vehicle health", exact: true })
        .click();
      assert.equal(
        await page.getByRole("button", { name: "Close navigation" }).count(),
        0,
      );
      await page.getByRole("button", { name: "Profile", exact: true }).click();
      await page.getByRole("dialog").waitFor();
      await page.keyboard.press("Escape");
      assert.equal(await page.getByRole("dialog").count(), 0);
      assert.equal(
        await page
          .getByRole("button", { name: "Profile", exact: true })
          .evaluate((element) => element === document.activeElement),
        true,
      );
      await page.waitForFunction(() => {
        const rect = document.querySelector(".sidebar").getBoundingClientRect();
        return rect.right <= 1;
      });
      await page.screenshot({
        path: artifacts + "/shell-mobile.png",
        fullPage: true,
      });
    },
  );
  await scenario(
    "catalog changes cannot run business writes through automatic reads or shared resource forms",
    async (page) => {
      const blocked = new Set([
        "vehicle-status",
        "account",
        "guest-profile",
        "notifications",
      ]);
      const requested = [];
      await mockGateway(page, {
        operationCatalog: catalog.map((entry) =>
          blocked.has(entry.id)
            ? { ...entry, supported: true, write: true }
            : entry,
        ),
        operationHandler: async ({ id }) => {
          requested.push(id);
          return false;
        },
      });
      await page.goto(base);
      await page.getByLabel("Select vehicle").waitFor();
      await page
        .getByRole("banner")
        .getByRole("button", { name: "Notifications", exact: true })
        .click();
      await page
        .getByRole("dialog", { name: "Notifications", exact: true })
        .getByRole("heading", {
          name: "Notifications unavailable",
          exact: true,
        })
        .waitFor();
      await page.keyboard.press("Escape");
      for (const route of ["safety", "settings", "notifications"]) {
        await page
          .getByRole("navigation")
          .getByRole("button", {
            name:
              route === "safety"
                ? "Safety & security"
                : route === "settings"
                  ? "Settings"
                  : "Notifications",
            exact: true,
          })
          .click();
        await page.waitForURL(`**/#${route}`);
      }
      await page
        .getByText("This service is unavailable.", { exact: true })
        .first()
        .waitFor();
      assert.deepEqual(
        requested.filter((id) => blocked.has(id)),
        [],
      );
      await page.getByRole("button", { name: "Profile", exact: true }).click();
      assert.equal(
        await page
          .getByRole("dialog", { name: "Your account", exact: true })
          .getByRole("button", { name: "Sign out", exact: true })
          .isEnabled(),
        true,
      );
    },
  );
  await scenario(
    "hash history preserves vehicle selection and closes mobile navigation without resetting account state",
    async (page) => {
      await mockGateway(page);
      await page.goto(base);
      await page.getByLabel("Select vehicle").selectOption(vehicles[1].vin);
      const nav = page.getByRole("navigation");
      await nav
        .getByRole("button", { name: "Vehicle health", exact: true })
        .click();
      await page.waitForURL("**/#health");
      await nav
        .getByRole("button", { name: "Trips & insights", exact: true })
        .click();
      await page.waitForURL("**/#trips");
      await page.goBack();
      await page.waitForURL("**/#health");
      assert.equal(
        await page.getByLabel("Select vehicle").inputValue(),
        vehicles[1].vin,
      );
      await page.setViewportSize({ width: 390, height: 844 });
      await page
        .getByRole("button", { name: "Open navigation", exact: true })
        .click();
      await page.evaluate(() => {
        location.hash = "location";
      });
      await page
        .getByRole("heading", { name: "Find my car", exact: true })
        .waitFor();
      assert.equal(
        await page
          .getByRole("button", { name: "Close navigation", exact: true })
          .count(),
        0,
      );
      assert.equal(
        await page.getByLabel("Select vehicle").inputValue(),
        vehicles[1].vin,
      );
    },
  );
} finally {
  await browser.close();
  await fs.writeFile(
    new URL("../evidence/browser-results.json", import.meta.url),
    JSON.stringify(
      {
        backend:
          "Mock local gateway only; no Toyota account, credentials or live writes",
        outcomes,
      },
      null,
      2,
    ) + "\n",
  );
}
console.log(`${outcomes.length} browser scenarios passed.`);
