const fs = require("fs"),
  vm = require("vm");
const source = fs
  .readFileSync("test-ui.cjs", "utf8")
  .split("    `\n(async()=>")[0];
let calls = 0,
  parse = 0,
  draw = 0;
const accounts = ["A", "B"].map((id) => ({
  id,
  name: id,
  enabled: true,
  google: true,
  count: 8,
}));
async function fake(cmd, { p }) {
  if (cmd !== "bridge") return null;
  if (p.op !== "list") return { accounts };
  calls++;
  await new Promise((r) => setTimeout(r, 100));
  const json = JSON.stringify({
    accounts,
    warnings: [],
    rows: Array.from({ length: 8 }, (_, i) => ({
      id: p.account + "|" + i,
      source: "Example",
      title: "Test",
      folder: "inbox",
      start: Date.now() - i,
    })),
  });
  const t = performance.now(),
    obj = JSON.parse(json);
  parse += performance.now() - t;
  return obj;
}
const bench = `
window.__TAURI__={core:{invoke:fake}}
mode="mail";enabled=["mail"];mailAccounts=accounts;data={event:[],task:[],mail:[]}
const oldRender=render
render=()=>{const t=performance.now();oldRender();record(performance.now()-t)}
async function runSwitch(id){
 switchAccounts([id])
 while(data.mail.length!==8||data.mail[0].accountId!==id)await pause()
}
`;
eval(
  source +
    "bench,Object.assign(env,{accounts,performance,fake,record:t=>draw+=t,pause:()=>new Promise(r=>setTimeout(r,1))}));global.run=env.runSwitch",
);
(async () => {
  await run("A");
  await run("B");
  calls = draw = parse = 0;
  const cpu = process.cpuUsage(),
    times = [];
  for (let i = 0; i < 20; i++) {
    const t = performance.now();
    await run(i % 2 ? "B" : "A");
    times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  console.log({
    calls,
    median: times[9],
    p95: times[18],
    draw: draw / 20,
    parse: parse / 20,
    cpu: process.cpuUsage(cpu),
    rss: process.memoryUsage().rss,
  });
})();
