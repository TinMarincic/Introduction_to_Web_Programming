import { test, expect } from "@playwright/test";
import fs from "node:fs";
import { createRequire } from "node:module";
import { installMockApi, loginAs } from "../mock-api.mjs";
import { gotoView } from "./helpers.mjs";

const require = createRequire(import.meta.url);
const AXE = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

const PAGES = [["home"], ["about"], ["team"], ["reviews"], ["services"], ["contact"], ["sign_in"], ["register"],
  ["forgot_password"], ["booking", "user"], ["admin_panel", "admin"], ["instructor_panel", "instructor"]];

for (const [view, role] of PAGES) {
  test(`accessibility: ${view}${role ? " as " + role : ""} has no serious or critical axe violations`, async ({ page }) => {
    await installMockApi(page);
    if (role) await loginAs(page, role);
    await gotoView(page, view);
    await page.waitForTimeout(500);
    await page.evaluate(AXE); // evaluated over CDP: the page CSP (rightly) blocks injected inline scripts
    const result = await page.evaluate(async () => {
      // eslint-disable-next-line no-undef
      const r = await axe.run(document, { resultTypes: ["violations"], rules: { "color-contrast": { enabled: true } } });
      return r.violations.filter((v) => v.impact === "serious" || v.impact === "critical")
        .map((v) => `${v.id} (${v.impact}): ${v.help} -> ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
    });
    expect(result).toEqual([]);
  });
}
