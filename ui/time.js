function slotBounds(date, a, b, duration) {
  const from = Math.min(a, b),
    to = Math.max(a, b);
  const start = new Date(date + "T00:00");
  start.setMinutes(Math.min(from, 95) * 15);
  const end = new Date(date + "T00:00");
  end.setMinutes(to * 15);
  return [+start, a === b ? +start + duration : +end];
}
function installTimePicker(first, last, precision, kind) {
  const root = $("#picker"),
    fields = [first, last];
  let duration = +new Date(last.value) - new Date(first.value);
  if (!(duration > 0)) duration = 3600000;
  const isTask = () => kind.value === "task";
  const stamp = (i) => +new Date(fields[i].value);
  const write = (i, t) => {
    fields[i].value = local(t);
  };
  const wheels = [];
  root.innerHTML =
    `<div class="ends"></div><div class="lengths"></div><div id="track" title="${tr("點一下選開始時間，拖曳選整段")}"><div id="busy"></div><div id="interval"></div></div><div class="ticks"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div><small id="duration"></small>`;
  const track = $("#track");
  let busyKey = "";
  function paint() {
    if (root.hidden) return;
    const start = stamp(0),
      end = stamp(1);
    if (!Number.isFinite(start)) return;
    for (const w of wheels) {
      const date = new Date(stamp(w.idx));
      if (!Number.isFinite(+date)) continue;
      w.date.value = key(date);
      for (const col of w.parts) {
        const n = col.max === 24 ? date.getHours() : date.getMinutes();
        col.el.setAttribute("aria-valuenow", String(n));
        col.el.children[0].textContent = pad((n + col.max - 1) % col.max);
        col.el.children[1].textContent = pad(n);
        col.el.children[2].textContent = pad((n + 1) % col.max);
      }
    }
    const d = new Date(start),
      base = +shiftDate(d, 0),
      stop = +shiftDate(d, 1);
    if (busyKey !== key(d)) {
      busyKey = key(d);
      const events = rangeRows(
        flat().filter(
          (x) => x.kind === "event" && !x.all && x.id !== root.dataset.edit,
        ),
        d,
        1,
      );
      $("#busy").innerHTML = events
        .map(
          (e) =>
            `<i style="left:${(100 * (Math.max(e.start, base) - base)) / (stop - base)}%;width:${(100 * (Math.min(e.end, stop) - Math.max(e.start, base))) / (stop - base)}%;background:${accent(e)}"></i>`,
        )
        .join("");
    }
    const bar = $("#interval");
    bar.style.left = (100 * (start - base)) / (stop - base) + "%";
    bar.style.width = isTask()
      ? "3px"
      : Math.max(0.4, (100 * (Math.min(stop, end) - start)) / (stop - base)) +
        "%";
    const mins = Math.round((end - start) / 60000);
    $("#duration").textContent = isTask()
      ? tr("到期 ") + clock(start) + tr("　·　點選時間軸調整")
      : mins <= 0
        ? tr("結束時間必須晚於開始時間")
        : clock(start) +
          " → " +
          (key(start) === key(end) ? "" : key(end) + " ") +
          clock(end) +
          "　·　" +
          (mins >= 60 ? Math.floor(mins / 60) + tr(" 小時 ") : "") +
          (mins % 60 ? (mins % 60) + tr(" 分") : "") +
          tr("　·　拖曳選取時段");
    $("#duration").style.color = !isTask() && mins <= 0 ? "#ff768b" : "";
  }
  function update(i, t, roll = false) {
    if (!Number.isFinite(t)) return;
    if (!i) {
      write(0, t);
      write(1, t + duration);
    } else {
      if (roll && t <= stamp(0) && key(t) === key(stamp(0))) {
        const next = new Date(t);
        next.setDate(next.getDate() + 1);
        t = +next;
      }
      write(1, t);
      if (t > stamp(0)) duration = t - stamp(0);
    }
    paint();
  }
  for (let i = 0; i < 2; i++) {
    const card = document.createElement("div");
    card.className = "timeCard";
    card.innerHTML =
      '<label></label><input type="date"><div class="reels"></div>';
    root.querySelector(".ends").append(card);
    const input = card.querySelector("input"),
      parts = [];
    input.onchange = () => {
      if (input.value)
        update(i, +new Date(input.value + "T" + clock(stamp(i))));
      else paint();
    };
    for (const max of [24, 60]) {
      const col = document.createElement("div");
      col.className = "reel";
      col.tabIndex = 0;
      col.setAttribute("role", "spinbutton");
      col.setAttribute("aria-valuemin", "0");
      col.setAttribute("aria-valuemax", String(max - 1));
      col.innerHTML =
        '<button tabindex="-1" type="button"></button><strong></strong><button type="button" tabindex="-1"></button>';
      const spin = (delta) => {
        const d = new Date(stamp(i));
        if (max === 24) d.setHours(d.getHours() + delta);
        else d.setMinutes(d.getMinutes() + delta);
        update(i, +d, true);
      };
      col.children[0].onclick = () => spin(-1);
      col.children[2].onclick = () => spin(1);
      col.onkeydown = (e) => {
        if (["ArrowUp", "ArrowDown"].includes(e.key)) {
          e.preventDefault();
          spin(e.key === "ArrowUp" ? -1 : 1);
        }
      };
      let sum = 0,
        prev = 0;
      col.onwheel = (e) => {
        e.preventDefault();
        const now = Date.now();
        if (now - prev > 150) sum = 0;
        prev = now;
        sum += e.deltaY * (e.deltaMode ? 36 : 1);
        if (Math.abs(sum) >= 24) {
          spin(Math.sign(sum));
          sum = 0;
        }
      };
      let y = null;
      col.onpointerdown = (e) => {
        if (e.target.tagName === "BUTTON") return;
        y = e.clientY;
        col.setPointerCapture(e.pointerId);
      };
      col.onpointermove = (e) => {
        if (y === null) return;
        const steps = Math.trunc((y - e.clientY) / 18);
        if (steps) {
          spin(steps);
          y -= steps * 18;
        }
      };
      col.onlostpointercapture = () => (y = null);
      if (max === 60) card.querySelector(".reels").append("：");
      card.querySelector(".reels").append(col);
      parts.push({ el: col, max });
    }
    wheels.push({ idx: i, card, date: input, parts });
  }
  for (const mins of [15, 30, 45, 60, 90, 120]) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = mins + tr(" 分");
    b.onclick = () => update(1, stamp(0) + mins * 60000);
    root.querySelector(".lengths").append(b);
  }
  let drag = null;
  const slot = (e) => {
    const r = track.getBoundingClientRect();
    return Math.max(
      0,
      Math.min(96, Math.round((96 * (e.clientX - r.left)) / r.width)),
    );
  };
  function preview(e) {
    if (!drag) return;
    const n = slot(e),
      [a, b] = slotBounds(drag.date, isTask() ? n : drag.n, n, drag.duration);
    write(0, a);
    write(1, b);
    duration = b - a;
    paint();
  }
  track.onpointerdown = (e) => {
    drag = { date: key(stamp(0)), n: slot(e), duration };
    track.setPointerCapture(e.pointerId);
    preview(e);
  };
  track.onpointermove = preview;
  track.onpointerup = (e) => {
    preview(e);
    drag = null;
  };
  track.onlostpointercapture = () => (drag = null);
  return () => {
    root.hidden = precision.value !== "time";
    if (root.hidden) return;
    wheels[1].card.hidden = isTask();
    root.querySelector(".lengths").hidden = isTask();
    for (const w of wheels) {
      const label = w.idx ? tr("結束") : isTask() ? tr("到期") : tr("開始");
      w.card.querySelector("label").textContent = label;
      w.date.setAttribute("aria-label", label + tr("日期"));
      w.parts.forEach((p) =>
        p.el.setAttribute(
          "aria-label",
          label + (p.max === 24 ? tr("小時") : tr("分鐘")),
        ),
      );
    }
    if (!(stamp(1) > stamp(0))) write(1, stamp(0) + duration);
    else duration = stamp(1) - stamp(0);
    paint();
  };
}
