// Exercise the demo with minimal DOM stubs and no Apple account access.
const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const elements = new Map();
function elem() {
  return {
    dataset: {},
    value: "",
    set innerHTML(v) {
      this.markup = v;
      if (v.includes("<strong></strong><button")) this.children = [{}, {}, {}];
    },
    get innerHTML() {
      return this.markup || "";
    },
    style: { setProperty() {} },
    setAttribute() {},
    querySelectorAll() {
      return [];
    },
    children: [],
    insertAdjacentHTML() {},
    append(...x) {
      this.children.push(...x);
    },
    querySelector: get,
    focus() {},
    showModal() {},
    close() {},
  };
}
function get(s) {
  if (!elements.has(s)) elements.set(s, elem());
  return elements.get(s);
}
const env = {
  assert,
  localStorage: { language: process.argv[2] === "en" ? "en" : "zh-Hant" },
  document: {
    querySelector: get,
    querySelectorAll: () => [],
    createElement: elem,
  },
  window: {
    addEventListener() {},
    location: { reloadCount: 0, reload() { this.reloadCount++; } },
  },
  setInterval() {},
  clearTimeout() {},
  setTimeout() {},
  console,
};
vm.runInNewContext(
  fs.readFileSync("ui/i18n.js", "utf8") +
    "\n" +
    fs.readFileSync("ui/time.js", "utf8") +
    "\n" +
    fs.readFileSync("ui/smart.js", "utf8") +
    "\n" +
    fs.readFileSync("ui/workspace.js", "utf8") +
    "\n" +
    fs.readFileSync("ui/accounts.js", "utf8") +
    "\n" +
    fs.readFileSync("ui/sync.js", "utf8") +
    "\n" +
    fs.readFileSync("ui/updates.js", "utf8") +
    "\n" +
    fs.readFileSync("ui/app.js", "utf8") +
    `
(async()=>{
assert.equal(flat().length,6);
const e=data.event[0];hidden.add(e.sourceId);assert(!flat().includes(e));hidden.clear();
day=new Date(2028,1,1);month=true;drawMonth();assert.equal($('.monthgrid').children.length,29);
edit('event',e);$("#start").value=local(e.start);$("#end").value=local(e.end);assert.equal($('#target').value,e.sourceId);
$('.lengths').children[4].onclick();
assert.equal(+new Date($('#end').value)-e.start,90*60000);
$('.reels').children[2].onwheel({deltaY:28,preventDefault(){}});
assert.equal(+new Date($('#start').value),e.start+60000);
assert.equal(+new Date($('#end').value),e.start+91*60000);
const track=$('#track');track.getBoundingClientRect=()=>({left:0,width:96});track.setPointerCapture=()=>{};
track.onpointerdown({clientX:44});track.onpointermove({clientX:50});track.onpointerup({clientX:50});
assert.equal($('#start').value.slice(-5),'11:00');assert.equal($('#end').value.slice(-5),'12:30');
$('#target').value=sources.event[1].id;
await $('form').onsubmit({preventDefault(){}});
assert.equal(e.sourceId,sources.event[1].id);
edit('task',data.task[0]);$('#precision').value='none';$('#precision').onchange();
await $('form').onsubmit({preventDefault(){}});
assert.equal(data.task[0].start,0);
mode='event';month=false;agenda="3";day=new Date(2026,11,31);render();
assert.equal($('#trio').children.length,3);
assert.equal(key(shiftDate(day,1)),"2027-01-01");
$('#rightDay').onclick();assert.equal(key(day),"2027-01-01");
$('#miniToday').onclick();assert.equal(key(day),key(Date.now()));
const base=new Date(2026,11,28);
const events=[-1,0,29,30].map(n=>({start:+shiftDate(base,n),end:+shiftDate(base,n+1)}));
assert.equal(rangeRows(events,base,30).length,2);
assert.equal(rangeRows([{start:+shiftDate(base,-1),end:+shiftDate(base,1)}],base,3).length,1);
$('#one').onclick();assert.equal(agenda,'30');assert.equal($('#trio').hidden,true);
mode='mail';render();assert(!$('#folders').hidden);$('#add').onclick();assert($('#modal').innerHTML.includes('composer'));
assert.equal(mailCategory({title:"電子發票",source:"Shop"}),"transactions");
assert.equal(mailCategory({title:"限時優惠",source:"Shop"}),"promotions");
assert.equal(mailCategory({title:"驗證通知",source:"no-reply"}),"updates");
assert.equal(mailCategory({title:"午餐",source:"Lin"}),"primary");
registerCalendars([{id:"work",visible:true,color:"#fa6211"},{id:"holiday",visible:false,color:"#003355"}]);
assert(hidden.has("holiday"));assert(!hidden.has("work"));
assert.equal(accent({kind:"event",sourceId:"work"}),"#fa6211");
settings();assert($("#modal").innerHTML.includes('chooser'));
assert.equal($("#language").value,uiLanguage);
assert($("#modal").innerHTML.includes(uiLanguage === "en" ? "Connections & Settings" : "連接與設定"));
assert($("#query").placeholder.includes(uiLanguage === "en" ? "Search titles" : "搜尋標題"));
const nextLanguage = uiLanguage === "en" ? "zh-Hant" : "en";
$("#language").onchange({ target: { value: nextLanguage } });
assert.equal(localStorage.language,nextLanguage);
assert.equal(window.location.reloadCount,1);
const d="2026-12-31";
let times=slotBounds(d,60,54,3600000);assert.equal(local(times[0]),d+"T13:30");assert.equal(local(times[1]),d+"T15:00");
times=slotBounds(d,95,95,3600000);assert.equal(local(times[1]),"2027-01-01T00:45");
times=slotBounds(d,87,96,0);assert.equal(local(times[1]),"2027-01-01T00:00");
let calls=0;window.__TAURI__={core:{invoke:async()=>{calls++;return {rows:[],sources:[],authMs:0,queryMs:1}}}};
enabled=["event"];mode="all";day=new Date(2026,11,1);
await load("event");for(let i=2;i<25;i++)choose(new Date(2026,11,i));assert.equal(calls,1);
await load("event",true);assert.equal(calls,2);choose(new Date(2027,0,1));assert.equal(calls,3);
const updateCalls = [];
window.__TAURI__.core.invoke = async (cmd, params) => {
  updateCalls.push(cmd);
  if (cmd === "check_update") return "0.10.0";
  assert.equal(params.version, "0.10.0");
  throw new Error("Simulated download failure");
};
initUpdates();
await checkForUpdate();
assert.deepEqual(updateCalls, ["check_update"]);
assert($("#updates").textContent.includes("0.10.0"));
await $("#updates").onclick();
assert.equal($("#installUpdate").hidden, false);
assert.deepEqual(updateCalls, ["check_update", "check_update"]);
const originalWarn = console.warn;
try {
  console.warn = () => {};
  await $("#installUpdate").onclick();
} finally {
  console.warn = originalWarn;
}
assert.deepEqual(updateCalls, ["check_update", "check_update", "install_update"]);
assert.equal($("#closeUpdate").disabled, false);
assert.equal($("#modal").oncancel, null);
console.log('Time ranges, date cache, demo and update confirmation tests passed');
})()`,
  env,
);
