let updateCheck;

function checkForUpdate() {
  if (!updateCheck) {
    updateCheck = invoke("check_update")
      .then((version) => {
        const button = $("#updates");
        button.textContent = version
          ? "↓ " + tr("可更新至") + " " + version
          : tr("檢查更新");
        button.className = version ? "active" : "";
        return version;
      })
      .finally(() => { updateCheck = undefined; });
  }
  return updateCheck;
}

async function showUpdateDialog() {
  modal.innerHTML = `<h2>${tr("檢查更新")}</h2>
    <p id="updateStatus" role="status">${tr("正在檢查更新…")}</p>
    <div class="actions">
      <button class="primary" id="installUpdate" hidden>${tr("更新並重新啟動")}</button>
      <button id="closeUpdate">${tr("關閉")}</button>
    </div>`;
  const status = $("#updateStatus");
  const install = $("#installUpdate");
  const close = $("#closeUpdate");
  close.onclick = () => modal.close();
  modal.showModal();
  try {
    const version = await checkForUpdate();
    status.textContent = version
      ? tr("找到新版本") + " " + version
      : tr("目前已是最新版。");
    if (!version) return;
    install.hidden = false;
    install.onclick = async () => {
      install.disabled = close.disabled = true;
      modal.oncancel = (event) => event.preventDefault();
      status.textContent = tr("正在下載、驗證並安裝更新…");
      try {
        await invoke("install_update", { version });
      } catch (error) {
        console.warn("Neon Relay update failed", error);
        status.textContent = tr("更新未完成。請重新檢查更新，或從 GitHub Releases 下載新版 DMG。");
        install.hidden = true;
        close.disabled = false;
      } finally {
        modal.oncancel = null;
      }
    };
  } catch (error) {
    console.warn("Neon Relay update check failed", error);
    status.textContent = tr("無法檢查更新。請稍後重試。");
  }
}

function initUpdates() {
  if (!window.__TAURI__?.core) return;
  const button = $("#updates");
  button.hidden = false;
  button.textContent = tr("檢查更新");
  button.onclick = showUpdateDialog;
  const check = () => checkForUpdate().catch(() => {});
  check();
  setInterval(check, 6 * 60 * 60 * 1000);
}
