const assert = require("node:assert/strict"),
  vm = require("node:vm"),
  fs = require("node:fs");
vm.runInNewContext(
  fs.readFileSync("ui/smart.js", "utf8") +
    `
const now=new Date(2026,11,30,15), week={due:'week',flag:true,tag:'考研'};
const task=d=>({kind:'task',title:'閱讀 #考研',notes:'＃考研 #Economics',flagged:true,start:+new Date(2026,11,30+d,23,59)});
assert.equal(tagsOf(task(0)).join(','),'考研,economics');
for(const d of [-1,0,1,6,7])assert.equal(matchesTask(task(d),week,now),d>=0&&d<7);
assert(!matchesTask({...task(1),done:true},week,now));
assert(!matchesTask({...task(0),flagged:false},week,now));
assert(!matchesTask({...task(1),start:0},week,now));
const rows=[{id:'abcd'},{id:'z'}];assert.equal(bindFlags(rows,['x-apple-reminder://ABCD']),0);assert(rows[0].flagged&&!rows[1].flagged);
const today={...task(0),start:Date.now()},late={...today,start:Date.now()-86400000};
assert(urgent(today)&&!urgent({...today,done:true}));
assert(sortTask(today,late,{sort:'smart'})<0);
assert(sortTask(today,late,{sort:'date'})>0);
`,
  { assert },
);
const msg = {
  sender: () => "A",
  subject: () => "B",
  id: () => 1,
  dateReceived: () => new Date(),
  readStatus: () => false,
  flaggedStatus: () => false,
};
let sync = 0;
const box = { name: () => "收件匣", messages: [msg] },
  a = {
    id: () => "a",
    name: () => "Work",
    enabled: () => true,
    serverName: () => "imap.gmail.com",
    mailboxes: () => [box],
  };
const mail = {
  accounts: () => [a],
  synchronize: () => sync++,
  inbox: { mailboxes: () => [] },
};
function list(account) {
  return JSON.parse(
    vm.runInNewContext(
      fs.readFileSync("src/mail.js", "utf8") + ";run([args])",
      {
        Application: () => mail,
        args: JSON.stringify({ op: "list", force: true, account }),
      },
    ),
  );
}
assert.equal(list().rows.length, 1);
assert.equal(sync, 1);
a.serverName = () => "";
assert.equal(list().rows.length, 0);
assert.equal(list("a").rows.length, 1);
box.messages = [];
assert(list("a").warnings.length);
mail.inbox.mailboxes = () => [{ account: () => a, messages: [msg] }];
assert.equal(list("a").rows.length, 1);
mail.accounts = () => [];
assert(list().warnings.length);
console.log("Smart filters, flags, urgency and simulated Mail tests passed");
const sent = { name: () => "寄件備份", messages: [msg] },
  project = { name: () => "課程", messages: [msg] },
  root = { name: () => "[Gmail]", mailboxes: () => [sent], messages: [] };
a.mailboxes = () => [root, project];
mail.accounts = () => [a];
function folderTest(folder) {
  return JSON.parse(
    vm.runInNewContext(
      fs.readFileSync("src/mail.js", "utf8") + ";run([args])",
      {
        Application: () => mail,
        args: JSON.stringify({
          op: "list",
          account: "a",
          folder,
          discover: true,
        }),
      },
    ),
  );
}
assert.equal(folderTest("sent").rows[0].folder, "sent");
assert(folderTest("inbox").accounts[0].folders.includes("課程"));
assert.equal(folderTest("custom:課程").rows.length, 1);
