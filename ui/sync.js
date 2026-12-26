// Snapshots are keyed by Mail's stable account identifier and folder.
const snapshots = new Map(),
  inFlight = new Map(),
  writes = new Map();
let mailView = Date.now(),
  directoryChecked = 0,
  cacheProblem = "",
  mailTiming = {};
const keyFor = (a, f) => JSON.stringify([a.id, f]);
function once(k, fn) {
  if (!inFlight.has(k))
    inFlight.set(
      k,
      fn().finally(() => inFlight.delete(k)),
    );
  return inFlight.get(k);
}
async function cacheCall(p) {
  const start = Date.now();
  try {
    return await invoke("local_cache", { p });
  } catch (e) {
    cacheProblem = tr("本機快取不可用 · ") + localizeError(e);
    return null;
  } finally {
    mailTiming[tr("SQLite 往返")] = Date.now() - start;
  }
}
function remember(k, s) {
  snapshots.delete(k);
  snapshots.set(k, s);
  if (snapshots.size > 24) snapshots.delete(snapshots.keys().next().value);
}
function showLocal() {
  data.mail = selectedAccounts().flatMap((a) => {
    const s = snapshots.get(keyFor(a, folder));
    if (!s) return [];
    mailTotals.set(a.id + "|" + folder, Math.min(40, s.count));
    return s.rows.map((x, i) => ({
      ...x,
      position: i + 1,
      kind: "mail",
      accountId: a.id,
      accountName: a.address || a.name,
    }));
  });
}
async function persist(a, f, s) {
  const k = keyFor(a, f);
  remember(k, s);
  const task = (writes.get(k) || Promise.resolve()).then(() =>
    cacheCall({ op: "put", account: a.id, folder: f, ...s }),
  );
  writes.set(k, task);
  await task;
  if (writes.get(k) === task) writes.delete(k);
}
async function patchMail(x, fields) {
  const a = { id: x.accountId },
    f = x.folder,
    s = snapshots.get(keyFor(a, f));
  if (!s) return;
  const row = s.rows.find((r) => r.id === x.id);
  if (row) {
    Object.assign(row, fields);
    await persist(a, f, s);
    const pending = inFlight.get("list" + keyFor(a, f));
    if (pending) {
      await pending.catch(() => {});
      const latest = snapshots.get(keyFor(a, f));
      const copy = latest?.rows.find((r) => r.id === x.id);
      if (copy && copy !== row) {
        Object.assign(copy, fields);
        await persist(a, f, latest);
        if (folder === f) showLocal();
      }
    }
  }
}
async function fetchMailbox(force, more = false) {
  const rev = (revisions.mail = (revisions.mail || 0) + 1),
    box = folder;
  const current = () =>
    rev === revisions.mail && enabled.includes("mail") && folder === box;
  let signature = JSON.stringify([mailAccounts, data.mail]);
  function publish() {
    if (!current()) return;
    showLocal();
    setFolders();
    const next = JSON.stringify([mailAccounts, data.mail]);
    if (next !== signature && (mode === "mail" || mode === "all")) {
      signature = next;
      render(mode === "mail");
    }
  }
  loading.mail = true;
  mailWarnings = [];
  delete errors.mail;
  mailProgress = tr("讀取本機信箱…");
  if (mode === "mail") controls();
  try {
    if (!mailAccounts.length) {
      const list = await once("directory", () =>
        cacheCall({ op: "directory" }),
      );
      if (!current()) return;
      if (list?.length) mailAccounts = list;
    }
    async function hydrate() {
      await Promise.all(
        selectedAccounts().map(async (a) => {
          const k = keyFor(a, box);
          if (snapshots.has(k)) return;
          const s = await once("db" + k, () =>
            cacheCall({ op: "get", account: a.id, folder: box }),
          );
          if (current() && s?.at && !snapshots.has(k)) remember(k, s);
        }),
      );
      publish();
    }
    await hydrate();
    if (!current()) return;
    if (
      force ||
      !mailAccounts.length ||
      Date.now() - directoryChecked > 300000
    ) {
      try {
        const info = await once("accounts", () =>
          bridge({ kind: "mail", op: "accounts" }),
        );
        if (!current()) return;
        mailAccounts = info.accounts;
        directoryChecked = Date.now();
        for (const k of snapshots.keys())
          if (!mailAccounts.some((a) => a.enabled && a.id === JSON.parse(k)[0]))
            snapshots.delete(k);
        await cacheCall({ op: "accounts", accounts: mailAccounts });
        if (!current()) return;
        await hydrate();
      } catch (e) {
        if (!current()) return;
        if (!mailAccounts.length) throw e;
        mailWarnings.push(localizeError(e));
      }
    }
    if (!current()) return;
    const targets = selectedAccounts();
    if (!targets.length)
      throw Error(
        mailAccounts.length
          ? tr("請在郵件工具列選擇帳號")
          : tr("Apple 郵件尚未加入帳號"),
      );
    mailProgress = tr("背景更新信箱…");
    if (mode === "mail") controls();
    await Promise.all(
      targets.map(async (a) => {
        const k = keyFor(a, box),
          s = snapshots.get(k);
        const offset = more ? s?.rows.length || 0 : 0;
        if (more && offset >= Math.min(40, s?.count || 0)) return;
        if (
          !force &&
          !more &&
          s &&
          Date.now() >= s.at &&
          Date.now() - s.at < 60000
        )
          return;
        try {
          await once("list" + k, async () => {
            const limit = more ? 8 : Math.max(8, s?.rows.length || 0);
            const start = Date.now();
            const r = await bridge({
              kind: "mail",
              op: "list",
              folder: box,
              account: a.id,
              offset,
              limit,
              force,
              known:
                !force && !more
                  ? s?.rows.slice(0, limit).map((x) => x.id.split("|").pop())
                  : undefined,
            });
            mailTiming[tr("郵件往返")] = Date.now() - start;
            if (r.providerMs != null) mailTiming[tr("來源")] = r.providerMs;
            if (r.parseUs != null) mailTiming[tr("解析")] = r.parseUs / 1000;
            const count = r.accounts.find((o) => o.id === a.id)?.count;
            if (
              !(count >= 0) ||
              r.rows.length !== Math.min(limit, Math.max(0, count - offset))
            )
              throw Error(r.warnings.join(" · ") || tr("信箱更新中，請重試"));
            const old = s?.rows || [];
            const incoming = r.rows.map((x, i) => {
              const prev = old[i + offset];
              if (x.partial && prev?.id !== x.id)
                throw Error(tr("索引變更，請重試"));
              if (x.partial) return { ...prev, done: x.done, star: x.star };
              return prev?.id === x.id && prev.snippet
                ? { ...x, snippet: prev.snippet }
                : x;
            });
            const stable =
              s?.count === count &&
              incoming.every((x, i) => old[i]?.id === x.id);
            const rows = more
              ? [...old, ...incoming]
              : stable
                ? [...incoming, ...old.slice(limit)]
                : incoming;
            if (
              new Set(rows.map((x) => x.id)).size !== rows.length ||
              (more && count !== s.count)
            )
              throw Error(tr("信箱內容變更，請先同步"));
            if (!mailAccounts.some((t) => t.enabled && t.id === a.id)) return;
            await persist(a, box, {
              rows,
              count,
              at: more ? s.at : Date.now(),
            });
          });
          publish();
        } catch (e) {
          if (current())
            mailWarnings.push((a.address || a.name) + " · " + localizeError(e));
        }
      }),
    );
    if (!current()) return;
    const times = targets
      .map((a) => snapshots.get(keyFor(a, box))?.at)
      .filter(Boolean);
    lastMail = times.length
      ? tr("Apple 郵件 · ") +
        clock(Math.min(...times)) +
        " · " +
        data.mail.length +
        tr(" 封")
      : "";
    if (cacheProblem) mailWarnings.push(cacheProblem);
    if (!data.mail.length && mailWarnings.length)
      errors.mail = mailWarnings.join(" · ");
    for (const a of targets) {
      if (more || (folderCache.has(a.id) && !force)) continue;
      once("folders" + a.id, () =>
        bridge({ kind: "mail", op: "folders", account: a.id }),
      )
        .then((r) => {
          if (!current()) return;
          folderCache.set(
            a.id,
            r.accounts.find((o) => o.id === a.id)?.folders || [],
          );
          setFolders();
          mailSidebar();
        })
        .catch(() => {
          if (current()) notice(tr("自訂資料夾暫未載入，可按同步重試"));
        });
    }
  } catch (e) {
    if (current()) errors.mail = localizeError(e);
  } finally {
    if (current()) {
      loading.mail = false;
      mailProgress = "";
      if (mode === "mail") {
        controls();
        if (!data.mail.length) render();
      }
      updateStatus();
    }
  }
}
