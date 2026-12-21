// Golf GPS: yardas en vivo desde tu ubicación hasta el green y los búnkeres.
// Mapa de OpenStreetMap (© colaboradores de OpenStreetMap), guardado en el teléfono tras la primera carga.
{
const YD = 1.09361;
// Each course: its OpenStreetMap way, the copy saved in this repo (courses/<id>.json, made by the GitHub Action),
// and its centre, used to pick the course from the GPS.
const COURSES = [
  { id: "santa-martina", name: "Santa Martina", way: 307908939, lat: -33.2772, lon: -70.5365 },
  { id: "mapocho", name: "Mapocho", way: 25422838, lat: -33.4254, lon: -70.8074 },
  { id: "sport-frances", name: "Sport Francés", way: 23365878, lat: -33.3804, lon: -70.5643 },
  { id: "prince-of-wales", name: "Prince of Wales", way: 23362059, lat: -33.4337, lon: -70.5647 },
];
const NEAR_M = 1800;
const SERVERS = ["https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
const queryOf = c => `[out:json][timeout:40];
way(${c.way})->.c;
.c out geom;
.c map_to_area->.a;
(nwr["golf"](area.a);nwr["natural"="water"](area.a););
out geom;`;
const keyOf = c => "golfgps-osm-v2-" + c.id;
try { localStorage.removeItem("golfgps-osm-v1"); } catch {}

const $ = id => document.getElementById(id);
const S = { holes: [], feats: [], i: 0, auto: true, me: null, acc: null, tap: null, view: null, course: null, picked: false, loadId: 0 };
const courseById = id => COURSES.find(c => c.id === id);
// Rough distance in metres between two lat/lon points, good enough to tell the courses apart.
const llDist = (a, b) => Math.hypot((a[1] - b[1]) * 111320 * Math.cos(a[0] * Math.PI / 180), (a[0] - b[0]) * 110540);
// The GPS fix, but only when it is at the course shown (from home, yards from the tee make more sense).
const here = () => S.me && S.ll && llDist(S.ll, [S.course.lat, S.course.lon]) < NEAR_M ? S.me : null;
const courseNear = ll => COURSES.map(c => [llDist(ll, [c.lat, c.lon]), c]).filter(([d]) => d < NEAR_M).sort((a, b) => a[0] - b[0])[0]?.[1];

// ---------- geometry (metres, flat projection around the course) ----------
let lat0 = -33.33, lon0 = -70.5, kx = 111320 * Math.cos(lat0 * Math.PI / 180);
const proj = (lat, lon) => [(lon - lon0) * kx, (lat - lat0) * 110540];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const segDist = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy; let t = l ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l : 0; t = Math.max(0, Math.min(1, t)); return dist(p, [a[0] + t * dx, a[1] + t * dy]); };
const lineDist = (p, pts) => pts.length < 2 ? dist(p, pts[0]) : Math.min(...pts.slice(1).map((b, i) => segDist(p, pts[i], b)));
const ringDist = (p, pts) => lineDist(p, [...pts, pts[0]]);
const centroid = pts => { let x = 0, y = 0; pts.forEach(q => { x += q[0]; y += q[1]; }); return [x / pts.length, y / pts.length]; };
const inside = (p, pts) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const a = pts[i], b = pts[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const len = pts => pts.slice(1).reduce((s, b, i) => s + dist(pts[i], b), 0);
const yd = m => Math.round(m * YD);
const band = (line, w) => {
  const pts = line.map(q => [...q]); pts[0] = [pts[0][0] + (pts[1][0] - pts[0][0]) * 0.3, pts[0][1] + (pts[1][1] - pts[0][1]) * 0.3];
  const L = [], R = [];
  pts.forEach((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / l * w, ny = (b[0] - a[0]) / l * w; L.push([p[0] + nx, p[1] + ny]); R.unshift([p[0] - nx, p[1] - ny]);
  });
  return [...L, ...R];
};

// ---------- data ----------
const geomOf = el => {
  if (el.type === "node") return [[el.lat, el.lon]];
  if (el.type === "way") return (el.geometry || []).map(g => [g.lat, g.lon]);
  if (el.type === "relation") { const out = []; (el.members || []).filter(m => m.role !== "inner" && m.geometry).forEach(m => m.geometry.forEach(g => out.push([g.lat, g.lon]))); return out; }
  return [];
};

async function fetchOSM(c) {
  let last = "";
  // First the copy saved in this repo, then the Overpass servers.
  try {
    const r = await fetch("courses/" + c.id + ".json", { cache: "no-cache" });
    if (r.ok) { const j = await r.json(); if (j.elements?.some(e => e.tags?.golf === "hole")) return j; }
  } catch (e) { last = "courses/" + c.id + ".json"; }
  for (const url of SERVERS) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 45000);
    try {
      const r = await fetch(url, { method: "POST", body: new URLSearchParams({ data: queryOf(c) }), signal: ctl.signal });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json();
      if (!j.elements?.length) throw new Error("vacío");
      return j;
    } catch (e) { last = e.message || String(e); } finally { clearTimeout(timer); }
  }
  throw new Error(last);
}

function build(osm) {
  const els = osm.elements, course = els.find(e => e.tags?.leisure === "golf_course");
  if (course?.bounds) { lat0 = (course.bounds.minlat + course.bounds.maxlat) / 2; lon0 = (course.bounds.minlon + course.bounds.maxlon) / 2; }
  else { const g = geomOf(els.find(e => geomOf(e).length) || {})[0]; if (g) [lat0, lon0] = g; }
  kx = 111320 * Math.cos(lat0 * Math.PI / 180);
  const opt = [...$("course").options].find(o => o.value === S.course.id);
  if (opt && course?.tags?.name) opt.textContent = course.tags.name;
  const kind = t => t.golf === "green" ? "green" : t.golf === "bunker" ? "bunker" : t.golf === "fairway" ? "fair" : t.golf === "tee" ? "tee"
    : /water/.test(t.golf || "") || t.natural === "water" ? "water" : t.golf === "rough" ? "rough" : null;
  const feats = [], byHole = {}, pins = [];
  for (const e of els) {
    const t = e.tags || {}, pts = geomOf(e).map(g => proj(g[0], g[1]));
    if (!pts.length) continue;
    if (t.golf === "pin") { pins.push(pts[0]); continue; }
    if (t.golf === "hole" && pts.length > 1) {
      const n = parseInt(t.ref, 10); if (!n) continue;
      if (!byHole[n] || len(pts) > len(byHole[n].line)) byHole[n] = { n, par: parseInt(t.par, 10) || null, line: pts, dist: parseFloat(t.dist) || null };
      continue;
    }
    const k = kind(t); if (k && pts.length > 2) feats.push({ k, pts, c: centroid(pts) });
  }
  const holes = Object.values(byHole).sort((a, b) => a.n - b.n);
  for (const h of holes) {
    const end = h.line[h.line.length - 1];
    const greens = feats.filter(f => f.k === "green").map(f => [ringDist(end, f.pts), f]).filter(([d]) => d < 60).sort((a, b) => a[0] - b[0]);
    const pin = pins.map(p => [dist(p, end), p]).filter(([d]) => d < 60).sort((a, b) => a[0] - b[0])[0]?.[1];
    h.green = greens[0]?.[1] || null;
    h.pin = pin || (h.green ? h.green.c : end);
    // OpenStreetMap has no green drawn here: a green about 28 m across around the pin, marked as estimated.
    if (!h.green) { h.green = { k: "green", pts: Array.from({ length: 24 }, (_, i) => [h.pin[0] + 14 * Math.cos(i * Math.PI / 12), h.pin[1] + 14 * Math.sin(i * Math.PI / 12)]), c: h.pin, approx: true }; feats.push(h.green); }
    h.tee = h.line[0];
    h.bunkers = feats.filter(f => f.k === "bunker" && lineDist(f.c, [...h.line, h.pin]) < 45);
    h.water = feats.filter(f => f.k === "water" && lineDist(f.c, h.line) < 90);
    h.yd = h.dist ? Math.round(h.dist) : yd(len(h.line));
    // A hole with no fairway drawn in OpenStreetMap gets a band 44 m wide along its line, from the landing area to the green.
    if (!feats.some(f => f.k === "fair" && lineDist(f.c, h.line) < 40)) feats.unshift({ k: "fair", pts: band(h.line, 22), c: centroid(h.line), made: true });
  }
  S.holes = holes; S.feats = feats;
  // The projection just moved to the course centre: place the last GPS fix again.
  if (S.ll) S.me = proj(S.ll[0], S.ll[1]);
}

async function load(force) {
  const c = S.course, id = ++S.loadId, KEY = keyOf(c);
  let osm = null;
  if (!force) try { osm = JSON.parse(localStorage.getItem(KEY) || "null"); } catch {}
  if (!osm) {
    showMsg("Descargando el mapa de " + c.name + " (solo la primera vez)…");
    try { osm = await fetchOSM(c); try { localStorage.setItem(KEY, JSON.stringify(osm)); } catch {} }
    catch (e) {
      try { osm = JSON.parse(localStorage.getItem(KEY) || "null"); } catch {}
      if (id !== S.loadId) return;
      if (!osm) { showMsg("No se pudo bajar el mapa. Revisa tu conexión y toca Actualizar mapa."); return; }
    }
  }
  if (id !== S.loadId) return; // the course was changed while this one was loading
  build(osm);
  if (!S.holes.length) { showMsg("OpenStreetMap no tiene los hoyos dibujados para esta cancha."); return; }
  showMsg("");
  fromHash();
  if (S.auto && S.me) { const n = nearestHole(S.me); if (n >= 0) S.i = n; }
  render();
}

// ---------- view: the hole turned so the tee is at the bottom and the green at the top ----------
function makeView(h) {
  const t = h.tee, p = h.pin, a = Math.atan2(p[0] - t[0], p[1] - t[1]), c = Math.cos(a), s = Math.sin(a);
  const to = q => { const x = q[0] - t[0], y = q[1] - t[1]; return [x * c - y * s, -(x * s + y * c)]; };
  const from = v => { const x = v[0], y = -v[1]; return [x * c + y * s + t[0], -x * s + y * c + t[1]]; };
  const pts = [...h.line, p, ...(h.green?.pts || [])].map(to);
  let x0 = Math.min(...pts.map(q => q[0])), x1 = Math.max(...pts.map(q => q[0])), y0 = Math.min(...pts.map(q => q[1])), y1 = Math.max(...pts.map(q => q[1]));
  const box = $("mapbox").getBoundingClientRect(), ratio = Math.max(0.3, box.width / Math.max(box.height, 1));
  const m = 30; let H = y1 - y0 + 2 * m, W = Math.max(x1 - x0 + 2 * m, H * ratio);
  if (W > H * ratio) H = W / ratio;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return { to, from, vb: [cx - W / 2, cy - H / 2, W, H] };
}

const NS = "http://www.w3.org/2000/svg";
const pathOf = (pts, v, close) => pts.map((q, i) => { const [x, y] = v.to(q); return (i ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1); }).join("") + (close ? "Z" : "");
const COL = { rough: "#174a30", fair: "#2f7a4c", water: "#5aa6d8", green: "#8fd39c", tee: "#e9f3e4", bunker: "#ebd48c" };
const ORDER = ["rough", "fair", "water", "green", "tee", "bunker"];

function drawMap() {
  const h = S.holes[S.i], v = S.view = makeView(h), svg = $("map"), r = v.vb[3] * 0.012;
  svg.setAttribute("viewBox", v.vb.map(n => n.toFixed(1)).join(" "));
  let out = "";
  for (const k of ORDER) S.feats.filter(f => f.k === k).forEach(f => out += `<path d="${pathOf(f.pts, v, true)}" fill="${COL[k]}"/>`);
  out += `<path d="${pathOf(h.line, v)}" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="${r * 0.35}" stroke-dasharray="${r * 1.2} ${r * 1.2}" stroke-linecap="round"/>`;
  const [tx, ty] = v.to(h.tee), [px, py] = v.to(h.pin);
  out += `<rect x="${tx - r}" y="${ty - r}" width="${2 * r}" height="${2 * r}" rx="${r / 3}" fill="#e9f3e4"/>`;
  out += `<line x1="${px}" y1="${py}" x2="${px}" y2="${py - r * 4}" stroke="#fff" stroke-width="${r * 0.3}"/><path d="M${px} ${py - r * 4}l${r * 2.2} ${r * 0.8}l${-r * 2.2} ${r * 0.8}z" fill="#f2d98b"/><circle cx="${px}" cy="${py}" r="${r * 0.5}" fill="#123d27"/>`;
  out += `<g id="tapg"></g><g id="meg"></g>`;
  svg.innerHTML = out;
  drawMe(); drawTap();
}

function drawMe() {
  const g = document.getElementById("meg"); if (!g || !S.view) return;
  const v = S.view, r = v.vb[3] * 0.012, h = S.holes[S.i];
  const me = here();
  if (!me) { g.innerHTML = ""; return; }
  const [x, y] = v.to(me), [px, py] = v.to(h.pin), acc = Math.min(S.acc || 0, 60);
  g.innerHTML = `<line x1="${x}" y1="${y}" x2="${px}" y2="${py}" stroke="#f2d98b" stroke-width="${r * 0.3}" stroke-opacity=".8"/>` +
    (acc > 4 ? `<circle cx="${x}" cy="${y}" r="${acc}" fill="#6ab0ff" fill-opacity=".18"/>` : "") +
    `<circle cx="${x}" cy="${y}" r="${r * 1.1}" fill="#fff"/><circle cx="${x}" cy="${y}" r="${r * 0.75}" fill="#2f7cf6"/>`;
}

function drawTap() {
  const g = document.getElementById("tapg"), info = $("tapinfo"); if (!g) return;
  if (!S.tap) { g.innerHTML = ""; info.style.display = "none"; return; }
  const v = S.view, r = v.vb[3] * 0.012, h = S.holes[S.i], from = here() || h.tee;
  const [ax, ay] = v.to(from), [tx, ty] = v.to(S.tap), [px, py] = v.to(h.pin);
  g.innerHTML = `<polyline points="${ax},${ay} ${tx},${ty} ${px},${py}" fill="none" stroke="#fff" stroke-width="${r * 0.3}"/><circle cx="${tx}" cy="${ty}" r="${r * 0.9}" fill="#fff" stroke="#123d27" stroke-width="${r * 0.3}"/>`;
  info.innerHTML = `Hasta ahí <b>${yd(dist(from, S.tap))} yd</b> · de ahí al green <b>${yd(dist(S.tap, h.pin))} yd</b>`;
  info.style.display = "block";
}

// ---------- numbers ----------
function numbers() {
  const h = S.holes[S.i]; if (!h) return;
  const me = here(), p = me || h.tee, g = h.green;
  const onIt = g && inside(p, g.pts);
  $("yC").textContent = yd(dist(p, h.pin));
  const est = g?.approx ? "≈" : "";
  $("yF").textContent = g ? est + (onIt ? 0 : yd(ringDist(p, g.pts))) : "–";
  $("yB").textContent = g ? est + yd(Math.max(...g.pts.map(q => dist(p, q)))) : "–";
  $("from").textContent = !me && S.me ? "Estás lejos de esta cancha: yardas desde el tee" : me ? (S.acc > 25 ? `Desde tu ubicación · GPS impreciso (±${Math.round(S.acc)} m)` : "Desde tu ubicación") : "Desde el tee (sin GPS todavía)";
  const rows = [...h.bunkers.map(f => ["Búnker", "#ebd48c", f]), ...h.water.map(f => ["Agua", "#5aa6d8", f])]
    .map(([name, col, f]) => [name, col, yd(ringDist(p, f.pts)), yd(Math.max(...f.pts.map(q => dist(p, q))))])
    .filter(r => r[3] > 0).sort((a, b) => a[2] - b[2]);
  $("hz").innerHTML = rows.length ? rows.map(([name, col, a, b]) => `<div><i style="background:${col}"></i>${name} <b>${a}</b> · pasar <b>${b}</b></div>`).join("")
    : `<div>Sin búnkeres ni agua cerca de este hoyo en el mapa</div>`;
}

function render() {
  const h = S.holes[S.i]; if (!h) return;
  $("hole").textContent = "Hoyo " + h.n;
  $("meta").textContent = [h.par ? "Par " + h.par : null, h.yd + " yd"].filter(Boolean).join(" · ");
  $("auto").classList.toggle("on", S.auto); $("auto").setAttribute("aria-pressed", S.auto);
  $("map").setAttribute("aria-label", "Mapa del hoyo " + h.n);
  const want = "?cancha=" + S.course.id + "#hoyo-" + h.n;
  if (location.search + location.hash !== want) history.replaceState(null, "", want);
  drawMap(); numbers();
}

function showMsg(t) { const m = $("msg"); m.textContent = t; m.style.display = t ? "grid" : "none"; }

// ---------- GPS ----------
function nearestHole(p) {
  let best = -1, bd = 150;
  S.holes.forEach((h, i) => { const d = lineDist(p, [...h.line, h.pin]); if (d < bd) { bd = d; best = i; } });
  return best;
}
function startGPS() {
  if (!navigator.geolocation) { gpsState("Sin GPS", "bad"); return; }
  navigator.geolocation.watchPosition(pos => {
    S.ll = [pos.coords.latitude, pos.coords.longitude]; S.me = proj(S.ll[0], S.ll[1]); S.acc = pos.coords.accuracy;
    gpsState(`GPS ±${Math.round(S.acc)} m`, S.acc > 25 ? "bad" : "ok");
    // At the other course: switch to it, unless the course was picked by hand.
    const near = courseNear(S.ll);
    if (near && near !== S.course && !S.picked) { setCourse(near, false); return; }
    if (!S.holes.length) return;
    if (S.auto) { const n = nearestHole(S.me); if (n >= 0 && n !== S.i) { S.i = n; S.tap = null; render(); return; } }
    drawMe(); drawTap(); numbers();
  }, err => {
    gpsState(err.code === 1 ? "Ubicación bloqueada" : "Buscando GPS…", "bad");
    if (err.code === 1) $("from").textContent = "Permite la ubicación: candado junto a la dirección → Permisos → Ubicación";
  }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
}
function gpsState(t, cls) { const g = $("gps"); g.textContent = t; g.className = cls || ""; }

// ---------- course ----------
function setCourse(c, byHand) {
  if (byHand) S.picked = true;
  S.course = c; S.holes = []; S.feats = []; S.i = 0; S.auto = true; S.tap = null; S.view = null;
  try { localStorage.setItem("golfgps-course", c.id); } catch {}
  $("course").value = c.id;
  $("hole").textContent = "Hoyo –"; $("meta").textContent = "Cargando cancha…"; $("map").innerHTML = ""; $("hz").innerHTML = "";
  ["yF", "yC", "yB"].forEach(k => $(k).textContent = "–");
  history.replaceState(null, "", "?cancha=" + c.id);
  load(false);
}
function firstCourse() {
  const q = new URLSearchParams(location.search).get("cancha");
  if (q && courseById(q)) return courseById(q);
  let saved = null; try { saved = localStorage.getItem("golfgps-course"); } catch {}
  return courseById(saved) || COURSES[0];
}
$("course").innerHTML = COURSES.map(c => `<option value="${c.id}">${c.name}</option>`).join("");
$("course").onchange = e => setCourse(courseById(e.target.value), true);

// ---------- controls ----------
function go(d) { if (!S.holes.length) return; S.auto = false; S.tap = null; S.i = (S.i + d + S.holes.length) % S.holes.length; render(); }
function fromHash() {
  const m = location.hash.match(/^#hoyo-(\d+)$/); if (!m) return;
  const i = S.holes.findIndex(h => h.n === +m[1]); if (i >= 0) { S.i = i; S.auto = false; }
}
$("prev").onclick = () => go(-1);
$("next").onclick = () => go(1);
$("auto").onclick = () => { S.auto = !S.auto; if (S.auto && S.me) { const n = nearestHole(S.me); if (n >= 0) S.i = n; } S.tap = null; render(); };
$("reload").onclick = () => load(true);
$("map").addEventListener("click", e => {
  if (!S.view) return;
  const svg = $("map"), pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
  const q = pt.matrixTransform(svg.getScreenCTM().inverse());
  const w = S.view.from([q.x, q.y]);
  S.tap = S.tap && dist(S.tap, w) < S.view.vb[3] * 0.04 ? null : w; drawTap();
});
addEventListener("hashchange", () => { fromHash(); S.tap = null; render(); });
addEventListener("resize", () => { if (S.holes.length) drawMap(); });

let lock = null;
$("wake").onclick = async () => {
  try {
    if (lock) { await lock.release(); lock = null; }
    else { lock = await navigator.wakeLock.request("screen"); lock.addEventListener("release", () => { lock = null; $("wake").classList.remove("on"); }); }
    $("wake").classList.toggle("on", !!lock);
  } catch { $("wake").textContent = "No disponible"; }
};

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
S.course = firstCourse();
$("course").value = S.course.id;
startGPS();
load(false);
}
