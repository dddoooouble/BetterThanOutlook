function run(argv) {
  const p = JSON.parse(argv[0]),
    r = Application("Reminders").reminders;
  if (p.op === "flags") return JSON.stringify(r.whose({ flagged: true }).id());
  const normalize = (id) =>
    String(id)
      .split("/")
      .pop()
      .replace(/\.ics$/i, "")
      .toLowerCase();
  const keys = [normalize(p.nativeId), normalize(p.external || "")].filter(
    Boolean,
  );
  const matches = r.id().filter((id) => keys.indexOf(normalize(id)) >= 0);
  if (matches.length !== 1) throw Error("無法唯一識別 Apple 提醒，未變更旗標");
  p.nativeId = matches[0];
  const target = r.byId(p.nativeId);
  if (target.id() !== p.nativeId) throw Error("找不到提醒，請重新整理");
  target.flagged = p.value;
  return JSON.stringify(target.flagged());
}
