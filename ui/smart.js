// Local calendar days keep the seven-day window correct across DST boundaries.
function tagsOf(x) {
  return [
    ...new Set(
      ((x.title || "") + " " + (x.notes || ""))
        .normalize("NFC")
        .match(/[#＃][\p{L}\p{M}\p{N}_-]+/gu)
        ?.map((t) => t.slice(1).toLowerCase()) || [],
    ),
  ];
}
function dueClass(x, now = new Date()) {
  if (x.kind !== "task" || !x.start) return "none";
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (x.start < today) return "late";
  if (x.start < new Date(+today).setDate(today.getDate() + 1)) return "today";
  if (x.start < new Date(+today).setDate(today.getDate() + 7)) return "week";
  return "later";
}
function urgent(x) {
  return !x.done && dueClass(x) === "today";
}
function matchesTask(x, f, now = new Date()) {
  const due = dueClass(x, now);
  return (
    (f.completed || !x.done) &&
    (!f.flag || x.flagged) &&
    (!f.tag || tagsOf(x).includes(f.tag)) &&
    (!f.due || f.due === due || (f.due === "week" && due === "today"))
  );
}
function sortTask(x, y, f) {
  const rank = (t) =>
    ({ today: 0, late: 1, week: 2, later: 3, none: 4 })[dueClass(t)];
  const time = (t) =>
    t.start
      ? t.dateOnly
        ? new Date(t.start).setHours(23, 59, 59)
        : t.start
      : Infinity;
  const flag = Number(!!y.flagged) - Number(!!x.flagged);
  return (
    Number(!!x.done) - Number(!!y.done) ||
    (f.sort === "flag"
      ? flag
      : f.sort === "priority"
        ? (x.priority || 10) - (y.priority || 10)
        : f.sort === "date"
          ? 0
          : rank(x) - rank(y)) ||
    time(x) - time(y) ||
    flag ||
    x.title.localeCompare(y.title)
  );
}
function canonicalId(id) {
  return String(id || "")
    .split("/")
    .pop()
    .replace(/\.ics$/i, "")
    .toLowerCase();
}
function bindFlags(rows, ids) {
  const lookup = new Map(ids.map((id) => [canonicalId(id), id]));
  for (const x of rows) {
    x.nativeId =
      lookup.get(canonicalId(x.id)) || lookup.get(canonicalId(x.external));
    x.flagged = !!x.nativeId;
  }
  return ids.length - rows.filter((x) => x.flagged).length;
}
