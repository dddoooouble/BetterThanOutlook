const $ = (s) => document.querySelector(s),
  invoke = (cmd, p) => window.__TAURI__.core.invoke(cmd, p),
  bridge = (p) => invoke("bridge", { p }),
  esc = (s) =>
    String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;"),
  pad = (n) => String(n).padStart(2, "0"),
  key = (t) => {
    let d = new Date(t);
    return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join("-");
  },
  clock = (t) => new Date(t).toTimeString().slice(0, 5),
  local = (t) => key(t) + "T" + clock(t),
  kinds = ["all", "mail", "event", "task"],
  names = { all: tr("每日總覽"), event: tr("行事曆"), task: tr("提醒事項"), mail: "Gmail" };
const palette = new Map();
const defaultTimeOrder = { all: "asc", mail: "desc" };
const overviewKinds = ["event", "task", "mail"];
let sources = {},
  hidden = new Set(JSON.parse(localStorage.excluded || "[]")),
  month = false;
let day = new Date(),
  mode = "all",
  selection = "",
  enabled = JSON.parse(localStorage.services || "[]"),
  data = {},
  errors = {},
  loading = {},
  city = localStorage.city || "中壢",
  weather,
  toastTimer;
const demo = () => !enabled.length,
  uid = (x) => x.kind + x.id + "-" + x.start,
  flat = () =>
    Object.values(data)
      .flat()
      .filter((x) => !hidden.has(x.sourceId)),
  notice = (s) => {
    clearTimeout(toastTimer);
    $("#toast").hidden = false;
    $("#toast").textContent = localizeError(s);
    toastTimer = setTimeout(() => ($("#toast").hidden = true), 5500);
  };
let mailAccounts = [],
  mailWarnings = [],
  lastMail = "",
  flagStatus = "",
  flagBusy = false;
const defaults = {
  completed: false,
  due: "",
  tag: "",
  flag: false,
  sort: "smart",
};
let filter = { ...defaults, ...JSON.parse(localStorage.taskFilter || "{}") },
  presets = JSON.parse(localStorage.smartLists || "[]");
function saveFilter() {
  localStorage.taskFilter = JSON.stringify(filter);
  selection = "";
  render();
  $("#list").parentElement?.scrollTo(0, 0);
}
async function flags() {
  if (demo() || flagBusy || !enabled.includes("task")) return;
  flagBusy = true;
  flagStatus = tr("正在讀取 Apple 旗標…");
  render();
  const rows = data.task;
  try {
    const ids = await bridge({ kind: "task", op: "flags" });
    if (rows !== data.task || !rows) return;
    const missing = bindFlags(rows, ids);
    flagStatus =
      missing > 0 ? missing + tr(" 筆旗標無法配對") : tr("已同步 Apple 旗標");
    localStorage.useFlags = "1";
  } catch (e) {
    flagStatus = tr("旗標讀取失敗 · ") + localizeError(e);
    localStorage.removeItem("useFlags");
  } finally {
    flagBusy = false;
    render();
  }
}
function initMailToolbar() {
    $("#mail-tools").innerHTML =
      `<select id="quickMail" aria-label="${tr("郵件篩選")}"><option value="all">${tr("全部郵件")}</option><option value="unread">${tr("未讀")}</option><option value="star">${tr("已加星號")}</option><optgroup label="${tr("本機推測分類")}"><option value="primary">${tr("主要")}</option><option value="transactions">${tr("交易")}</option><option value="updates">${tr("更新")}</option><option value="promotions">${tr("促銷")}</option></optgroup></select>
      <button id="choose-accounts" type="button" aria-haspopup="dialog" aria-controls="modal">${tr("選擇帳號")} <span id="mail-scope-label" hidden></span><span aria-hidden="true">⌄</span></button>
      <button id="checkMail">${tr("↻ 同步信箱")}</button><button id="olderMail" hidden>${tr("載入較早郵件 ↓")}</button><small id="mailNote"></small>`;
    $("#quickMail").title = tr("依已載入郵件的寄件者與主旨在本機分類");
    $("#quickMail").onchange = (e) => {
      quickMail = e.target.value;
      pageSize = 60;
      selection = "";
      render();
    };
    $("#choose-accounts").onclick = chooseMailAccounts;
    $("#olderMail").onclick = () => fetchMailbox(false, true);
    $("#checkMail").onclick = () => {
      if (!enabled.includes("mail")) return settings();
      load("mail", true);
    };
}
function controls() {
  const root = $("#tools");
  const showMail = mode === "mail" && !month;
  $("#mail-tools").hidden = !showMail;
  if (showMail) {
    root.hidden = true;
    updateMailAccountLabel();
    $("#quickMail").value = quickMail;
    $("#olderMail").hidden = !hasOlderMail() || !!loading.mail;
    $("#checkMail").disabled = !!loading.mail;
    $("#mailNote").textContent = !enabled.includes("mail")
      ? tr("請先在「連接與設定」啟用 Gmail")
      : loading.mail
        ? mailProgress || tr("正在向 Apple 郵件讀取…")
        : errors.mail || mailWarnings.join(" · ") || lastMail;
    return;
  }
  if (mode === "event" && !month) return agendaControls();
  root.hidden = month || mode !== "task";
  if (root.hidden) return;
  const tags = [
    ...new Set((data.task || []).flatMap(tagsOf).concat(filter.tag || [])),
  ].sort();
  root.innerHTML = `<button data-due="">${tr("全部日期")}</button><button data-due="today">${tr("今天")}</button><button data-due="week" title="${tr("今天起算，包含今天共七天")}">${tr("7 天內")}</button><button data-due="late">${tr("逾期")}</button><button data-due="none">${tr("無日期")}</button>
 <button id="flagged">${tr("⚑ 旗標")}</button><button id="completed">${tr("✓ 含已完成")}</button>
 <select id="tags" aria-label="${tr("標籤")}"><option value="">${tr("所有標籤")}</option>${tags.map((t) => '<option value="' + esc(t) + '">#' + esc(t) + "</option>").join("")}</select>
 <select id="ordering" aria-label="${tr("排序")}"><option value="smart">${tr("今日優先")}</option><option value="date">${tr("到期日 ↑")}</option><option value="flag">${tr("旗標優先")}</option><option value="priority">${tr("重要性優先")}</option></select>
 <select id="presets" aria-label="${tr("智慧清單")}"><option value="">${tr("智慧清單")}</option>${presets.map((p, i) => '<option value="' + i + '">' + esc(p.name) + "</option>").join("")}</select><button id="saveList">${tr("＋ 儲存清單")}</button><button id="resetTasks">${tr("重設")}</button>
 <small id="hint"></small>`;
  for (const b of document.querySelectorAll("[data-due]")) {
    b.className = filter.due === b.dataset.due ? "active" : "";
    b.onclick = () => {
      filter.due = filter.due === b.dataset.due ? "" : b.dataset.due;
      saveFilter();
    };
  }
  for (const [id, k] of [
    ["flagged", "flag"],
    ["completed", "completed"],
  ]) {
    const btn = $("#" + id);
    btn.className = filter[k] ? "active" : "";
    btn.onclick = () => {
      filter[k] = !filter[k];
      saveFilter();
      if (k === "flag" && filter.flag) flags();
    };
  }
  for (const [id, k] of [
    ["tags", "tag"],
    ["ordering", "sort"],
  ]) {
    $("#" + id).value = filter[k];
    $("#" + id).onchange = (e) => {
      filter[k] = e.target.value;
      saveFilter();
      if (filter.sort === "flag") flags();
    };
  }
  $("#resetTasks").onclick = () => {
    filter = { ...defaults };
    saveFilter();
  };
  const selected = presets.findIndex(
    (p) => JSON.stringify(p.filter) === JSON.stringify(filter),
  );
  $("#presets").value = selected < 0 ? "" : String(selected);
  $("#presets").onchange = (e) => {
    const p = presets[e.target.value];
    if (p) {
      filter = { ...p.filter };
      saveFilter();
      if (filter.flag || filter.sort === "flag") flags();
    }
  };
  $("#hint").textContent =
    (flagStatus ? flagStatus + "　·　" : "") + tr("標題或備註加入 #標籤 即可分類");
  $("#saveList").onclick = () => {
    modal.innerHTML =
      `<form><h2>${tr("智慧清單")}</h2><p>${tr("儲存目前的日期、旗標、標籤與排序。日期會每天自動更新。")}</p><input required maxlength="40" id="smartName" placeholder="${tr("例如：本週 #考研")}"><div class="actions"><button class="primary">${tr("儲存")}</button><button type="button" id="cancel">${tr("取消")}</button>` +
      (selected >= 0
        ? `<button type="button" id="removeList">${tr("移除此清單")}</button>`
        : "") +
      "</div></form>";
    $("#smartName").value = presets[selected]?.name || "";
    const commit = () => {
      localStorage.smartLists = JSON.stringify(presets);
      modal.close();
      render();
    };
    $("#cancel").onclick = () => modal.close();
    if (selected >= 0)
      $("#removeList").onclick = () => {
        presets.splice(selected, 1);
        commit();
      };
    $("form").onsubmit = (e) => {
      e.preventDefault();
      const name = $("#smartName").value.trim();
      if (!name) return;
      presets = presets.filter((p) => p.name !== name);
      presets.push({ name, filter: { ...filter } });
      commit();
    };
    modal.showModal();
  };
}

function examples() {
  data = { mail: [], event: [], task: [] };
  [
    [
      "event",
      9,
      tr("設計週會"),
      tr("工作行事曆"),
      tr("確認首頁設計、動畫與本週交付時程。\n\n地點　會議室 A · 3F"),
    ],
    [
      "mail",
      10,
      tr("冬季企劃提案已更新"),
      tr("林雨晨 <yu@example.com>"),
      tr("早安，\n\n我把昨天討論的兩個方向整理好了，請在下午會議前確認第二版的時程。\n\n雨晨"),
    ],
    ["task", 11, tr("確認提案與預算"), tr("工作"), tr("核對製作費與排程。")],
    ["event", 14, tr("產品原型評審"), tr("團隊"), tr("帶上筆電，現場測試新版互動。")],
    ["task", 17, tr("預約羽球場"), tr("個人"), tr("週六下午兩點，四人。")],
    [
      "mail",
      18,
      tr("週末攝影散步邀請"),
      "Kai <kai@example.com>",
      tr("週六傍晚車站見。"),
    ],
  ].forEach(([kind, h, title, source, notes], i) => {
    let start = new Date().setHours(h, 0, 0, 0);
    data[kind].push({
      kind,
      id: String(i),
      start,
      end: start + 3600000,
      title,
      source,
      notes,
    });
  });

  data.task[0].flagged = true;
  data.task[0].notes += tr(" #工作");
  data.task[1].notes += tr(" #運動");
  for (const k of ["event", "task"]) {
    sources[k] = [...new Set(data[k].map((x) => x.source))].map((name) => ({
      name,
      id: "demo-" + k + name,
      account: tr("範例"),
      write: true,
    }));
    data[k].forEach((x) => (x.sourceId = "demo-" + k + x.source));
  }
}
function accent(x) {
  return x.kind === "event"
    ? palette.get(x.sourceId) || workspaceColor("event")
    : workspaceColor(x.kind);
}
function registerCalendars(list) {
  palette.clear();
  for (const c of list) {
    palette.set(c.id, c.color);
    if (c.visible) hidden.delete(c.id);
    else hidden.add(c.id);
  }
}
function calendar() {
  const y = day.getFullYear(),
    m = day.getMonth(),
    dates = new Map();
  for (const x of flat()) {
    if (!x.start || x.kind === "mail") continue;
    const k = key(x.start);
    if (!dates.has(k)) dates.set(k, new Set());
    dates.get(k).add(accent(x));
  }
  function dots(i) {
    return [...(dates.get(key(new Date(y, m, i))) || [])]
      .slice(0, 3)
      .map((c) => '<i style="background:' + c + '"></i>')
      .join("");
  }
  $("#calendar").innerHTML =
    `<div class="bar"><button id="prev">‹</button><strong${appearanceAttrs("event")}>${monthLabel(day)}</strong><button id="next">›</button></div><button id="miniToday">${tr("◎　回到今天")}</button><div class="grid">${weekdayLabels().map((x) => "<small>" + x + "</small>").join("")}${"<i></i>".repeat(new Date(y, m, 1).getDay())}${Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, i) => `<button class="${i + 1 === day.getDate() ? "active" : ""}">${i + 1}<span class="dots">${dots(i + 1)}</span></button>`).join("")}</div>`;
  $("#miniToday").onclick = () => goDate(new Date());
  $("#prev").onclick = () => goDate(new Date(y, m - 1, 1));
  $("#next").onclick = () => goDate(new Date(y, m + 1, 1));
  document
    .querySelectorAll(".grid button")
    .forEach((b) => (b.onclick = () => goDate(new Date(y, m, +b.textContent))));
}
function choose(d, keep = false) {
  month = keep;
  day = d;
  mode = "all";
  $("#query").value = "";
  selection = "";
  render();
  if (enabled.includes("event")) load("event", false, true);
}
function updateStatus() {
  const tab = $('nav button[data-k="mail"]');
  if (tab?.lastChild?.nodeType === 3)
    tab.lastChild.textContent =
      names.mail + (errors.mail ? "　!" : loading.mail ? "　…" : "");
  $("#status").textContent = demo()
    ? tr("範例模式 · 僅暫存")
    : enabled
        .map((k) => names[k] + (errors[k] ? " !" : loading[k] ? " …" : " ✓"))
        .join(" ");
}
function timeOrderFor(view) {
  const stored = localStorage["timeOrder." + view];
  return stored === "asc" || stored === "desc" ? stored : defaultTimeOrder[view];
}
function rowWhen(item, dayKey) {
  if (!item.start) return `<small class="row-when">${tr("無日期")}</small>`;
  const date = key(item.start);
  const dateOnly = item.all || item.dateOnly;
  const label = item.all
    ? tr("全天")
    : item.dateOnly
      ? tr("僅日期")
      : clock(item.start);
  const caption = [
    date !== dayKey ? date.slice(5) : "",
    urgent(item) ? tr("今日到期") : "",
  ].filter(Boolean).join(" · ");
  return `<span class="row-when" title="${date}">
    <time datetime="${dateOnly ? date : date + "T" + label}">${label}</time>
    ${caption ? "<small>" + caption + "</small>" : ""}
  </span>`;
}
function overviewPreview(item) {
  const content = item.kind === "mail" && !demo() ? item.snippet : item.notes;
  const text = (content || "").replace(/\s+/g, " ").trim();
  return text.length > 160 ? text.slice(0, 159).trimEnd() + "…" : text;
}
function render(mailOnly = false) {
  if (month || mode !== "event" || agenda !== "3") {
    $("#trio").hidden = true;
    $("#trio").innerHTML = "";
  }
  mailSidebar();
  if (mailOnly !== true) drawMonth();
  controls();
  if (mailOnly !== true) calendar();
  $("#day").textContent =
    day
      .toLocaleDateString(uiLanguage, { weekday: "long", year: "numeric" })
      .toUpperCase() +
    "  /  " +
    (demo() ? "DEMO" : "RELAY");
  $("#heading").textContent = day.toLocaleDateString(uiLanguage, {
    month: "long",
    day: "numeric",
  });
  $("nav").innerHTML = kinds
    .map(
      (k) =>
        `<button data-k="${k}" class="${mode === k ? "active" : ""}"${appearanceAttrs(k, false)}><span aria-hidden="true">${workspaceIcon(k)}</span>${names[k]}${errors[k] ? "　!" : loading[k] ? "　…" : ""}</button>`,
    )
    .join("");
  document.querySelectorAll("nav button").forEach(
    (b) =>
      (b.onclick = () => {
        month = false;
        mode = b.dataset.k;
        pageSize = 60;
        if (mode === "all" && folder !== "inbox") {
          folder = "inbox";
          data.mail = [];
          if (enabled.includes("mail")) load("mail");
        }
        if (mode !== "mail") bodyId = bodyText = "";
        if (mode === "mail" && enabled.includes("mail") && !loading.mail)
          load("mail");
        selection = "";
        $("#query").value = "";
        render();
      }),
  );
  updateStatus();
  const inOverview = !month && mode === "all";
  const overviewLayout = localStorage.overviewLayout === "detail" ? "detail" : "compact";
  if (inOverview) $("#panels").dataset.overviewLayout = overviewLayout;
  else delete $("#panels").dataset.overviewLayout;
  overviewLayoutSwitch.hidden = !inOverview;
  overviewCompactButton.setAttribute("aria-pressed", String(overviewLayout === "compact"));
  overviewDetailButton.setAttribute("aria-pressed", String(overviewLayout === "detail"));
  const timeOrder = !month && defaultTimeOrder[mode] ? timeOrderFor(mode) : null;
  timeOrderControl.hidden = !timeOrder;
  if (timeOrder) timeOrderControl.value = timeOrder;
  if (month) {
    $("#list").innerHTML = "";
    $("#detail").innerHTML = "";
    return;
  }
  const q = $("#query").value.toLowerCase(),
    dayKey = key(day),
    a = new Date(dayKey + "T00:00").getTime(),
    b = new Date(a).setDate(day.getDate() + 1);
  let rows = flat().filter(
    (x) =>
      (mode === "all" || mode === x.kind) &&
      (q
        ? [x.title, x.source, x.notes].join(" ").toLowerCase().includes(q)
        : mode !== "all" ||
          (x.start < b && (x.start >= a || (x.kind === "event" && x.end > a)))),
  );
  if (mode === "event")
    rows =
      agenda === "month"
        ? rangeRows(
            rows,
            new Date(day.getFullYear(), day.getMonth(), 1),
            new Date(day.getFullYear(), day.getMonth() + 1, 0).getDate(),
          )
        : rangeRows(rows, day, +agenda);
  if (mode === "mail")
    rows = rows.filter(
      (x) =>
        (x.folder || "inbox") === folder &&
        (quickMail === "all" ||
          (quickMail === "star"
            ? x.star
            : quickMail === "unread"
              ? !x.done
              : mailCategory(x) === quickMail)),
    );
  if (mode === "all")
    rows = rows.filter(
      (x) => x.kind !== "mail" || (x.folder || "inbox") === "inbox",
    );
  if (mode === "task") rows = rows.filter((x) => matchesTask(x, filter));
  const direction = timeOrder === "desc" ? -1 : 1;
  rows.sort(
    mode === "task"
      ? (x, y) => sortTask(x, y, filter)
      : (x, y) =>
          Number(!x.start) - Number(!y.start) ||
          direction * ((x.start || 0) - (y.start || 0)),
  );
  if (mode === "event" && agenda === "3") return drawThree(rows);
  const view = $("#view");
  if (q) delete view.dataset.appearance;
  else {
    view.dataset.appearance = mode;
    view.style.setProperty("--workspace-accent", workspaceColor(mode));
  }
  view.tabIndex = q ? -1 : 0;
  view.title = q ? "" : workspaceAppearanceHint;
  view.textContent = q
    ? tr("搜尋結果")
    : mode === "event"
      ? agenda === "month"
        ? tr("本月行程")
        : tr("未來 30 天")
      : mode === "mail"
        ? folders[folder] || folder.slice(7)
        : names[mode];
  $("#count").textContent = itemCount(rows.length);
  const overview = inOverview
    ? overviewKinds.map((kind) => {
        const group = rows.filter((row) => row.kind === kind);
        return {
          kind,
          count: group.length,
          items: group.slice(0, pageSize / overviewKinds.length),
        };
      })
    : null;
  const visible = overview
    ? overview.flatMap((group) => group.items)
    : rows.slice(0, pageSize);
  const item = visible.find((x) => uid(x) === selection) || visible[0];
  selection = item ? uid(item) : "";
  const rowDay = overview && !q ? dayKey : "";
  const showPreviews = inOverview && overviewLayout === "detail";
  const renderRows = (items) =>
    items.map((x) => {
      const state = urgent(x) ? "urgent" : x.kind === "task" && x.done ? "finished" : "";
      const symbol = x.flagged ? "⚑" : x.star ? "★" : x.done ? "✓" : workspaceIcon(x.kind);
      const tags = x.kind === "task" ? tagsOf(x).map((t) => "#" + t).join(" ") : "";
      const source = x.accountName ? x.accountName + " · " + x.source : x.source;
      const preview = showPreviews ? overviewPreview(x) : "";
      return `<button class="row ${state} ${x === item ? "current" : ""}" style="--accent:${accent(x)}">
        <i>${symbol}</i><div><strong>${esc(x.title)}</strong><small>${esc(source)} ${esc(tags)}</small>
        ${showPreviews ? `<span class="overview-preview"${preview ? "" : " hidden"}>${esc(preview)}</span>` : ""}</div>
        ${rowWhen(x, rowDay)}
      </button>`;
    }).join("");
  const list = $("#list");
  list.innerHTML = overview
    ? overview.map(({ kind, count, items }) =>
        `<section class="overview-group" data-kind="${kind}" aria-labelledby="overview-${kind}" style="--group-accent:${workspaceColor(kind)}">
          <h3 id="overview-${kind}"${appearanceAttrs(kind)}><span class="overview-icon" aria-hidden="true">${workspaceIcon(kind)}</span>${kind === "mail" ? tr("郵件") : names[kind]}<small>${itemCount(count)}</small></h3>
          ${renderRows(items)}
        </section>`,
      ).join("")
    : renderRows(visible) || `<div class="pad">${tr("目前沒有項目")}</div>`;
  if (rows.length > visible.length) {
    const more = document.createElement("button");
    more.textContent = tr("顯示更多 · 尚有 ") + itemCount(rows.length - visible.length);
    more.onclick = () => {
      pageSize += 60;
      render();
    };
    list.append(more);
  }
  document.querySelectorAll("#list .row").forEach(
    (el, i) =>
      (el.onclick = () => {
        selection = uid(visible[i]);
        list.querySelector(".row.current")?.classList.remove("current");
        el.classList.add("current");
        detail(visible[i], true);
      }),
  );
  detail(item);
  if (!item && mode === "mail")
    $("#list").textContent = loading.mail
      ? tr("正在讀取郵件…")
      : errors.mail
        ? tr("讀取失敗，請看上方提示")
        : tr("目前沒有符合的郵件");
}
let pendingBody;
function bodyFor(x) {
  if (pendingBody?.id === x.id) return pendingBody.promise;
  const request = { id: x.id };
  request.promise = bridge({
    op: "body",
    view: mailView,
    kind: "mail",
    id: x.id,
    folder: x.folder,
    position: x.position,
  }).finally(() => {
    if (pendingBody === request) pendingBody = null;
  });
  pendingBody = request;
  return request.promise;
}
let bodyId = "",
  bodyText = "";
function detail(x, explicit = false) {
  const el = $("#detail");
  el.innerHTML = '<div class="pad"></div>';
  const d = $("#detail .pad");
  if (!x) {
    d.textContent =
      errors[mode] ||
      (!demo() && mode !== "all" && !enabled.includes(mode)
        ? tr("請在「連接與設定」啟用此服務。")
        : tr("選擇其他日期或新增項目"));
    return;
  }
  const mail = x.kind === "mail";
  d.innerHTML = `<div class="tag" style="--accent:${accent(x)}">${workspaceIcon(x.kind)}　${names[x.kind]}　/　${demo() ? tr("範例") : tr("詳細資訊")}</div><h2>${esc(x.title)}</h2><div class="meta">${esc(x.accountName ? x.accountName + " · " + x.source : x.source)}<br>${x.start ? key(x.start) + "　" + (x.all ? tr("全天") : x.dateOnly ? tr("僅日期") : clock(x.start)) : tr("未設定日期")}${x.kind === "event" && !x.all ? " – " + (key(x.end) !== key(x.start) ? key(x.end) + " " : "") + clock(x.end) : ""}</div><div class="actions"></div><p></p>`;
  const act = (name, fn) => {
    let btn = document.createElement("button");
    btn.textContent = name;
    btn.onclick = fn;
    d.querySelector(".actions").append(btn);
  };
  const p = d.querySelector("p");
  p.textContent = x.notes || "";
  if (x.kind === "task" && !x.readonly) {
    act(x.flagged ? tr("⚑ 取消旗標") : tr("⚐ 加旗標"), async () => {
      if (demo()) {
        x.flagged = !x.flagged;
        render();
        return;
      }
      try {
        const actual = await bridge({
          kind: "task",
          op: "flag",
          nativeId: x.nativeId || x.id,
          external: x.external || "",
          value: !x.flagged,
        });
        x.flagged = actual;
        localStorage.useFlags = "1";
        render();
        load("task");
      } catch (e) {
        notice(e);
      }
    });
  }
  if (mail) {
    if (!demo()) {
      if (bodyId === x.id) p.textContent = bodyText;
      else if (!explicit && pendingBody?.id !== x.id) {
        p.textContent = x.snippet || tr("點選郵件即可閱讀內文");
        act(tr("讀取內文"), () => detail(x, true));
      } else {
        p.textContent = tr("載入郵件…");
        bodyFor(x)
          .then((t) => {
            if (p.isConnected) {
              bodyId = x.id;
              bodyText = p.textContent = t;
              x.snippet = t.slice(0, 140);
              const preview = $("#list .row.current .overview-preview");
              if (preview) {
                preview.textContent = overviewPreview(x);
                preview.hidden = !preview.textContent;
              }
              patchMail(x, { snippet: x.snippet });
            }
          })
          .catch((e) => {
            p.textContent = localizeError(e);
            act(tr("重試讀取"), () => detail(x, true));
          });
      }
      act(tr("在郵件中開啟 ↗"), () =>
        bridge({ kind: "mail", op: "open", id: x.id, folder: x.folder }).catch(
          notice,
        ),
      );
      act(tr("回覆 ↗"), () =>
        bridge({ op: "reply", kind: "mail", id: x.id, folder: x.folder }).catch(
          notice,
        ),
      );
    }
    act(x.done ? tr("標為未讀") : tr("標為已讀"), () => toggle(x, "read"));
    act(x.star ? tr("取消星號") : tr("加星號"), () => toggle(x, "star"));
    act(tr("＋ 行程"), () => edit("event", null, x));
    act(tr("＋ 提醒"), () => edit("task", null, x));
  } else {
    if (x.kind === "task" && !x.readonly)
      act(x.done ? tr("取消完成") : tr("✓ 完成"), () => toggle(x, "done"));
    if (!x.locked) act(tr("編輯"), () => edit(x.kind, x));
    else p.textContent += tr("\n\n請在 Apple 原生 App 編輯此項目。");
  }
}
async function toggle(x, op) {
  let field = op === "star" ? "star" : "done",
    value = !x[field];
  try {
    if (!demo())
      await bridge({
        kind: x.kind,
        id: x.id,
        version: x.version,
        folder: x.folder,
        op,
        value,
      });
    x[field] = value;
    if (!demo()) {
      if (x.kind === "mail") {
        const active = data.mail.find(
          (r) => r.id === x.id && r.folder === x.folder,
        );
        if (active) active[field] = value;
        await patchMail(x, { [field]: value });
      } else load(x.kind);
    }
    render();
  } catch (e) {
    notice(e);
  }
}
let revisions = {},
  lastRead = {},
  pendingRead = {},
  timings = {};
function metrics() {
  return [
    Object.entries(mailTiming)
      .map(([k, v]) => k + " " + v + " ms")
      .join(" · "),
    ...["event", "task"]
      .filter((k) => timings[k])
      .map((k) => names[k] + " " + timings[k]),
  ]
    .filter(Boolean)
    .join(" · ");
}
async function load(kind, force = false, navigation = false) {
  if (kind === "mail") return fetchMailbox(force);
  const y = day.getFullYear(),
    m = day.getMonth();
  const fingerprint =
    kind === "event"
      ? [
          y,
          m,
          localStorage.calendarIds || "",
          localStorage.excluded || "",
        ].join("|")
      : "task";
  if (
    navigation &&
    !force &&
    ((!pendingRead[kind] &&
      lastRead[kind]?.key === fingerprint &&
      Date.now() - lastRead[kind].at < 60000 &&
      !errors[kind]) ||
      pendingRead[kind] === fingerprint)
  )
    return;
  const rev = (revisions[kind] = (revisions[kind] || 0) + 1);
  let unchanged = false;
  pendingRead[kind] = fingerprint;
  loading[kind] = true;
  const started = Date.now();
  try {
    const result = await bridge({
      kind,
      op: "list",
      ...(kind === "event"
        ? {
            calendarIds:
              JSON.parse(localStorage.calendarIds || "null") ?? undefined,
            excluded: [...hidden],
            start: +new Date(y, m, 1),
            end: +new Date(y, m + 1, 30),
          }
        : {}),
    });
    if (rev !== revisions[kind]) return;
    lastRead[kind] = { key: fingerprint, at: Date.now() };
    timings[kind] =
      Date.now() -
      started +
      tr(" ms（授權 ") +
      result.authMs +
      tr(" / 查詢 ") +
      result.queryMs +
      tr(" ms）");
    const same =
      navigation &&
      !errors[kind] &&
      JSON.stringify(sources[kind]) === JSON.stringify(result.sources) &&
      JSON.stringify(data[kind]) ===
        JSON.stringify(result.rows.map((x) => ({ ...x, kind })));
    if (
      same &&
      !(
        kind === "task" &&
        (localStorage.useFlags || filter.flag || filter.sort === "flag")
      )
    ) {
      unchanged = true;
      return;
    }
    sources[kind] = result.sources;
    if (kind === "event") registerCalendars(result.sources);
    data[kind] = result.rows.map((x) => ({
      ...x,
      kind,
    }));
    delete errors[kind];
    if (
      kind === "task" &&
      (localStorage.useFlags || filter.flag || filter.sort === "flag")
    )
      flags();
  } catch (e) {
    if (rev === revisions[kind]) {
      errors[kind] = localizeError(e);
      notice(names[kind] + " · " + e);
    }
  } finally {
    if (rev === revisions[kind]) {
      delete pendingRead[kind];
      loading[kind] = false;
      if (unchanged) updateStatus();
      else if (mode === kind || mode === "all" || month || errors[kind])
        render();
      else {
        calendar();
        updateStatus();
      }
    }
  }
}
function refresh(force = false) {
  enabled.forEach((k) => {
    if (!loading[k]) load(k, force);
  });
  render();
}
const modal = $("#modal");
function settings(jump = false) {
  modal.innerHTML =
    `<h2>${tr("連接與設定")}</h2><label for="language">${tr("語言")}</label>
    <select id="language"><option lang="zh-Hant" value="zh-Hant">繁體中文</option><option lang="en" value="en">English</option></select>
    <p>${tr("勾選後即會要求系統授權，每分鐘重新讀取。取消全部勾選可回到範例模式。")}</p>` +
    ["event", "task", "mail"]
      .map(
        (k) =>
          `<label><input class="service" type="checkbox" value="${k}" ${enabled.includes(k) ? "checked" : ""}>　${names[k]}</label><small>${esc(errors[k] || { event: tr("當月行程 · 可指定寫入行事曆"), task: tr("所有清單 · 可指定寫入清單"), mail: tr("透過 Apple 郵件 · 每個 Gmail 收件匣前 40 封，回覆開啟草稿") }[k])}</small>`,
      )
      .join("") +
    `<p id="metrics"></p><div id="chooser"></div><p>${tr("郵件轉成行程或提醒時只複製主旨與寄件者。天氣僅傳送所選城市的座標至 Open-Meteo。")}</p><div class="actions"><button id="apply" class="primary">${tr("套用連接")}</button><button id="cancel">${tr("取消")}</button></div>`;
  $("#language").value = uiLanguage;
  $("#language").onchange = ({ target }) => {
    localStorage.language = target.value;
    window.location.reload();
  };
  $("#metrics").textContent = metrics();
  if (!demo()) {
    const t = performance.now();
    invoke("ping", {})
      .then(() => {
        mailTiming.IPC = (performance.now() - t).toFixed(2);
        const m = $("#metrics");
        if (m) m.textContent = metrics();
      })
      .catch(() => {});
  }
  const checks = [];
  const chooser = $("#chooser");
  chooser.innerHTML =
    `<h3>${tr("顯示的行事曆")}</h3><small>${tr("節日與訂閱預設關閉。選擇只影響 Neon Relay，未來新增的行事曆需另行勾選。")}</small>`;
  for (const k of ["event", "task"]) {
    if (k === "task")
      chooser.insertAdjacentHTML("beforeend", `<h3>${tr("顯示的提醒清單")}</h3>`);
    if (!sources[k]?.length)
      chooser.insertAdjacentHTML(
        "beforeend",
        "<p>" +
          (loading[k]
            ? tr("正在載入，請稍後重新開啟設定")
            : tr("連接後可在這裡勾選來源")) +
          "</p>",
      );
    const sorted = [...(sources[k] || [])].sort(
      (a, b) =>
        Number(!!a.optional) - Number(!!b.optional) ||
        a.account.localeCompare(b.account),
    );
    let group = "";
    for (const c of sorted) {
      const account = c.optional ? tr("節日與訂閱 · ") + c.account : c.account;
      if (account !== group) {
        const h = document.createElement("small");
        h.textContent = group = account;
        chooser.append(h);
      }
      const label = document.createElement("label"),
        box = document.createElement("input"),
        dot = document.createElement("i");
      box.type = "checkbox";
      box.checked = !hidden.has(c.id);
      dot.style.background = c.color || workspaceColor(k);
      label.append(box, dot, c.name + (c.write ? "" : tr(" · 唯讀")));
      chooser.append(label);
      checks.push({ k, box, c });
    }
  }
  $("#cancel").onclick = () => modal.close();
  $("#apply").textContent = tr("儲存設定");
  $("#apply").onclick = () => {
    const eventChecks = checks.filter((o) => o.k === "event");
    if (!demo() && eventChecks.length)
      localStorage.calendarIds = JSON.stringify(
        eventChecks.filter((o) => o.box.checked).map((o) => o.c.id),
      );
    for (const { box, c } of checks)
      box.checked ? hidden.delete(c.id) : hidden.add(c.id);
    localStorage.excluded = JSON.stringify([...hidden]);
    const next = [...modal.querySelectorAll(".service:checked")].map(
      (x) => x.value,
    );
    if (
      next.length === enabled.length &&
      next.every((k) => enabled.includes(k))
    ) {
      modal.close();
      selection = "";
      render();
      if (enabled.includes("event")) load("event", true);
      return;
    }
    enabled = next;
    localStorage.services = JSON.stringify(enabled);
    kinds.forEach((k) => (revisions[k] = (revisions[k] || 0) + 1));
    data = {};
    lastRead = {};
    pendingRead = {};
    timings = {};
    folder = "inbox";
    customFolders = [];
    folderCache.clear();
    mailTotals.clear();
    snapshots.clear();
    directoryChecked = 0;
    mailAccounts = [];
    mailWarnings = [];
    lastMail = "";
    flagStatus = "";
    sources = {};
    loading = {};
    errors = {};
    bodyId = bodyText = "";
    modal.close();
    if (demo()) examples();
    refresh();
  };
  modal.showModal();
  modal.scrollTop = 0;
  if (jump === true) chooser.scrollIntoView();
}
function edit(kind, x, from, anchor = day) {
  const start =
    x?.start ||
    new Date(anchor).setHours(Math.min(23, new Date().getHours() + 1), 0, 0, 0);
  modal.innerHTML = `<form><h2>${tr(x ? "編輯項目" : "新增項目")} ${demo() ? tr("· 範例") : ""}</h2><select id="kind" ${x ? "disabled" : ""}><option value="event">${tr("行事曆")}</option><option value="task">${tr("提醒事項")}</option></select><select id="target" aria-label="${tr("儲存位置")}"></select><input required placeholder="${tr("標題")}" id="title"><select id="precision" aria-label="${tr("日期格式")}"></select><section id="picker" data-edit="${esc(x?.id || "")}"></section><label id="begin">${tr("開始或到期時間")}<input type="datetime-local" required id="start" value="${local(start)}"></label><label id="finish">${tr("結束時間")}<input type="datetime-local" id="end" value="${local(x?.end || start + 3600000)}"></label><textarea rows="4" placeholder="${tr("備註 · 可加入 #考研 #工作")}"></textarea><small id="error"></small><div class="actions"><button class="primary">${tr("儲存")}</button><button type="button" id="cancel">${tr("取消")}</button></div></form>`;
  $("#title").value = x?.title || from?.title || "";
  $("textarea").value = x?.notes || (from ? tr("來自 Gmail · ") + from.source : "");
  $("#kind").value = kind;
  const precision = $("#precision"),
    target = $("#target"),
    first = $("#start"),
    last = $("#end");
  const updatePicker = installTimePicker(first, last, precision, $("#kind"));
  function changePrecision() {
    const timed = precision.value === "time",
      none = precision.value === "none";
    $("#begin").hidden = none || timed;
    first.required = !none;
    $("#finish").hidden = timed || $("#kind").value === "task";
    last.required = !$("#finish").hidden;
    for (const el of [first, last]) {
      const old = el.value;
      el.type = timed ? "datetime-local" : "date";
      el.value = timed
        ? old.includes("T")
          ? old
          : old + "T09:00"
        : old.slice(0, 10);
    }
    updatePicker();
  }
  $("#kind").onchange = () => {
    const k = $("#kind").value,
      task = k === "task";
    const options = (sources[k] || []).filter(
      (c) => c.write && (k !== "event" || !hidden.has(c.id)),
    );
    target.innerHTML =
      options
        .map(
          (c) =>
            `<option value="${esc(c.id)}">${esc(c.account)} ／ ${esc(c.name)}${hidden.has(c.id) ? tr("（已隱藏）") : ""}</option>`,
        )
        .join("") || `<option value="">${tr("尚無可寫入來源")}</option>`;
    target.value =
      x?.sourceId ||
      options.find((c) => c.preferred && !hidden.has(c.id))?.id ||
      options.find((c) => !hidden.has(c.id))?.id ||
      options[0]?.id ||
      "";
    precision.innerHTML =
      `<option value="time">${tr("指定時間")}</option><option value="date">` +
      (task ? tr("僅日期") : tr("全天（結束日包含在內）")) +
      "</option>" +
      (task ? `<option value="none">${tr("不指定日期")}</option>` : "");
    precision.value =
      x?.all || x?.dateOnly ? "date" : x && !x.start ? "none" : "time";
    if (x?.all) last.value = local(x.end - 60000);
    changePrecision();
  };
  precision.onchange = changePrecision;
  $("#kind").onchange();
  $("#cancel").onclick = () => modal.close();
  first.onchange = () => {
    if (first.value)
      last.value =
        precision.value === "time"
          ? local(+new Date(first.value) + 3600000)
          : first.value;
  };
  $("form").onsubmit = async (e) => {
    e.preventDefault();
    let k = $("#kind").value,
      p = {
        kind: k,
        op: "save",
        title: $("#title").value.trim(),
        notes: $("textarea").value,
        start: +new Date($("#start").value),
        end: +new Date($("#end").value),
      };
    p.sourceId = target.value;
    if (!p.sourceId)
      return ($("#error").textContent = tr("請先連接服務並選擇可寫入的來源"));
    p.all = k === "event" && precision.value === "date";
    p.dateOnly = k === "task" && precision.value === "date";
    p.undated = precision.value === "none";
    if (p.undated) p.start = start;
    if (precision.value === "date") {
      p.start = +new Date(first.value + "T00:00");
      if (p.all) {
        let end = new Date(last.value + "T00:00");
        p.end = end.setDate(end.getDate() + 1);
      }
    }
    if (x) {
      p.id = x.id;
      p.version = x.version;
    }
    if (demo()) {
      p.source = sources[k].find((c) => c.id === p.sourceId).name;
      if (p.undated) p.start = 0;
    }

    if (!p.title || (k === "event" && !(p.end > p.start)))
      return ($("#error").textContent = tr("請確認標題、起訖時間"));
    if (!demo() && !enabled.includes(k))
      return ($("#error").textContent = tr("請先連接") + names[k]);
    const btn = $("form button");
    btn.disabled = true;
    try {
      if (demo()) {
        if (x) Object.assign(x, p);
        else data[k].push({ ...p, id: String(Date.now()) });
      } else {
        await bridge(p);
        delete lastRead[k];
        delete pendingRead[k];
      }
      modal.close();
      if (k === "event" && mode === "event") {
        if (
          !rangeRows(
            [{ start: p.start, end: p.end }],
            day,
            agenda === "3" ? 3 : 30,
          ).length
        )
          day = new Date(p.start);
        if (!demo()) load("event");
        render();
      } else choose(p.undated ? day : new Date(p.start));
      if (p.undated) {
        mode = "task";
        render();
      }
      if (k === "task" && !demo()) load(k);
      notice(
        hidden.has(p.sourceId)
          ? tr("已儲存至隱藏來源，可從顯示來源開啟")
          : demo()
            ? tr("已暫存範例")
            : tr("已寫入") + names[k],
      );
    } catch (err) {
      $("#error").textContent = localizeError(err);
    } finally {
      btn.disabled = false;
    }
  };
  modal.showModal();
  modal.scrollTop = 0;
  $("#title").focus();
}
function skyline() {
  let seed = 124,
    r = () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    s = "";
  for (let i = 0; i < 115; i++)
    s += `<circle cx="${r() * 1000}" cy="${r() * 112}" r="${r()}" fill="white" opacity=".6"/>`;
  s +=
    '<defs><linearGradient id="sun" x2="0" y2="1"><stop stop-color="#fff8ce"/><stop offset="1" stop-color="#ff528d"/></linearGradient></defs><circle cx="550" cy="96" r="66" fill="url(#sun)"/>';
  for (let j = 0; j < 10; j++)
    s += `<path d="M482 ${86 + j * 7}h136" stroke="#91518d" stroke-width="${1 + j * 0.48}"/>`;
  for (let l = 0; l < 3; l++)
    for (let x = 0; x < 1000;) {
      let w = 12 + r() * 33,
        y =
          130 + l * 26 - r() * 80 + Math.max(0, 65 - Math.abs(x - 540) * 0.55),
        c = r() > 0.5 ? "#61eeff" : "#ff69ba";
      s += `<g fill="${["#544581", "#302957", "#151632"][l]}"><rect x="${x}" y="${y}" width="${w}" height="200"/><rect x="${x + 4}" y="${y - 8}" width="${w * 0.53}" height="10"/></g>`;
      if (r() > 0.56)
        s += `<path d="M${x + 8} ${y}v-26" stroke="#393057" stroke-width="2"/><circle class="pulse" cx="${x + 8}" cy="${y - 26}" r="1.7" fill="#ff668c"/><path d="M${x + 2} ${y + 2}v36" stroke="${c}" stroke-width="2"/>`;
      let windows = "";
      for (let j = 0; j < 9; j++)
        windows +=
          "M" +
          Math.round(x + 4 + (Math.floor(r() * 3) * w) / 4) +
          " " +
          Math.round(y + 6 + Math.floor(r() * 12) * 6) +
          "h" +
          Math.round(w / 6);
      s += '<path d="' + windows + '" stroke="' + c + '" opacity=".53"/>';
      x += w - 1;
    }
  $("#cityscape").innerHTML =
    `<svg viewBox="0 0 1000 200" preserveAspectRatio="xMidYMid slice">${s}<path class="flight" d="M0 49h68l9 -3h-20" stroke="#83fbff" fill="white"/><g id="rain" class="rain" stroke="#bbdcff" opacity=".45"><path d="${Array.from({ length: 160 }, () => `M${Math.round(r() * 1040)} ${Math.round(r() * 265 - 60)}l-3 12`).join("")}"/></g></svg>`;
}
async function climate() {
  const requested = city;
  let f;
  try {
    f = await invoke("forecast", { city });
  } catch {}
  if (city !== requested) return;
  weather = f;
  $("#weather").innerHTML =
    `<select aria-label="${tr("城市")}">` +
    ["台北", "中壢", "新竹", "台中", "台南", "高雄"]
      .map((c) => `<option value="${c}">${tr(c)}</option>`)
      .join("") +
    `</select><strong></strong><small></small><input type="range" min="0" max="12" value="0" aria-label="${tr("未來十二小時")}"><small>${tr("Open-Meteo · 未來 12 小時")}</small>`;
  const select = $("#weather select"),
    range = $("#weather input");
  select.value = city;
  select.onchange = () => {
    city = localStorage.city = select.value;
    climate();
  };
  range.oninput = () => {
    let h = +range.value,
      i = f
        ? f.hourly.time.indexOf(f.current.time.slice(0, 13) + ":00") + h
        : 0,
      code = f ? (h ? f.hourly.weather_code[i] : f.current.weather_code) : 0,
      temp = f
        ? h
          ? f.hourly.temperature_2m[i]
          : f.current.temperature_2m
        : 0,
      rain = code >= 51;
    $("#rain").style.display = rain ? "" : "none";
    $("#cityscape").style.filter = rain
      ? "saturate(.58) brightness(.75)"
      : code > 1
        ? "hue-rotate(18deg)"
        : "none";
    $("#weather strong").textContent = f
      ? Math.round(temp) +
        "° " +
        (code >= 95
          ? tr("雷雨")
          : rain
            ? tr("降水")
            : code >= 45
              ? tr("霧")
              : code > 1
                ? tr("多雲")
                : tr("晴"))
      : tr("離線");
    $("#weather small").textContent = f
      ? (h ? f.hourly.time[i].slice(-5) : tr("現在")) +
        tr("　降雨機率 ") +
        f.hourly.precipitation_probability[i] +
        "%"
      : tr("無法取得預報");
    range.disabled = !f;
  };
  range.oninput();
}
$("#query").oninput = () => {
  month = false;
  render();
};
$("#add").onclick = () =>
  mode === "mail" && !month
    ? compose()
    : edit(
        mode === "task" || (!demo() && !enabled.includes("event"))
          ? "task"
          : "event",
      );
$("#settings").onclick = settings;
$("#today").onclick = () => goDate(new Date());
$("#refresh").onclick = () => {
  refresh(true);
  climate();
};
document.oncontextmenu = (event) => { openWorkspaceAppearance(event); };
onkeydown = (e) => {
  if ((e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) && openWorkspaceAppearance(e))
    return;
  if (e.metaKey && !modal.open) {
    if (e.key === "k") $("#query").focus();
    if (e.key === "t" && !["INPUT", "TEXTAREA"].includes(e.target.tagName)) {
      e.preventDefault();
      goDate(new Date());
    }
    if (e.key === "n") $("#add").click();
  }
};
let lastDay = key(Date.now());
function tick() {
  if (lastDay !== key(Date.now())) {
    lastDay = key(Date.now());
    render();
  }
  $("time").textContent = clock(Date.now());
}
if (document.documentElement) document.documentElement.lang = uiLanguage;
$("#settings").textContent = "⚙　" + tr("連接與設定");
$("#query").placeholder = tr("搜尋標題、寄件者或備註　　 ⌘ K");
$("#sources").textContent = tr("顯示來源");
$("#today").textContent = tr("今天");
$("#refresh").title = tr("重新同步");
const overviewLayoutSwitch = $("#overview-layout-switch");
const overviewCompactButton = $('[data-overview-mode="compact"]');
const overviewDetailButton = $('[data-overview-mode="detail"]');
overviewLayoutSwitch.setAttribute("aria-label", tr("總覽版面"));
overviewCompactButton.textContent = tr("精簡");
overviewDetailButton.textContent = tr("詳細");
for (const [button, layout] of [[overviewCompactButton, "compact"], [overviewDetailButton, "detail"]]) {
  button.onclick = () => {
    localStorage.overviewLayout = layout;
    render();
  };
}
const timeOrderControl = $("#time-order");
timeOrderControl.setAttribute("aria-label", tr("時間排序"));
timeOrderControl.title = tr("時間排序");
$('#time-order option[value="asc"]').textContent = tr("最早在前");
$('#time-order option[value="desc"]').textContent = tr("最新在前");
timeOrderControl.onchange = () => {
  localStorage["timeOrder." + mode] = timeOrderControl.value;
  pageSize = 60;
  selection = "";
  render();
  $("#list").parentElement?.scrollTo(0, 0);
};
initMailToolbar();
initUpdates();
initWheel();
tick();
setInterval(tick, 10000);
if (demo()) examples();
skyline();
refresh();
climate();
setInterval(() => {
  if (!demo() && !modal.open && !document.hidden) {
    for (const k of enabled)
      if (!loading[k] && (k !== "mail" || mode === "mail" || mode === "all"))
        load(k, false, true);
  }
}, 60000);
setInterval(climate, 1800000);
function drawMonth() {
  const root = $("#month");
  root.hidden = !month;
  $("#panels").style.display = month ? "none" : "";
  $("#layout").textContent = month ? tr("清單") : tr("月曆");
  if (!month) {
    root.innerHTML = "";
    return;
  }
  const y = day.getFullYear(),
    m = day.getMonth(),
    first = new Date(y, m, 1),
    items = flat()
      .filter((x) => x.kind !== "mail" && x.start)
      .sort((a, b) => a.start - b.start);
  root.innerHTML =
    `<div class="bar"><button id="back">${tr("‹ 上月")}</button><strong${appearanceAttrs("event")}>` +
    monthLabel(day) +
    `</strong><button id="forward">${tr("下月 ›")}</button></div><div class="monthgrid">` +
    weekdayLabels().map((x) => "<small>" + x + "</small>").join("") +
    "<i></i>".repeat(first.getDay()) +
    "</div>";
  $("#back").onclick = () => choose(new Date(y, m - 1, 1), true);
  $("#forward").onclick = () => choose(new Date(y, m + 1, 1), true);
  for (let n = 1; n <= new Date(y, m + 1, 0).getDate(); n++) {
    const d = new Date(y, m, n),
      end = new Date(y, m, n + 1),
      rows = items.filter(
        (x) =>
          x.start < end && (x.start >= d || (x.kind === "event" && x.end > d)),
      ),
      btn = document.createElement("button");
    btn.className = key(d) === key(day) ? "active" : "";
    btn.innerHTML =
      n +
      rows
        .slice(0, 3)
        .map(
          (x) =>
            `<span style="color:${accent(x)}">${x.done ? "✓ " : ""}${esc(x.title)}</span>`,
        )
        .join("") +
      (rows.length > 3 ? "<small>＋" + (rows.length - 3) + "</small>" : "");
    btn.onclick = () => choose(d);
    root.querySelector(".monthgrid").append(btn);
  }
}
$("#layout").onclick = () => {
  month = !month;
  $("#query").value = "";
  render();
};
$("#sources").onclick = () => settings(true);
let lastFocusSync = Date.now();
window.addEventListener("focus", () => {
  if (
    !modal.open &&
    !demo() &&
    !document.hidden &&
    Date.now() - lastFocusSync > 15000
  ) {
    lastFocusSync = Date.now();
    for (const k of ["event", "task", "mail"])
      if (
        enabled.includes(k) &&
        !loading[k] &&
        (k !== "mail" || mode === "mail")
      )
        load(k, false, true);
  }
});
