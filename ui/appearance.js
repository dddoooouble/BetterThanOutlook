const workspaceDefaults = {
  all: { color: "#58f6ec", glyph: "◈" },
  mail: { color: "#ba9aff", glyph: "✉" },
  event: { color: "#78e39b", glyph: "▦" },
  task: { color: "#ff9bb8", glyph: "◎" },
};
const workspaceEmojis = ["🏠", "✨", "📋", "📊", "📅", "🗓️", "⏰", "📌", "✉️", "📬", "💌", "📮", "✅", "🔔", "🎯", "🌿"];
const iconFileLimit = 32 * 1024 * 1024;
const iconColors = /^#[0-9a-f]{6}$/i;
const iconPng = /^data:image\/png;base64,[a-z0-9+/]+=*$/i;

let savedAppearance;
try {
  savedAppearance = JSON.parse(localStorage.workspaceAppearance || "{}");
} catch {}
const workspaceLooks = Object.fromEntries(Object.entries(workspaceDefaults).map(([kind, defaults]) => {
  const saved = savedAppearance?.[kind];
  const color = saved?.color ?? (kind === "event" ? localStorage.calendarColor : undefined);
  const icon = saved?.icon;
  return [kind, {
    color: iconColors.test(color || "") ? color : defaults.color,
    icon: typeof icon === "string" && icon.length < 110000 &&
      (workspaceEmojis.includes(icon) || iconPng.test(icon)) ? icon : "",
  }];
}));
const workspaceColor = (kind) => workspaceLooks[kind].color;
const workspaceAppearanceHint = tr("按右鍵自訂顏色與圖示");

function workspaceIcon(kind, icon = workspaceLooks[kind].icon) {
  if (iconPng.test(icon)) return `<img class="workspace-icon-image" src="${icon}" alt="" draggable="false">`;
  return esc(icon || workspaceDefaults[kind].glyph);
}

function appearanceAttrs(kind, focusable = true) {
  return ` data-appearance="${kind}" title="${esc(workspaceAppearanceHint)}" style="--workspace-accent:${workspaceColor(kind)}"${focusable ? ' tabindex="0"' : ""}`;
}

function iconAlphaBounds(image) {
  const width = image.naturalWidth, height = image.naturalHeight;
  const scale = Math.min(1, 128 / Math.max(width, height));
  const sample = document.createElement("canvas");
  sample.width = Math.max(1, Math.round(width * scale));
  sample.height = Math.max(1, Math.round(height * scale));
  const ctx = sample.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, sample.width, sample.height);
  const pixels = ctx.getImageData(0, 0, sample.width, sample.height).data;
  let left = sample.width, right = -1, top = sample.height, bottom = -1;
  for (let y = 0; y < sample.height; y++) {
    for (let x = 0; x < sample.width; x++) {
      if (pixels[(y * sample.width + x) * 4 + 3] < 24) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < left || bottom < top) throw Error(tr("找不到可顯示的圖片內容。"));
  if (!left && !top && right === sample.width - 1 && bottom === sample.height - 1)
    return null;
  // Retain antialiased edges when trimming transparent padding.
  left = Math.max(0, left - 1);
  top = Math.max(0, top - 1);
  right = Math.min(sample.width, right + 2);
  bottom = Math.min(sample.height, bottom + 2);
  return [
    left * width / sample.width,
    top * height / sample.height,
    (right - left) * width / sample.width,
    (bottom - top) * height / sample.height,
  ];
}

function cropWorkspaceIcon(image) {
  const canvas = document.createElement("canvas");
  const size = 128;
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.roundRect(0, 0, size, size, 28);
  ctx.clip();
  const bounds = iconAlphaBounds(image);
  if (bounds) {
    const [, , width, height] = bounds;
    const scale = (size - 16) / Math.max(width, height);
    const w = width * scale, h = height * scale;
    ctx.drawImage(image, ...bounds, (size - w) / 2, (size - h) / 2, w, h);
  } else {
    const width = image.naturalWidth, height = image.naturalHeight;
    const side = Math.min(width, height);
    ctx.drawImage(image, (width - side) / 2, (height - side) / 2, side, side, 0, 0, size, size);
  }
  return canvas.toDataURL("image/png");
}

async function loadWorkspaceIcon(file) {
  if (file.size > iconFileLimit) throw Error(tr("請選擇 32 MB 以下的圖片。"));
  let source;
  if (window.__TAURI__?.core) {
    try {
      source = await invoke("workspace_icon_thumbnail", await file.arrayBuffer());
    } catch {
      // WebKit can also decode images such as SVG that ImageIO does not handle.
    }
  }
  const objectUrl = source ? null : URL.createObjectURL(file);
  const image = new Image();
  image.src = source || objectUrl;
  try {
    try {
      await image.decode();
    } catch {
      throw Error(tr("無法開啟這張圖片。"));
    }
    return cropWorkspaceIcon(image);
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

function openWorkspaceAppearance(event) {
  const kind = event.target?.closest?.("[data-appearance]")?.dataset.appearance;
  if (modal.open || !Object.hasOwn(workspaceDefaults, kind)) return false;
  event.preventDefault();
  modal.innerHTML = `<form id="workspace-appearance-form">
    <h2>${esc(names[kind])} · ${tr("自訂外觀")}</h2>
    <div class="appearance-controls">
      <div id="appearance-preview" aria-hidden="true"></div>
      <label>${tr("顏色")}<input id="appearance-color" type="color"></label>
    </div>
    <fieldset class="appearance-emojis">
      <legend>${tr("內建 Emoji")}</legend>
      ${workspaceEmojis.map((emoji) => `<button type="button" data-emoji="${emoji}" aria-pressed="false">${emoji}</button>`).join("")}
    </fieldset>
    <label for="appearance-file">${tr("選擇圖示圖片")}</label>
    <input id="appearance-file" type="file">
    <small id="appearance-status" role="status"></small>
    <div class="actions">
      <button class="primary" id="save-appearance" type="submit">${tr("儲存")}</button>
      <button id="reset-appearance" type="button">${tr("還原預設")}</button>
      <button id="cancel-appearance" type="button">${tr("取消")}</button>
    </div>
  </form>`;
  const form = $("#workspace-appearance-form");
  const color = $("#appearance-color");
  const input = $("#appearance-file");
  const preview = $("#appearance-preview");
  const status = $("#appearance-status");
  const save = $("#save-appearance");
  const options = form.querySelectorAll("[data-emoji]");
  let icon = workspaceLooks[kind].icon;
  let importId = 0;
  color.value = workspaceColor(kind);
  const update = () => {
    preview.style.color = color.value;
    preview.innerHTML = workspaceIcon(kind, icon);
    options.forEach((option) => option.setAttribute("aria-pressed", String(option.dataset.emoji === icon)));
  };
  const selectIcon = (choice) => {
    importId++;
    input.value = "";
    save.disabled = false;
    status.textContent = "";
    icon = choice;
    update();
  };
  color.oninput = update;
  options.forEach((option) => {
    option.onclick = () => selectIcon(option.dataset.emoji);
  });
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    const current = ++importId;
    save.disabled = true;
    status.textContent = tr("正在準備圖示…");
    try {
      const cropped = await loadWorkspaceIcon(file);
      if (!form.isConnected || current !== importId) return;
      icon = cropped;
      status.textContent = "";
      update();
    } catch (error) {
      if (form.isConnected && current === importId) status.textContent = error.message;
    } finally {
      if (form.isConnected && current === importId) save.disabled = false;
    }
  };
  $("#reset-appearance").onclick = () => {
    color.value = workspaceDefaults[kind].color;
    selectIcon("");
  };
  $("#cancel-appearance").onclick = () => modal.close();
  form.onsubmit = (submitEvent) => {
    submitEvent.preventDefault();
    if (save.disabled) return;
    const next = { color: color.value, icon };
    localStorage.workspaceAppearance = JSON.stringify({ ...workspaceLooks, [kind]: next });
    workspaceLooks[kind] = next;
    modal.close();
    render();
  };
  update();
  modal.showModal();
  return true;
}
