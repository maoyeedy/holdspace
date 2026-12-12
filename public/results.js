// Results page logic (results.html).
const entries = (await (await fetch("/api/entries")).json()).reverse();
document.getElementById("h").textContent = entries.length + " entries";
document.getElementById("rows").replaceChildren(...entries.map((e) => {
  const tr = document.createElement("tr");
  if (e.unsent) tr.className = "unsent";
  for (const [v, cls] of [[new Date(e.ts).toLocaleTimeString(), ""], [e.card ?? e.game ?? "-", ""], [e.text, "t"]]) {
    const td = document.createElement("td");
    td.textContent = v;
    if (cls) td.className = cls;
    tr.append(td);
  }
  return tr;
}));
