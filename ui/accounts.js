// "google" preserves the old default until the user explicitly selects accounts.
let scope =
  JSON.parse(localStorage.mailScope || "null") ||
  (localStorage.mailAccount ? [localStorage.mailAccount] : "google");
let folderCache = new Map(),
  mailProgress = "";
function selectedAccounts() {
  return mailAccounts.filter(
    (a) =>
      a.enabled &&
      (scope === "all" ||
        (scope === "google" ? a.google : scope.includes(a.id))),
  );
}
function accountPanel() {
  const root = $("#accounts");
  root.hidden = mode !== "mail" || month || !enabled.includes("mail");
  if (root.hidden) return;
  const selected = selectedAccounts().map((a) => a.id);
  root.innerHTML = `<small>${tr("郵件帳號")}</small>`;
  const option = (name, active, fn, disabled = false) => {
    const b = document.createElement("button");
    b.type = "button";
    b.title = name;
    b.textContent = name;
    b.className = active ? "active" : "";
    b.setAttribute("aria-pressed", String(active));
    b.disabled = disabled;
    b.onclick = fn;
    root.append(b);
  };
  option(
    tr("所有帳號"),
    selected.length > 0 &&
      selected.length === mailAccounts.filter((a) => a.enabled).length,
    () => switchAccounts("all"),
  );
  for (const a of mailAccounts) {
    const label = a.address || a.name;
    option(
      label,
      selected.includes(a.id),
      () => switchAccounts([a.id]),
      !a.enabled,
    );
  }
  if (mailAccounts.filter((a) => a.enabled).length > 2)
    option(tr("自訂多選…"), false, () => {
      modal.innerHTML =
        `<h2>${tr("同時顯示的帳號")}</h2>` +
        mailAccounts
          .filter((a) => a.enabled)
          .map(
            (a) =>
              `<label><input type="checkbox" value="${esc(a.id)}" ${selected.includes(a.id) ? "checked" : ""}>　${esc(a.address || a.name)}</label>`,
          )
          .join("") +
        `<div class="actions"><button id="saveScope" class="primary">${tr("套用")}</button><button id="cancel">${tr("取消")}</button></div>`;
      $("#cancel").onclick = () => modal.close();
      $("#saveScope").onclick = () => {
        const ids = [...modal.querySelectorAll("input:checked")].map(
          (c) => c.value,
        );
        if (!ids.length) return;
        modal.close();
        switchAccounts(ids);
      };
      modal.showModal();
    });
}
function switchAccounts(next) {
  const started = performance.now();
  mailView = Math.max(Date.now(), mailView + 1);
  invoke("mail_view", { rev: mailView }).catch(() => {});
  scope = next;
  localStorage.mailScope = JSON.stringify(next);
  quickMail = "all";
  folder = "inbox";
  selection = bodyId = bodyText = "";
  pageSize = 60;
  $("#query").value = "";
  showLocal();
  setFolders();
  render(true);
  if (data.mail.length && typeof requestAnimationFrame === "function") {
    const v = mailView;
    requestAnimationFrame(() => {
      if (v === mailView)
        mailTiming[tr("切換至下一幀")] = (performance.now() - started).toFixed(1);
    });
  }
  load("mail");
}
function setFolders() {
  customFolders = [
    ...new Set(selectedAccounts().flatMap((a) => folderCache.get(a.id) || [])),
  ].sort();
}
let mailTotals = new Map();
function hasOlderMail() {
  return selectedAccounts().some((a) => {
    const total = mailTotals.get(a.id + "|" + folder) || 0;
    return (
      total >
      Math.max(
        0,
        ...(data.mail || [])
          .filter((x) => x.accountId === a.id && x.folder === folder)
          .map((x) => x.position || 0),
      )
    );
  });
}
