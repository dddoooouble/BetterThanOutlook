let agenda = localStorage.agenda || "30",
  folder = "inbox",
  customFolders = [],
  quickMail = "all",
  pageSize = 60;
const folders = {
  inbox: tr("收件匣"),
  sent: tr("寄件備份"),
  drafts: tr("草稿"),
  archive: tr("封存／所有郵件"),
  junk: tr("垃圾郵件"),
  trash: tr("垃圾桶"),
};
function shiftDate(d, n) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}
function rangeRows(items, base, n) {
  const start = +shiftDate(base, 0),
    end = +shiftDate(base, n);
  return items.filter((x) => x.start < end && (x.end || x.start + 1) > start);
}
function goDate(d) {
  if (month) return choose(d, true);
  if (mode !== "event") return choose(d);
  const reload =
    d.getMonth() !== day.getMonth() || d.getFullYear() !== day.getFullYear();
  day = d;
  selection = "";
  pageSize = 60;
  render();
  if (reload && enabled.includes("event")) load("event", false, true);
}
function agendaControls() {
  const root = $("#tools");
  root.hidden = false;
  root.innerHTML =
    `<button id="one">${tr("30 天清單")}</button><button id="three">${tr("三日")}</button><button id="original">${tr("本月清單")}</button><button id="leftDay" aria-label="${tr("前一天")}">‹</button><strong id="period"${appearanceAttrs("event")}></strong><button id="rightDay" aria-label="${tr("後一天")}">›</button>`;
  for (const [id, v] of [
    ["one", "30"],
    ["three", "3"],
    ["original", "month"],
  ]) {
    const el = $("#" + id);
    el.className = v === agenda ? "active" : "";
    el.onclick = () => {
      agenda = localStorage.agenda = v;
      selection = "";
      pageSize = 60;
      render();
    };
  }
  const offset = agenda === "month" ? 0 : 1;
  $("#leftDay").onclick = () =>
    goDate(
      offset
        ? shiftDate(day, -1)
        : new Date(day.getFullYear(), day.getMonth() - 1, 1),
    );
  $("#rightDay").onclick = () =>
    goDate(
      offset
        ? shiftDate(day, 1)
        : new Date(day.getFullYear(), day.getMonth() + 1, 1),
    );
  $("#period").textContent = offset
    ? key(day).slice(5) + " → " + key(shiftDate(day, +agenda - 1)).slice(5)
    : key(day).slice(0, 7);
}
function drawThree(rows) {
  const board = $("#trio");
  board.hidden = false;
  $("#panels").style.display = "none";
  $("#list").innerHTML = "";
  $("#detail").innerHTML = "";
  const scroll = Array.from(board.children).map((el) => el.scrollTop);
  const keep = board.title === key(day);
  board.title = key(day);
  board.innerHTML = "";
  for (let i = 0; i < 3; i++) {
    const d = shiftDate(day, i),
      items = rangeRows(rows, d, 1);
    const col = document.createElement("article");
    col.innerHTML = `<div class="bar"><strong class="${key(d) === key(Date.now()) ? "now" : ""}"${appearanceAttrs("event")}>${d.toLocaleDateString(uiLanguage, { weekday: "short", month: "short", day: "numeric" })}</strong><button aria-label="${tr("新增此日行程")}">＋</button></div>`;
    col.querySelector("button").onclick = () => edit("event", null, null, d);
    if (!items.length)
      col.insertAdjacentHTML(
        "beforeend",
        `<div class="pad"><small>${tr("尚無行程")}</small></div>`,
      );
    let offset = 0;
    function append() {
      for (const x of items.slice(offset, offset + 30)) {
        const card = document.createElement("button");
        card.className = "appointment";
        card.style.setProperty("--native", accent(x));
        card.innerHTML = `<b>${x.all ? tr("全天") : (x.start < d ? tr("接續") : clock(x.start)) + " – " + (x.end > shiftDate(d, 1) ? tr("跨日") : clock(x.end))}</b><strong>${esc(x.title)}</strong><small>${esc(x.source)}</small>`;
        card.onclick = () => {
          if (!x.locked) return edit("event", x);
          modal.innerHTML =
            "<h2>" +
            esc(x.title) +
            "</h2><p>" +
            esc(x.notes) +
            `</p><button id="closeInfo">${tr("關閉")}</button>`;
          $("#closeInfo").onclick = () => modal.close();
          modal.showModal();
        };
        col.append(card);
      }
      offset += 30;
      if (offset < items.length) {
        const more = document.createElement("button");
        more.textContent = tr("更多行程");
        more.onclick = () => {
          more.remove();
          append();
        };
        col.append(more);
      }
    }
    append();
    board.append(col);
    if (keep) col.scrollTop = scroll[i] || 0;
  }
}
let wheelSum = 0,
  wheelTime = 0,
  lastShift = 0;
function initWheel() {
  $("#trio").onwheel = (e) => {
    const col = e.target.closest("article");
    if (!col || e.ctrlKey) return;
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (
      Math.abs(e.deltaY) >= Math.abs(e.deltaX) &&
      ((delta > 0 && col.scrollHeight - col.scrollTop > col.clientHeight + 2) ||
        (delta < 0 && col.scrollTop > 1))
    )
      return;
    e.preventDefault();
    const t = Date.now();
    if (t - wheelTime > 180) wheelSum = 0;
    wheelTime = t;
    if (t - lastShift < 450) return;
    wheelSum += delta * (e.deltaMode ? 30 : 1);
    if (Math.abs(wheelSum) >= 48) {
      lastShift = t;
      goDate(shiftDate(day, Math.sign(wheelSum)));
      wheelSum = 0;
    }
  };
}
function mailSidebar() {
  const show = mode === "mail" && !month;
  $("#folders").hidden = !show;
  $("#calendar").hidden = show;
  $("#add").textContent = show ? tr("✎　撰寫郵件　⌘ N") : tr("＋　新增項目　⌘ N");
  if (!show) return;
  const side = $("#folders");
  side.innerHTML = "<label>MAILBOXES</label>";
  const links = { ...folders };
  for (const path of customFolders) links["custom:" + path] = path;
  for (const [k, label] of Object.entries(links)) {
    const b = document.createElement("button");
    b.textContent = label;
    b.title = label;
    b.className = folder === k ? "active" : "";
    b.onclick = () => {
      folder = k;
      quickMail = "all";
      selection = "";
      pageSize = 60;
      $("#query").value = "";
      bodyId = bodyText = "";
      if (demo()) return render();
      if (!enabled.includes("mail")) return settings();
      showLocal();
      render(true);
      mailWarnings = [];
      load("mail");
    };
    side.append(b);
  }
}
function compose() {
  if (!demo() && !enabled.includes("mail")) return settings();
  modal.innerHTML =
    `<form id="composer"><h2>${tr("撰寫郵件")}</h2><input id="to" type="email" multiple placeholder="${tr("收件人，以逗號分隔")}"><input id="cc" type="email" multiple placeholder="${tr("副本")}"><input id="subject" placeholder="${tr("主旨")}"><textarea rows="10" id="letter" placeholder="${tr("郵件內容")}"></textarea><small id="draftNote">${tr("下一步會開啟 Apple 郵件草稿，可選寄件帳號、加入附件並確認寄出。")}</small><div class="actions"><button class="primary">${tr("在郵件中繼續 ↗")}</button><button type="button" id="cancel">${tr("取消")}</button></div></form>`;
  $("#cancel").onclick = () => modal.close();
  $("#composer").onsubmit = async (e) => {
    e.preventDefault();
    const addresses = (s) =>
      $(s)
        .value.split(",")
        .map((x) => x.trim())
        .filter(Boolean);
    const btn = $("#composer .primary");
    btn.disabled = true;
    try {
      await bridge({
        kind: "mail",
        op: "compose",
        to: addresses("#to"),
        cc: addresses("#cc"),
        subject: $("#subject").value,
        body: $("#letter").value,
      });
      modal.close();
      modal.innerHTML = "";
      notice(tr("草稿已開啟，尚未寄出"));
    } catch (err) {
      $("#draftNote").textContent = localizeError(err);
    } finally {
      btn.disabled = false;
    }
  };
  modal.showModal();
  $("#to").focus();
}
// Presentation-only grouping. Never changes server labels or mailbox membership.
function mailCategory(x) {
  const text = x.title + " " + x.source;
  if (
    /收據|發票|付款|帳單|扣款|轉帳|訂單|訂購|配送|取貨|包裹|交易通知|訂房|機票|receipt|invoice|payment|order (confirmation|#|shipped)|delivery|booking confirmation|purchase/i.test(
      text,
    )
  )
    return "transactions";
  if (
    /優惠|促銷|折扣|特賣|限時|折起|現折|免運|搶購|特價|滿額|優惠碼|\b(sale|deal|coupon|promo|save|discount)\b|%\s*off/i.test(
      text,
    )
  )
    return "promotions";
  if (
    /通知|電子報|快訊|驗證|登入|安全性|提醒|更新|週報|newsletter|digest|alerts?|notification|no-?reply|update|verification|security|sign.in/i.test(
      text,
    )
  )
    return "updates";
  return "primary";
}
