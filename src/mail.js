function run(argv) {
  const p = JSON.parse(argv[0]),
    mail = Application("Mail"),
    rows = [],
    accounts = [],
    warnings = [];
  function safe(fn, fallback) {
    try {
      const v = fn();
      return v == null ? fallback : v;
    } catch (e) {
      if (e.errorNumber === -1743) throw e;
      return fallback;
    }
  }
  const all = mail.accounts();
  for (const a of all) {
    const account = String(a.id());
    if (p.account && p.account !== account) continue;
    if (p.id && !p.id.startsWith(account + "|")) continue;
    const name = a.name(),
      host = safe(() => a.serverName(), ""),
      google =
        /(^|\.)(gmail|googlemail)\.com$/i.test(host) ||
        safe(
          () =>
            a
              .emailAddresses()
              .some((x) => /@(gmail|googlemail)\.com$/i.test(x)),
          false,
        ) ||
        /^(gmail|google)$/i.test(name);
    const enabled = safe(() => a.enabled(), true);
    const info = {
      id: account,
      name,
      google,
      enabled,
      address: safe(() => a.emailAddresses()[0], ""),
    };
    accounts.push(info);
    if (p.op === "accounts") continue;
    const selected = p.account ? account === p.account : google;
    if (
      p.op === "list" || p.op === "folders"
        ? !selected
        : !p.id.startsWith(account + "|")
    )
      continue;
    if (!enabled) {
      warnings.push(name + " 已停用");
      continue;
    }
    if (p.force) {
      try {
        mail.synchronize({ with: a });
      } catch (e) {
        warnings.push(name + " 無法觸發同步，請在郵件按 ⌘⇧N");
      }
    }
    const category = p.folder || "inbox",
      boxes = [],
      custom = [],
      tree = [];
    const patterns = {
      inbox:
        /^(inbox|收件匣|收件箱|受信箱|받은 편지함|boîte de réception|posteingang|bandeja de entrada)$/i,
      sent: /^(sent( mail| messages| items)?|寄件備份|已寄出(郵件)?|已发送(邮件)?|寄件匣)$/i,
      drafts: /^(drafts?|草稿(箱|匣)?)$/i,
      archive: /^(all mail|archive(s)?|所有郵件|所有邮件|封存|归档)$/i,
      junk: /^(junk( mail)?|spam|垃圾郵件|垃圾邮件|廣告郵件)$/i,
      trash:
        /^(trash|deleted (items|messages)|垃圾桶|已刪除(的郵件)?|已删除(邮件)?|垃圾箱)$/i,
    };
    function visit(container, path) {
      if (path.length > 6 || tree.length >= 300) return;
      const children = safe(() => container.mailboxes(), []);
      for (const b of children) {
        const label = safe(() => b.name().trim(), "");
        if (!label || tree.length >= 300) continue;
        const parts = path.concat([label]),
          full = parts.join("/");
        if (tree.indexOf(full) >= 0) continue;
        tree.push(full);
        const base = label.split("/").pop();
        const standard = Object.keys(patterns).find((k) =>
          patterns[k].test(base),
        );
        if (category === "custom:" + full || category === standard)
          boxes.push(b);
        if (!standard && !/^\[(gmail|google mail)\]$/i.test(label))
          custom.push(full);
        if (
          p.op === "folders" ||
          (p.op === "list" && p.discover) ||
          category.indexOf("custom:") === 0 ||
          (!standard && category !== "inbox")
        )
          visit(b, parts);
      }
    }
    if (category === "inbox" && p.op !== "folders" && !p.discover) {
      const direct = safe(() => a.mailboxes.byName("INBOX"), null);
      if (direct && safe(() => direct.messages.length, 0) > 0)
        boxes.push(direct);
    }
    if (!boxes.length) visit(a, []);
    if (p.discover || p.op === "folders") info.folders = custom;
    if (p.op === "folders") continue;
    if (!boxes.length && category === "inbox" && a.mailboxes.byName)
      boxes.push(a.mailboxes.byName("INBOX"));
    let messages,
      count = -1;
    for (const b of boxes) {
      const n = safe(() => b.messages.length, -1);
      if (n > count) {
        messages = b.messages;
        count = n;
      }
    }
    if (count <= 0 && category === "inbox") {
      const children = safe(() => mail.inbox.mailboxes(), []);
      for (const b of children) {
        if (safe(() => String(b.account().id()), "") !== account) continue;
        const n = safe(() => b.messages.length, -1);
        if (n > count) {
          messages = b.messages;
          count = n;
        }
      }
    }
    info.count = count;
    if (count < 0) {
      warnings.push(name + " 找不到所選信箱，請確認 Apple 郵件已上線");
      continue;
    }
    if (!count) {
      warnings.push(name + " 的所選信箱目前為空");
      continue;
    }
    if (p.op === "list") {
      let skipped = 0;
      const offset = p.offset || 0;
      for (
        let i = offset;
        i < Math.min(40, count, offset + (p.limit || 40));
        i++
      ) {
        try {
          const m = messages[i],
            id = m.id(),
            start =
              safe(() => m.dateReceived().getTime(), 0) ||
              safe(() => m.dateSent().getTime(), 0);
          rows.push({
            id: account + "|" + id,
            folder: category,
            source: safe(() => m.sender(), name) || name,
            title: safe(() => m.subject(), "") || "無主旨",
            start,
            done: safe(() => m.readStatus(), false),
            star: safe(() => m.flaggedStatus(), false),
          });
        } catch (e) {
          skipped++;
        }
      }
      if (skipped) warnings.push(name + " 有 " + skipped + " 封無法讀取");
    } else {
      const id = p.id.slice(account.length + 1),
        m = messages.byId(Number(id));
      if (String(m.id()) !== id) throw Error("郵件已移動");
      if (p.op === "body") {
        const content = safe(() => m.content(), "");
        if (!content)
          throw Error("Apple 郵件尚未下載內文，請重試或在郵件中開啟");
        return JSON.stringify(String(content).slice(0, 80000));
      }
      if (p.op === "open") {
        mail.open(m);
        mail.activate();
      }
      if (p.op === "read") m.readStatus = p.value;
      if (p.op === "star") m.flaggedStatus = p.value;
      if (p.op === "reply") {
        mail.reply(m, { openingWindow: true });
        mail.activate();
      }
      return "true";
    }
  }
  if (p.op === "accounts" || p.op === "folders")
    return JSON.stringify({ accounts, rows, warnings });
  if (p.op !== "list") throw Error("找不到該郵件");
  if (!accounts.length)
    warnings.push("Apple 郵件沒有帳號，請先在「郵件」加入 Google 帳號");
  else if (!accounts.some((a) => (p.account ? a.id === p.account : a.google)))
    warnings.push("未辨識到 Gmail，請從上方選擇已登入的帳號");
  return JSON.stringify({ accounts, rows, warnings });
}
