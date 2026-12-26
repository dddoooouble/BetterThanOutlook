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
function updateMailAccountLabel() {
  const picked = selectedAccounts();
  const total = mailAccounts.filter((account) => account.enabled).length;
  const button = $("#choose-accounts");
  const label = $("#mail-scope-label");
  button.disabled = enabled.includes("mail") && !!loading.mail && total === 0;
  label.hidden = picked.length === 0;
  label.textContent = !picked.length ? "" : picked.length === total
    ? tr("所有帳號")
    : picked.length === 1
      ? picked[0].address || picked[0].name
      : picked.length + tr(" 個帳號");
  button.title = picked.map((account) => account.address || account.name).join(", ");
}
function chooseMailAccounts() {
  if (!enabled.includes("mail")) return settings();
  if (modal.open) return;
  const available = mailAccounts.filter((account) => account.enabled);
  const selected = new Set(selectedAccounts().map((account) => account.id));
  const accountRows = available.map((account) =>
    `<label><input type="checkbox" value="${esc(account.id)}" ${selected.has(account.id) ? "checked" : ""}><span>${esc(account.address || account.name)}</span></label>`,
  ).join("");
  modal.innerHTML = `<form id="mail-account-form">
    <h2>${tr("選擇帳號")}</h2>
    ${available.length
      ? `<label class="mail-account-all"><input id="all-mail-accounts" type="checkbox">${tr("全選")}</label><div class="mail-account-options">${accountRows}</div><small id="account-pick-status" role="status"></small>`
      : `<p>${tr("Apple 郵件尚未加入帳號")}</p>`}
    <div class="actions">
      ${available.length ? `<button id="saveScope" type="submit" class="primary">${tr("套用")}</button>` : ""}
      <button id="cancel-mail-accounts" type="button">${tr("取消")}</button>
    </div>
  </form>`;
  $("#cancel-mail-accounts").onclick = () => modal.close();
  if (available.length) {
    const form = $("#mail-account-form");
    const boxes = [...form.querySelectorAll(".mail-account-options input")];
    const all = $("#all-mail-accounts");
    const save = $("#saveScope");
    const status = $("#account-pick-status");
    const synchronize = () => {
      const count = boxes.filter((box) => box.checked).length;
      all.checked = count === boxes.length;
      all.indeterminate = count > 0 && !all.checked;
      save.disabled = count === 0;
      status.textContent = save.disabled ? tr("請至少選擇一個帳號。") : "";
    };
    all.onchange = () => {
      boxes.forEach((box) => { box.checked = all.checked; });
      synchronize();
    };
    boxes.forEach((box) => { box.onchange = synchronize; });
    form.onsubmit = (event) => {
      event.preventDefault();
      const current = new Set(mailAccounts.filter((account) => account.enabled).map((account) => account.id));
      const ids = boxes.filter((box) => box.checked && current.has(box.value)).map((box) => box.value);
      if (!ids.length) {
        if (!save.disabled) status.textContent = tr("郵件帳號已變更，請重新開啟選擇。");
        return;
      }
      modal.close();
      switchAccounts(ids.length === current.size ? "all" : ids);
    };
    synchronize();
  }
  modal.showModal();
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
