// Results page logic (results.html).
const entries = (await (await fetch("/api/entries")).json()).reverse();
document.getElementById("h").textContent = entries.length + " entries";
// where the booth recognised speech in this browser when it last started (set by the kiosk page)
const mode = localStorage.getItem("booth.mode");
if (mode) document.getElementById("mode").textContent = mode;
document.getElementById("rows").replaceChildren(...entries.map((e) => {
  const tr = document.createElement("tr");
  if (e.unsent) tr.className = "unsent";
  for (const [v, cls] of [[new Date(e.ts).toLocaleTimeString(), ""], [e.game ?? "-", ""], [e.text, "t"]]) {
    const td = document.createElement("td");
    td.textContent = v;
    if (cls) td.className = cls;
    tr.append(td);
  }
  return tr;
}));
