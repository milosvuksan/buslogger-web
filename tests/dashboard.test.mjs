import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("web app has every app tab plus the community section", async () => {
  const shell = await read("app/components/BusLoggerApp.tsx");
  for (const label of ["Overview", "Rides", "Stats", "Community", "Settings"]) assert.match(shell, new RegExp(`label: "${label}"`));
  assert.match(await read("app/components/Rides.tsx"), /Merge into…/);
  assert.match(await read("app/components/Rides.tsx"), /Import from JSON/);
  assert.match(await read("app/components/Settings.tsx"), /Version history/);
  assert.match(await read("app/components/Community.tsx"), /Leaderboard/);
});

test("deletion conflicts can be resolved from the web", async () => {
  const settings = await read("app/components/Settings.tsx");
  assert.match(settings, /resolveConflict\(id, choice\)/);
  assert.match(settings, /"delete"/);
});

test("PocketBase proxy only forwards the endpoints the site uses", async () => {
  const route = await read("app/api/pocketbase/[...path]/route.ts");
  assert.match(route, /ALLOWED/);
  assert.doesNotMatch(route, /_superusers/);
});

test("public hooks keep helpers in a required lib module", async () => {
  const hooks = await read("pocketbase/pb_hooks/findmybus_web.pb.js");
  assert.match(hooks, /require\(`\$\{__hooks\}\/lib\/findmybus_web\.js`\)/);
  assert.doesNotMatch(hooks, /^function /m);
});

test("project uses the standard self-hosted Next.js runtime", async () => {
  assert.match(await read("package.json"), /"next": "16\.2\.6"/);
  await assert.rejects(access(new URL("../vite.config.ts", import.meta.url)));
});
