import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { request } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const APP_URL = "http://localhost:80/login/mli";
const STAFF_LOGIN_URL = "http://localhost:80/login/ncgtc-staff";
const ADMIN_URL = "http://localhost:80/admin/api-collection";
const SCHEME_CODE = "CGFEL";
const MLI_ID = "mli-1001";
const ASSIGNED_ENDPOINT_IDS = ["new-cg-create", "new-cg-status", "new-cg-submit"];
const CDP_PORT = 9223;
const CHROMIUM = "/repl/tools/bin/chromium";

function getJson(url, options = {}) {
  return new Promise((resolve, reject) => {
    const req = request(url, options, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => { body += chunk; });
      response.on("end", () => {
        if ((response.statusCode || 500) >= 400) {
          reject(new Error(`GET ${url} returned ${response.statusCode}: ${body}`));
          return;
        }
        try {
          resolve(JSON.parse(body));
        } catch (error) {
          reject(error);
        }
      });
    });
    req.on("error", reject);
    req.end();
  });
}

async function waitForJson(url, timeoutMs = 10_000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    try {
      return await getJson(url);
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CdpPage {
  #socket;
  #nextId = 1;
  #pending = new Map();

  constructor(socket) {
    this.#socket = socket;
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (!message.id) return;
      const pending = this.#pending.get(message.id);
      if (!pending) return;
      this.#pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message));
      else pending.resolve(message.result);
    });
  }

  send(method, params = {}) {
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      this.#socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const result = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || "Browser evaluation failed");
    }
    return result.result?.value;
  }

  close() {
    this.#socket.close();
  }
}

async function connectToPage(webSocketUrl) {
  const socket = new WebSocket(webSocketUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  return new CdpPage(socket);
}

async function waitFor(page, expression, description, timeoutMs = 10_000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (await page.evaluate(expression)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const diagnostic = await page.evaluate(`({
    path: location.pathname,
    heading: document.querySelector('[data-testid="heading-selected-module"]')?.textContent?.trim() || "",
    body: document.body.innerText.slice(0, 600),
  })`).catch(() => ({ path: "unavailable", heading: "", body: "" }));
  throw new Error(`Timed out waiting for ${description} at ${diagnostic.path}; heading="${diagnostic.heading}"; body="${diagnostic.body.replaceAll("\n", " ").slice(0, 300)}"`);
}

async function setField(page, selector, value) {
  const serializedValue = JSON.stringify(String(value));
  await page.evaluate(`
    (() => {
      const selector = ${JSON.stringify(selector)};
      const element = selector.startsWith("#")
        ? document.getElementById(selector.slice(1))
        : document.querySelector(selector);
      if (!element) throw new Error("Field not found: " + ${JSON.stringify(selector)});
      const prototype = element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : element instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
      setter?.call(element, ${serializedValue});
      element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
    })()
  `);
}

async function clickButtonContaining(page, text) {
  const clicked = await page.evaluate(`
    (() => {
      const button = [...document.querySelectorAll("button")]
        .find((candidate) => candidate.textContent?.trim().includes(${JSON.stringify(text)}));
      if (!button) return false;
      button.click();
      return true;
    })()
  `);
  assert.equal(clicked, true, `Expected a button containing "${text}"`);
}

async function main() {
  assert.equal(typeof WebSocket, "function", "Node must provide a WebSocket implementation");
  const profileDir = await mkdtemp(join(tmpdir(), "ncgtc-mli-regression-"));
  const browser = spawn(CHROMIUM, [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    "--remote-allow-origins=*",
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${profileDir}`,
    "about:blank",
  ], { stdio: "ignore" });

  let page;
  let originalApiConfig;
  let originalSharedMasters;
  try {
    const version = await waitForJson(`http://127.0.0.1:${CDP_PORT}/json/version`);
    const target = await getJson(`http://127.0.0.1:${CDP_PORT}/json/new?${encodeURIComponent("http://localhost:80/")}`, { method: "PUT" });
    page = await connectToPage(target.webSocketDebuggerUrl || version.webSocketDebuggerUrl);
    await page.send("Runtime.enable");
    await page.send("Page.enable");
    await waitFor(page, `document.body?.innerText?.includes("Active Schemes")`, "scheme directory for test master setup");
    await waitFor(page, `JSON.parse(localStorage.getItem("ncgtc-shared-masters") || "[]").some((master) => master.key === "state" && master.values?.length)`, "official state masters");
    originalSharedMasters = await page.evaluate(`localStorage.getItem("ncgtc-shared-masters")`);
    await page.evaluate(`
      (() => {
        const masters = JSON.parse(localStorage.getItem("ncgtc-shared-masters") || "[]");
        const stateMaster = masters.find((master) => master.key === "state");
        const districtMaster = masters.find((master) => master.key === "district");
        const stateCode = stateMaster?.values?.[0]?.code;
        const districtCode = districtMaster?.values?.find((value) => value.parentCode === stateCode)?.code;
        if (!stateCode || !districtCode) throw new Error("Could not prepare a matching test address");
        const ifscMaster = masters.find((master) => master.key === "ifsc");
        if (!ifscMaster) throw new Error("IFSC master was not initialized");
        ifscMaster.values = [{
          code: "TEST0000001",
          label: "Regression test branch",
          active: true,
          parentCode: "1001",
          stateCode,
          districtCode,
          address: "Automated test address",
        }];
        localStorage.setItem("ncgtc-shared-masters", JSON.stringify(masters));
      })()
    `);
    await page.evaluate(`window.location.reload()`);
    await waitFor(page, `document.body?.innerText?.includes("Active Schemes")`, "scheme directory after test master setup");
    await page.evaluate(`window.location.href = ${JSON.stringify(STAFF_LOGIN_URL)}`);
    await waitFor(page, `location.pathname.endsWith("/login/ncgtc-staff")`, "NCGTC staff login page");
    await waitFor(page, `Boolean(document.querySelector('input[autocomplete="username"]'))`, "NCGTC staff login form");
    await setField(page, 'input[autocomplete="username"]', "123");
    await setField(page, 'input[autocomplete="current-password"]', "123");
    await clickButtonContaining(page, "Sign in");
    await waitFor(page, `location.pathname.endsWith("/admin")`, "admin portal after staff login");
    await page.evaluate(`window.location.href = ${JSON.stringify("http://localhost:80/admin/master-data")}`);
    await waitFor(page, `location.pathname.endsWith("/admin/master-data")`, "shared master data page");
    await waitFor(page, `document.querySelector("h1")?.textContent?.includes("Master data")`, "shared master data heading");
    assert.equal(
      await page.evaluate(`document.body.innerText.includes("IFSC branches") && document.body.innerText.includes("Upload updated workbook")`),
      true,
      "Staff should be able to view and update the shared IFSC master",
    );
    await page.evaluate(`window.location.href = ${JSON.stringify("http://localhost:80/admin/template-library")}`);
    await waitFor(page, `document.querySelector("h1")?.textContent?.includes("Scheme templates & changes")`, "scheme template library");
    const eclgsTemplateSelected = await page.evaluate(`
      (() => {
        const card = [...document.querySelectorAll("button")]
          .find((button) => button.textContent?.includes("ECLGSOLD") && button.textContent?.includes("ECLGS OLD"));
        card?.click();
        return Boolean(card);
      })()
    `);
    assert.equal(eclgsTemplateSelected, true, "ECLGS OLD should appear as a reusable template");
    await waitFor(page, `document.body.innerText.includes("egs_application_detail") && document.body.innerText.includes("268 form fields")`, "ECLGS OLD schema preview");
    await clickButtonContaining(page, "Use this template");
    await waitFor(page, `document.body.innerText.includes("268 starter fields") && document.body.innerText.includes("6 mapped tables")`, "ECLGS OLD clone preview");
    await page.evaluate(`window.location.href = ${JSON.stringify(ADMIN_URL)}`);
    await waitFor(page, `location.pathname.endsWith("/admin/api-collection")`, "API collection admin page");
    await waitFor(page, `document.querySelector("h1")?.textContent?.includes("API collection")`, "API collection heading");

    originalApiConfig = await page.evaluate(`
      fetch("/api/schemes/${SCHEME_CODE}/api-collection").then(async (response) => {
        if (!response.ok) throw new Error("Could not read the original API collection");
        return response.json();
      })
    `);
    const publishedEndpointIds = originalApiConfig.modules.flatMap((module) =>
      module.status === "published"
        ? module.endpoints.filter((endpoint) => endpoint.status === "published").map((endpoint) => endpoint.id)
        : [],
    );
    assert.ok(
      ASSIGNED_ENDPOINT_IDS.every((endpointId) => publishedEndpointIds.includes(endpointId)),
      "The regression fixture must contain the three assigned published endpoints",
    );

    await page.evaluate(`
      (() => {
        const tab = [...document.querySelectorAll('[data-testid="api-collection-mli-tabs"] button')]
          .find((button) => button.textContent?.includes("State Bank of India"));
        if (!tab) throw new Error("State Bank of India assignment tab not found");
        tab.click();
      })()
    `);
    await waitFor(page, `Boolean(document.querySelector('[data-testid="mli-api-assignment-panel"]'))`, "SBI API assignment panel");
    await page.evaluate(`
      (() => {
        const assigned = new Set(${JSON.stringify(ASSIGNED_ENDPOINT_IDS)});
        for (const checkbox of document.querySelectorAll('input[data-testid^="mli-api-assignment-"]')) {
          const shouldBeChecked = assigned.has(checkbox.dataset.testid.replace("mli-api-assignment-", ""));
          if (checkbox.checked !== shouldBeChecked) checkbox.click();
        }
      })()
    `);
    await waitFor(
      page,
      `document.querySelector('[data-testid="mli-api-assignment-panel"]')?.textContent?.includes("3 assigned")`,
      "three assigned endpoint selections",
    );
    await clickButtonContaining(page, "Save access");
    await waitFor(page, `document.body.innerText.includes("MLI API access saved")`, "assignment save confirmation");

    await page.evaluate(`window.location.reload()`);
    await waitFor(page, `location.pathname.endsWith("/admin/api-collection")`, "API collection admin page after reload");
    await waitFor(page, `Boolean(document.querySelector('[data-testid="api-collection-mli-tabs"]'))`, "MLI tabs after admin reload");
    await page.evaluate(`
      (() => {
        const tab = [...document.querySelectorAll('[data-testid="api-collection-mli-tabs"] button')]
          .find((button) => button.textContent?.includes("State Bank of India"));
        if (!tab) throw new Error("State Bank of India assignment tab not found after reload");
        tab.click();
      })()
    `);
    await waitFor(page, `Boolean(document.querySelector('[data-testid="mli-api-assignment-panel"]'))`, "SBI assignment panel after reload");
    const persistedAssignments = await page.evaluate(`
      [...document.querySelectorAll('input[data-testid^="mli-api-assignment-"]')]
        .filter((checkbox) => checkbox.checked)
        .map((checkbox) => checkbox.dataset.testid.replace("mli-api-assignment-", ""))
        .sort()
    `);
    assert.deepEqual(
      persistedAssignments,
      [...ASSIGNED_ENDPOINT_IDS].sort(),
      "Admin endpoint assignments should persist after reload",
    );

    await page.evaluate(`window.location.href = ${JSON.stringify(APP_URL)}`);

    await waitFor(page, `location.pathname.endsWith("/login/mli")`, "MLI login page");
    await waitFor(page, `Boolean(document.querySelector('input[autocomplete="username"]'))`, "MLI login form");
    const originalSubmissions = await page.evaluate(`localStorage.getItem("ncgtc-scheme-submissions")`);

    const loginInputs = await page.evaluate(`[...document.querySelectorAll("input")].map((input) => input.type)`);
    assert.deepEqual(loginInputs, ["text", "password"], "MLI login should render username and password fields");
    await setField(page, 'input[autocomplete="username"]', "1001");
    await setField(page, 'input[autocomplete="current-password"]', "123");
    await clickButtonContaining(page, "Sign in");
    await waitFor(page, `location.pathname.endsWith("/mli-portal")`, "MLI portal after login");
    await waitFor(page, `document.querySelector('[data-testid="heading-mli-portal"]')?.textContent?.includes("Workspace overview")`, "MLI dashboard heading");

    const schemeOptions = await page.evaluate(`
      [...document.querySelectorAll('[data-testid="select-active-scheme"] option')]
        .map((option) => ({ value: option.value, label: option.textContent?.trim() }))
    `);
    assert.deepEqual(
      schemeOptions.map((option) => option.value),
      ["CGFEL", "CGSE"],
      "MLI 1001 should see only its assigned published schemes",
    );
    assert.equal(schemeOptions.some((option) => option.value === "CGFMU"), false, "Unassigned CGFMU must not be exposed");

    await page.evaluate(`document.querySelector('[data-testid="nav-scheme-submissions"]')?.click()`);
    await waitFor(page, `Boolean(document.querySelector('[data-testid="list-published-modules"]'))`, "published module list");
    const moduleButtons = await page.evaluate(`
      [...document.querySelectorAll('[data-testid^="button-module-"]')].map((button) => ({
        id: button.getAttribute("data-testid"),
        text: button.textContent?.trim(),
      }))
    `);
    assert.equal(moduleButtons.some((button) => button.id === "button-module-el-new-cg" && button.text.includes("Education guarantee intake")), true, "Published New CG module should load");
    assert.equal(moduleButtons.some((button) => button.id === "button-module-el-disbursement"), false, "Unassigned Disbursement module must not load");

    await page.evaluate(`document.querySelector('[data-testid="nav-api-reference"]')?.click()`);
    await waitFor(page, `Boolean(document.querySelector('[data-testid="section-mli-api-reference"]'))`, "MLI API reference");
    const referenceEndpointIds = await page.evaluate(`
      [...document.querySelectorAll('[data-testid^="api-reference-endpoint-"]')]
        .map((element) => element.getAttribute("data-testid").replace("api-reference-endpoint-", ""))
        .sort()
    `);
    assert.deepEqual(
      referenceEndpointIds,
      [...ASSIGNED_ENDPOINT_IDS].sort(),
      "MLI API reference should list only assigned published endpoints",
    );
    const expectedStatusCodes = originalApiConfig.modules
      .flatMap((module) => module.endpoints)
      .filter((endpoint) => ASSIGNED_ENDPOINT_IDS.includes(endpoint.id) && endpoint.status === "published")
      .flatMap((endpoint) => (endpoint.responseStatuses?.length ? endpoint.responseStatuses : [{ code: Number(endpoint.responseStatus.split(" ")[0]) || 200 }]))
      .map((status) => String(status.code))
      .sort();
    const visibleStatusCodes = await page.evaluate(`
      [...document.querySelectorAll('[data-testid^="api-reference-status-"]')]
        .map((element) => element.textContent?.trim().split(/\\s+/)[0])
        .sort()
    `);
    assert.deepEqual(visibleStatusCodes, expectedStatusCodes, "Assigned endpoint response status codes should remain visible");

    await page.evaluate(`window.location.href = ${JSON.stringify("http://localhost:80/mli/CGFEL/el-disbursement")}`);
    await waitFor(page, `location.pathname.endsWith("/mli/CGFEL/el-disbursement")`, "unassigned MLI module route");
    await waitFor(page, `document.body?.innerText.includes("not assigned to your MLI")`, "unassigned module access denial");
    assert.equal(
      await page.evaluate(`Boolean(document.querySelector('[data-testid="submission-form"]'))`),
      false,
      "An unassigned module route must not expose its submission form",
    );

    await page.evaluate(`window.location.href = ${JSON.stringify("http://localhost:80/mli-portal/CGFEL/el-new-cg")}`);
    await waitFor(page, `location.pathname.endsWith("/mli-portal/CGFEL/el-new-cg")`, "assigned MLI module route");
    await waitFor(page, `document.querySelector('[data-testid="heading-selected-module"]')?.textContent?.includes("Education guarantee intake")`, "New CG workspace");
    await clickButtonContaining(page, "Open entry form");
    await waitFor(page, `Boolean(document.querySelector('[data-testid="submission-form"]'))`, "New CG inline form");

    const fields = await page.evaluate(`
      [...document.querySelectorAll('[data-testid="submission-form"] input, [data-testid="submission-form"] select, [data-testid="submission-form"] textarea')]
        .map((element) => ({
          id: element.id,
          type: element.type || element.tagName.toLowerCase(),
          label: document.querySelector('label[for="' + element.id + '"]')?.textContent?.trim() || "",
          options: [...(element.options || [])].map((option) => option.value).filter(Boolean),
        }))
    `);
    assert.ok(fields.length > 0, "New CG entry form should contain contract fields");
    for (const field of fields) {
      const label = field.label.toLowerCase();
      const current = await page.evaluate(`
        (() => {
          const element = document.getElementById(${JSON.stringify(field.id)});
          return {
            type: element?.type || element?.tagName?.toLowerCase() || "",
            options: element instanceof HTMLSelectElement
              ? [...element.options].map((option) => option.value).filter(Boolean)
              : [],
          };
        })()
      `);
      const value = current.type === "number"
        ? label.includes("tenure")
          ? "12"
          : label.includes("first disbursement")
            ? "100000"
            : label.includes("margin") || label.includes("rate") || label.includes("interest")
              ? "10"
              : "250000"
        : current.type === "date"
          ? "2026-09-22"
          : current.type === "email"
            ? "regression@example.com"
            : current.type === "tel"
              ? "9876543210"
          : current.type === "select-one"
            ? current.options[0]
            : label.includes("pan")
              ? "ABCDE1234F"
              : label.includes("name")
                ? "Automated Regression Borrower"
                : "Regression-MLI-1001";
      if (current.type === "select-one" && !value) throw new Error(`No active option is available for ${field.label}`);
      await setField(page, `#${field.id}`, value);
      await page.evaluate(`new Promise((resolve) => setTimeout(resolve, 50))`);
    }
    const beforeCount = Number(await page.evaluate(`document.querySelector('[data-testid="text-submission-count"]')?.textContent?.trim() || "0"`));
    await page.evaluate(`document.querySelector('[data-testid="submission-form"] button[type="submit"]')?.click()`);
    try {
      await waitFor(page, `!document.querySelector('[data-testid="submission-workspace"]')`, "entry form to close after submit");
    } catch (error) {
      const workspaceText = await page.evaluate(`document.querySelector('[data-testid="submission-workspace"]')?.innerText || "workspace not found"`);
      throw new Error(`${error.message}; workspace: ${workspaceText}`);
    }
    await waitFor(page, `document.body.innerText.includes("Entry submitted")`, "submission success toast");
    const afterSubmitCount = Number(await page.evaluate(`document.querySelector('[data-testid="text-submission-count"]')?.textContent?.trim() || "0"`));
    assert.equal(afterSubmitCount, beforeCount + 1, "Submitting the form should increment the submission record count");
    const calculatedValues = await page.evaluate(`
      (() => {
        const records = JSON.parse(localStorage.getItem("ncgtc-scheme-submissions") || "[]");
        const record = records.find((item) => item.values?.name === "Automated Regression Borrower");
        return { enddt: record?.values?.enddt, outamt: record?.values?.outamt };
      })()
    `);
    assert.equal(calculatedValues.enddt, "2027-09-22", "Loan end date should be sanction date plus 12 months");
    assert.equal(Number(calculatedValues.outamt), 150000, "Balance should equal sanctioned amount minus first disbursement");

    await page.evaluate(`window.location.reload()`);
    await waitFor(page, `location.pathname.endsWith("/mli-portal") || location.pathname.includes("/mli-portal/")`, "MLI portal after reload");
    await waitFor(page, `document.querySelector('[data-testid="heading-selected-module"]')?.textContent?.includes("Education guarantee intake")`, "New CG workspace after reload");
    await waitFor(page, `Boolean(document.querySelector('[data-testid="text-submission-count"]'))`, "submission count after reload");
    const afterReloadCount = Number(await page.evaluate(`document.querySelector('[data-testid="text-submission-count"]')?.textContent?.trim() || "0"`));
    assert.equal(afterReloadCount, afterSubmitCount, "Submission should persist through the existing localStorage path after reload");

    await page.evaluate(`document.querySelector('[data-testid="nav-submission-history"]')?.click()`);
    await waitFor(page, `Boolean(document.querySelector('[data-testid="section-mli-submission-history"]'))`, "MLI response history");
    assert.equal(
      await page.evaluate(`document.querySelectorAll('[data-testid="section-mli-submission-history"] tbody tr').length > 0`),
      true,
      "MLI response history should list its saved submissions",
    );
    await clickButtonContaining(page, "View details");
    await waitFor(page, `document.querySelector('[role="dialog"]')?.innerText?.includes("Submitted response details")`, "MLI response details");
    assert.equal(
      await page.evaluate(`document.querySelector('[role="dialog"]')?.innerText?.includes("Automated Regression Borrower")`),
      true,
      "MLI response detail should show submitted form values",
    );

    await page.evaluate(`
      (() => {
        const original = ${JSON.stringify(originalSubmissions)};
        if (original === null) localStorage.removeItem("ncgtc-scheme-submissions");
        else localStorage.setItem("ncgtc-scheme-submissions", original);
      })()
    `);
    console.log(`MLI API visibility regression passed: ${referenceEndpointIds.length} assigned endpoints persisted; ${visibleStatusCodes.length} response statuses visible; unassigned module denied.`);
  } finally {
    if (page && originalApiConfig) {
      try {
        const allPublishedEndpointIds = originalApiConfig.modules.flatMap((module) =>
          module.status === "published"
            ? module.endpoints.filter((endpoint) => endpoint.status === "published").map((endpoint) => endpoint.id)
            : [],
        );
        const restoredAssignments = {
          ...(originalApiConfig.mliAssignments || {}),
          [MLI_ID]: originalApiConfig.mliAssignments?.[MLI_ID] || allPublishedEndpointIds,
        };
        await page.evaluate(`
          fetch("/api/schemes/${SCHEME_CODE}/api-collection", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ mliAssignments: ${JSON.stringify(restoredAssignments)} }),
          }).then((response) => {
            if (!response.ok) throw new Error("Could not restore API assignments");
          })
        `);
      } catch (error) {
        console.warn(`Could not restore API assignments after regression: ${error.message}`);
      }
    }
    if (page && originalSharedMasters !== undefined) {
      await page.evaluate(`
        (() => {
          const original = ${JSON.stringify(originalSharedMasters)};
          if (original === null) localStorage.removeItem("ncgtc-shared-masters");
          else localStorage.setItem("ncgtc-shared-masters", original);
        })()
      `).catch(() => {});
    }
    page?.close();
    browser.kill("SIGTERM");
    await new Promise((resolve) => browser.once("exit", resolve));
    await rm(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

main().catch((error) => {
  console.error(`MLI portal regression failed: ${error.stack || error.message}`);
  process.exitCode = 1;
});