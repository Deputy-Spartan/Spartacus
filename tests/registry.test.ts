// Checks that the lists everything is built from still agree with each other:
// the sidebar groups, the module switches, the guides and the pages on disk.
// These are the mistakes that don't fail a build but leave a page unreachable,
// a module with no switch, or a test channel with no card.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  TOOL_GUIDE,
  MODULE_KEYS,
  MODULE_KEY_TO_HREF,
  MODULE_LABELS,
  NAV_MODULE_KEYS,
  NAV_SECTIONS,
  OWNER_NAV_SECTION,
  PAGE_GUIDES,
  RETIRED_NAV_SECTIONS,
  SERVER_TOOL_TABS,
  TEST_GUIDES,
  TOOL_SETTINGS,
  UNLISTED_MODULES,
  navSectionForPath,
  slugifyModuleLabel,
} from "../packages/shared";

const ROOT = join(__dirname, "..");
const groups = NAV_SECTIONS.filter((s) => s.section);
const pages = groups.flatMap((s) => s.items);
const everyItem = [...NAV_SECTIONS, OWNER_NAV_SECTION].flatMap((s) => s.items);

test("every page is listed once", () => {
  const hrefs = everyItem.map((i) => i.href);
  assert.deepEqual(
    hrefs,
    [...new Set(hrefs)],
    "a page is in the sidebar twice",
  );
  const labels = pages.map((i) => i.label);
  assert.deepEqual(labels, [...new Set(labels)], "two pages share a name");
});

test("every group has a name, an icon and a description of its own", () => {
  const names = groups.map((s) => s.section);
  assert.deepEqual(names, [...new Set(names)]);
  const icons = groups.map((s) => s.icon);
  assert.deepEqual(icons, [...new Set(icons)], "two groups share an icon");
  for (const s of groups) {
    assert.ok(s.icon, `${s.section} has no icon`);
    assert.ok(s.description, `${s.section} has no description`);
    assert.ok(s.items.length > 0, `${s.section} is empty`);
  }
});

test("a retired group name isn't in use", () => {
  for (const name of RETIRED_NAV_SECTIONS)
    assert.ok(
      !groups.some((s) => s.section === name),
      `${name} is both retired and current`,
    );
});

test("every page's module is a real module", () => {
  for (const item of everyItem)
    if (item.moduleKey)
      assert.ok(
        (MODULE_KEYS as readonly string[]).includes(item.moduleKey),
        `${item.label}: ${item.moduleKey}`,
      );
});

test("every module has a name", () => {
  for (const key of MODULE_KEYS)
    assert.ok(MODULE_LABELS[key], `${key} has no label`);
});

test("every module can be switched on from somewhere", () => {
  const reachable = new Set<string>([
    ...Object.values(NAV_MODULE_KEYS),
    ...UNLISTED_MODULES.map((m) => m.key),
    ...Object.keys(MODULE_KEY_TO_HREF),
  ]);
  // Switched from inside another page, or not built into the dashboard yet.
  const elsewhere = new Set(["MODMAIL", "SCHEDULED_MESSAGES"]);
  const missing = MODULE_KEYS.filter(
    (k) => !reachable.has(k) && !elsewhere.has(k),
  );
  assert.deepEqual(
    missing,
    [],
    "modules with no page, no Modules-page switch and no hub tab",
  );
});

test("every page in the sidebar exists", () => {
  for (const item of everyItem) {
    if (!item.href) continue;
    const file = join(
      ROOT,
      "apps/web/app/dashboard/[guildId]",
      item.href,
      "page.tsx",
    );
    assert.ok(
      existsSync(file),
      `${item.label} points at ${item.href}, which has no page`,
    );
  }
});

test("every page has a guide and a test card", () => {
  const noGuide = pages.filter((i) => !PAGE_GUIDES[i.href]).map((i) => i.href);
  const noTest = pages.filter((i) => !TEST_GUIDES[i.href]).map((i) => i.href);
  assert.deepEqual(noGuide, [], "pages with no guide");
  assert.deepEqual(noTest, [], "pages with no test card");
});

test("every Server Tools tab has a panel, a guide, a test card and real tool switches", () => {
  const panel = join(
    ROOT,
    "apps/web/app/dashboard/[guildId]/server-tools/page.tsx",
  );
  assert.ok(existsSync(panel), "the Server Tools page is missing");
  const keys = SERVER_TOOL_TABS.map((t) => t.key);
  assert.deepEqual(keys, [...new Set(keys)], "two tabs share a key");
  for (const t of SERVER_TOOL_TABS) {
    for (const k of t.tools)
      assert.ok(k in TOOL_SETTINGS, `${t.tab}: ${k} is not a tool setting`);
    if (!t.page) continue;
    assert.ok(PAGE_GUIDES[t.href], `${t.label} has no guide`);
    assert.ok(TEST_GUIDES[t.href], `${t.label} has no test card`);
    assert.ok(
      !everyItem.some((i) => i.href === t.href),
      `${t.label} is both a tab and a menu page`,
    );
    assert.match(slugifyModuleLabel(t.label), /^[a-z0-9-]{1,100}$/);
  }
});

test("a page's path finds its group", () => {
  assert.equal(navSectionForPath("/cases")?.section, "Safety");
  assert.equal(navSectionForPath("/tickets/123")?.section, "Community");
  assert.equal(navSectionForPath("/stream-extras")?.section, "Streaming");
  assert.equal(navSectionForPath("/economy-hub")?.section, "Fun & Rewards");
  assert.equal(
    navSectionForPath("/economy"),
    null,
    "/economy must not match /economy-hub",
  );
  assert.equal(navSectionForPath(""), null);
  assert.equal(navSectionForPath("/modules"), null);
});

test("channel names made from page names are valid in Discord", () => {
  for (const item of pages) {
    const slug = slugifyModuleLabel(item.label);
    assert.match(slug, /^[a-z0-9-]{1,100}$/, `${item.label} -> ${slug}`);
  }
});

test("the setup guide covers 100 tools, each in a real Server Tools tab with steps", () => {
  assert.equal(TOOL_GUIDE.length, 100);
  const tabs = new Set(SERVER_TOOL_TABS.map((t) => t.key));
  for (const g of TOOL_GUIDE) {
    assert.ok(tabs.has(g.tab), `${g.name}: unknown tab ${g.tab}`);
    assert.ok(
      g.steps.length > 0 && g.what && g.best,
      `${g.name}: missing text`,
    );
  }
  for (const t of SERVER_TOOL_TABS)
    assert.equal(
      TOOL_GUIDE.filter((g) => g.tab === t.key).length,
      10,
      `${t.key} should have 10`,
    );
});
