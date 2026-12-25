const fs = require("fs"),
  vm = require("vm"),
  assert = require("node:assert/strict");
let mode = "normal",
  release;
const accounts = ["A", "B"].map((id) => ({
  id,
  name: id,
  address: id + "@example.com",
  google: true,
  enabled: true,
  count: 1,
}));
const ctx = {
  assert,
  controls() {},
  updateStatus() {},
  invoke: async () => null,
  mailAccounts: accounts,
  enabled: ["mail"],
  data: {},
  revisions: {},
  mode: "mail",
  folder: "inbox",
  loading: {},
  errors: {},
  localStorage: {},
  clock: () => "",
  render() {},
  mailSidebar() {},
  notice() {},
  console,
  bridge: async (p) => {
    if (p.op === "folders" || p.op === "accounts") return { accounts };
    if (p.account === "B" && mode === "error") throw Error("timeout");
    if (p.account === "A" && mode === "slow")
      await new Promise((r) => (release = r));
    return {
      accounts,
      rows: [{ id: p.account + "|1", folder: "inbox" }],
      warnings: [],
    };
  },
};
const run = (src) => vm.runInContext(src, ctx);
vm.createContext(ctx);
run(
  fs.readFileSync("ui/i18n.js", "utf8") +
    "\n" +
    fs.readFileSync("ui/accounts.js", "utf8") +
    "\n" +
    fs.readFileSync("ui/sync.js", "utf8"),
);
(async () => {
  await run("fetchMailbox(false)");
  assert.equal(ctx.data.mail.length, 2);
  await run('scope=["B"];fetchMailbox(false)');
  assert.equal(ctx.data.mail.length, 1);
  assert.equal(ctx.data.mail[0].accountId, "B");
  mode = "error";
  ctx.data.mail = [];
  await run('scope="all";fetchMailbox(true)');
  assert.equal(ctx.data.mail.length, 2);
  assert.equal(ctx.data.mail[0].accountId, "A");
  assert(ctx.mailWarnings.length);
  mode = "slow";
  const first = run('scope=["A"];fetchMailbox(true)');
  while (!release) await new Promise((r) => setImmediate(r));
  await run('scope=["B"];fetchMailbox(false)');
  while (!release) await new Promise((r) => setImmediate(r));
  release();
  await first;
  assert.equal(ctx.data.mail.length, 1);
  assert.equal(ctx.data.mail[0].accountId, "B");
  ctx.bridge = async (p) =>
    p.op !== "list"
      ? { accounts }
      : {
          accounts: [{ id: p.account, count: 16 }],
          warnings: [],
          rows: Array.from({ length: 8 }, (_, i) => ({
            id: p.account + "|" + (i + p.offset),
            folder: "inbox",
          })),
        };
  await run('scope="all";fetchMailbox(true)');
  assert.equal(ctx.data.mail.length, 16);
  assert(run("hasOlderMail()"));
  await run("fetchMailbox(false,true)");
  assert.equal(ctx.data.mail.length, 32);
  assert(!run("hasOlderMail()"));
  await run("fetchMailbox(false)");
  assert.equal(ctx.data.mail.length, 32);
  let checks = 0;
  ctx.bridge = async (p) => {
    assert.equal(p.op, "list");
    checks++;
    assert.equal(p.known.length, 16);
    return {
      accounts: [{ id: p.account, count: 16 }],
      warnings: [],
      rows: p.known.map((id) => ({
        id: p.account + "|" + id,
        partial: true,
        done: true,
        star: true,
      })),
    };
  };
  await run("for(const s of snapshots.values())s.at=1;fetchMailbox(false)");
  assert.equal(checks, 2);
  assert(ctx.data.mail.every((x) => x.done && x.star && x.folder === "inbox"));
  ctx.invoke = async (cmd, { p }) =>
    p.op === "directory"
      ? accounts
      : {
          rows: [{ id: p.account + "|1", folder: "inbox" }],
          count: 1,
          at: Date.now(),
        };
  ctx.bridge = async (p) => {
    assert.equal(p.op, "accounts");
    assert.equal(ctx.data.mail.length, 2);
    throw Error("offline");
  };
  await run(
    "snapshots.clear();data.mail=[];mailAccounts=[];directoryChecked=0;fetchMailbox(false)",
  );
  assert.equal(ctx.data.mail.length, 2);
  assert(ctx.mailWarnings.some((w) => w.includes("offline")));
  console.log(
    "Combined, separate, partial failure and stale response tests passed",
  );
})();
