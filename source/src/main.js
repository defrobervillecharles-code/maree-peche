import L from 'leaflet';
import SunCalc from 'suncalc';
import { useStation } from '@neaps/tide-predictor';
import STATIONS from './stations.json';

/* ---------- utilitaires ---------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fr = (n, d = 1) => (n == null || !isFinite(n)) ? '–' : n.toFixed(d).replace('.', ',').replace('-', '−');
const pad = n => String(n).padStart(2, '0');
const hm = d => pad(d.getHours()) + ':' + pad(d.getMinutes());
const dstr = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const dayStart = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 0, 0, 0); };
const addMin = (d, m) => new Date(d.getTime() + m * 60000);
const hourKey = d => dstr(d) + 'T' + pad(d.getHours()) + ':00';
const JOURS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const dayLabel = (s, i) => i === 0 ? "Aujourd'hui" : i === 1 ? 'Demain' : (() => { const d = dayStart(s); return JOURS[d.getDay()] + ' ' + d.getDate(); })();
const longDay = s => { const d = dayStart(s); return ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'][d.getDay()] + ' ' + d.getDate() + ' ' + MOIS[d.getMonth()]; };
const km = (a, b, c, d) => { const R = 6371, r = Math.PI / 180, x = (c - a) * r, y = (d - b) * r; const h = Math.sin(x / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(y / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
const cardinal = deg => ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'][Math.round(((deg % 360) + 360) % 360 / 45) % 8];
const store = { get(k, def) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } } };
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2600); }
const arrowSvg = (deg, col = '#0b3a53') => `<svg class="arr" viewBox="-10 -10 20 20" aria-hidden="true" style="transform:rotate(${deg}deg)"><path d="M0 8V-7M-5-2 0-8 5-2" fill="none" stroke="${col}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const wavesSvg = `<svg class="waves" viewBox="0 0 400 26" preserveAspectRatio="none" aria-hidden="true"><path d="M0 14 Q25 4 50 14 T100 14 T150 14 T200 14 T250 14 T300 14 T350 14 T400 14 T450 14 V26 H0Z" fill="#4cb8e6" opacity=".55"/><path d="M0 18 Q25 10 50 18 T100 18 T150 18 T200 18 T250 18 T300 18 T350 18 T400 18 T450 18 V26 H0Z" fill="#ffffff"/></svg>`;

/* ---------- état ---------- */
const DEF = { port: 'Saint Malo', day: dstr(new Date()), min: null, point: null, boat: { draft: 1.0, margin: 0.5, windMax: 15, waveMax: 1.5 }, spots: [], layers: { wind: true, depth: true, marks: true, radar: false }, tab: 'port', seen: false };
const S = Object.assign({}, DEF, store.get('mp-state-v1', {}));
S.boat = Object.assign({}, DEF.boat, S.boat || {});
S.layers = Object.assign({}, DEF.layers, S.layers || {});
const today0 = dstr(new Date());
if (!S.day || S.day < today0) S.day = today0;
if (S.min == null || S.day === today0) { const n = new Date(); S.min = n.getHours() * 60 + Math.floor(n.getMinutes() / 5) * 5; }
const save = () => store.set('mp-state-v1', { port: S.port, day: S.day, min: S.min, point: S.point, boat: S.boat, spots: S.spots, layers: S.layers, tab: S.tab, seen: S.seen });
const days = () => { const out = []; const d = new Date(); for (let i = 0; i < 7; i++) { out.push(dstr(d)); d.setDate(d.getDate() + 1); } return out; };
const curTime = () => addMin(dayStart(S.day), S.min);

/* ---------- marées (calcul local, hors ligne) ---------- */
const ST = STATIONS;
const stByName = n => ST.find(s => s.name === n) || ST.find(s => s.name === 'Saint Malo') || ST[0];
const port = () => stByName(S.port);
const preds = {};
const P = st => preds[st.id] || (preds[st.id] = useStation(st));
const lvl = (st, t) => P(st).getWaterLevelAtTime({ time: t }).level;
const exts = (st, a, b) => P(st).getExtremesPrediction({ start: a, end: b }).extremes;
const tideCache = {};
function tideDay(st, day) {
  const k = st.id + day; if (tideCache[k]) return tideCache[k];
  const a = dayStart(day), b = addMin(a, 1440);
  const tl = P(st).getTimelinePrediction({ start: addMin(a, -30), end: addMin(b, 30) }).timeline.map(p => ({ t: new Date(p.time), h: p.level }));
  const ex = exts(st, addMin(a, -720), addMin(b, 720)).map(e => ({ t: new Date(e.time), h: e.level, high: e.high }));
  return (tideCache[k] = { tl, ex, inDay: ex.filter(e => e.t >= a && e.t < b) });
}
function nearestSt(lat, lon) { let best = null, bd = 1e9; for (const s of ST) { const d = km(lat, lon, s.latitude, s.longitude); if (d < bd) { bd = d; best = s; } } return { st: best, d: bd }; }
function tideStFor(pt) { if (pt) { const n = nearestSt(pt.lat, pt.lon); if (n.d < 25) return n.st; } return port(); }
const brest = () => ST.find(s => s.name === 'Brest');
function coefs(day) {
  const b = brest(); if (!b) return [];
  const a = dayStart(day); const e = exts(b, addMin(a, -720), addMin(a, 2160));
  const out = [];
  for (let i = 1; i < e.length - 1; i++) { if (!e[i].high) continue; const t = new Date(e[i].time); if (t < a || t >= addMin(a, 1440)) continue; const r = (2 * e[i].level - e[i - 1].level - e[i + 1].level) / 2; out.push({ t, c: Math.max(20, Math.min(120, Math.round(r / 2 / 3.05 * 100))) }); }
  return out;
}
const coefMax = day => { const c = coefs(day); return c.length ? Math.max(...c.map(x => x.c)) : null; };
function trend(st, t) { const a = lvl(st, addMin(t, -10)), b = lvl(st, addMin(t, 10)); return (b - a) * 3; } // m/h

/* ---------- profondeur au point (EMODnet, zéro = plus basses mers) ---------- */
async function fetchT(url, ms = 9000) { const c = new AbortController(); const id = setTimeout(() => c.abort(), ms); try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw new Error(r.status); return await r.json(); } finally { clearTimeout(id); } }
async function depthAt(lat, lon) {
  const d = 0.0005;
  try {
    const u = `https://ows.emodnet-bathymetry.eu/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetFeatureInfo&LAYERS=emodnet:mean&QUERY_LAYERS=emodnet:mean&CRS=EPSG:4326&BBOX=${lat - d},${lon - d},${lat + d},${lon + d}&WIDTH=3&HEIGHT=3&I=1&J=1&INFO_FORMAT=application/json&FEATURE_COUNT=1`;
    const j = await fetchT(u);
    const p = j?.features?.[0]?.properties || {};
    const v = Object.values(p).map(Number).find(x => isFinite(x) && Math.abs(x) < 12000);
    if (v != null) return { depth: -v, src: 'EMODnet' };
  } catch (e) { }
  try {
    const j = await fetchT(`https://rest.emodnet-bathymetry.eu/depth_sample?geom=POINT(${lon} ${lat})`);
    const v = Number(j?.avg ?? j?.mean ?? j?.depth);
    if (isFinite(v)) return { depth: Math.abs(v), src: 'EMODnet' };
  } catch (e) { }
  return null;
}

/* ---------- météo (Open-Meteo, sans clé) ---------- */
async function cachedJSON(url, key, maxMin) {
  const c = store.get(key, null);
  if (c && Date.now() - c.at < maxMin * 60000) return c.data;
  try { const data = await fetchT(url, 12000); store.set(key, { at: Date.now(), data }); return data; }
  catch (e) { return c ? c.data : null; }
}
const WX = {};
async function weather(lat, lon, force) {
  const la = lat.toFixed(2), lo = lon.toFixed(2), k = la + ',' + lo;
  if (WX[k] && !force && Date.now() - WX[k].at < 30 * 60000) return WX[k];
  const tz = 'timezone=Europe%2FParis&forecast_days=7';
  const [f, m] = await Promise.all([
    cachedJSON(`https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}&hourly=temperature_2m,precipitation,precipitation_probability,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,pressure_msl,cloud_cover&daily=sunrise,sunset&wind_speed_unit=kn&${tz}`, 'wx-f-' + k, force ? 0 : 30),
    cachedJSON(`https://marine-api.open-meteo.com/v1/marine?latitude=${la}&longitude=${lo}&hourly=wave_height,wave_direction,wave_period,swell_wave_height,sea_surface_temperature&${tz}`, 'wx-m-' + k, force ? 0 : 30)
  ]);
  const H = {};
  if (f?.hourly) f.hourly.time.forEach((t, i) => { H[t] = { temp: f.hourly.temperature_2m[i], pr: f.hourly.precipitation[i], pp: f.hourly.precipitation_probability?.[i], code: f.hourly.weather_code[i], ws: f.hourly.wind_speed_10m[i], wd: f.hourly.wind_direction_10m[i], wg: f.hourly.wind_gusts_10m[i], pres: f.hourly.pressure_msl[i], cc: f.hourly.cloud_cover[i] }; });
  if (m?.hourly) m.hourly.time.forEach((t, i) => { H[t] = Object.assign(H[t] || {}, { wh: m.hourly.wave_height[i], wdir: m.hourly.wave_direction[i], wp: m.hourly.wave_period[i], sh: m.hourly.swell_wave_height[i], sst: m.hourly.sea_surface_temperature[i] }); });
  const at = store.get('wx-f-' + k, null)?.at || Date.now();
  return (WX[k] = { H, at, ok: !!f, okMarine: !!m });
}
const wxIcon = code => code == null ? '' : code >= 95 ? 'Orage' : code >= 80 ? 'Averses' : code >= 61 ? 'Pluie' : code >= 51 ? 'Bruine' : code >= 45 ? 'Brouillard' : code >= 3 ? 'Couvert' : code >= 1 ? 'Éclaircies' : 'Soleil';

/* ---------- solunaire ---------- */
function solunar(day, lat, lon) {
  const a = dayStart(day); const maj = [], min = [];
  let prev = null, prev2 = null;
  for (let m = -20; m <= 1460; m += 10) { const t = addMin(a, m); const alt = SunCalc.getMoonPosition(t, lat, lon).altitude; if (prev2 && prev) { if (prev.alt > prev2.alt && prev.alt > alt) maj.push(prev.t); if (prev.alt < prev2.alt && prev.alt < alt) maj.push(prev.t); } prev2 = prev; prev = { t, alt }; }
  const mt = SunCalc.getMoonTimes(a, lat, lon); if (mt.rise) min.push(mt.rise); if (mt.set) min.push(mt.set);
  const ill = SunCalc.getMoonIllumination(addMin(a, 720));
  const sun = SunCalc.getTimes(addMin(a, 720), lat, lon);
  return { maj: maj.filter(t => t >= a && t < addMin(a, 1440)), min: min.filter(t => t >= a && t < addMin(a, 1440)), phase: ill.phase, frac: ill.fraction, sunrise: sun.sunrise, sunset: sun.sunset };
}
const moonName = p => p < .03 || p > .97 ? 'Nouvelle lune' : p < .22 ? 'Premier croissant' : p < .28 ? 'Premier quartier' : p < .47 ? 'Lune gibbeuse croissante' : p < .53 ? 'Pleine lune' : p < .72 ? 'Lune gibbeuse décroissante' : p < .78 ? 'Dernier quartier' : 'Dernier croissant';

/* ---------- indice de pêche ---------- */
function scoreAt(t, ctx) {
  const { st, w, sol, coef, maxRate } = ctx;
  const parts = [];
  const rate = Math.abs(trend(st, t));
  parts.push([.30, .35 + .65 * Math.min(1, rate / (maxRate || 1))]);
  if (coef != null) parts.push([.10, coef < 45 ? .5 : coef > 100 ? .8 : 1]);
  const x = w?.H?.[hourKey(t)];
  if (x?.ws != null) parts.push([.25, x.ws <= 8 ? 1 : x.ws <= 12 ? .85 : x.ws <= 16 ? .6 : x.ws <= 20 ? .3 : .05]);
  if (x?.wh != null) parts.push([.15, x.wh <= .5 ? 1 : x.wh <= 1 ? .85 : x.wh <= 1.5 ? .6 : x.wh <= 2.5 ? .3 : .05]);
  if (x?.pr != null) parts.push([.10, x.pr < .2 ? 1 : x.pr < 1 ? .8 : x.pr < 3 ? .5 : .2]);
  const near = (arr, m) => arr.some(a => Math.abs(a - t) <= m * 60000);
  parts.push([.10, near(sol.maj, 60) ? 1 : near(sol.min, 30) ? .8 : .4]);
  const wsum = parts.reduce((s, p) => s + p[0], 0);
  let sc = 10 * parts.reduce((s, p) => s + p[0] * p[1], 0) / wsum;
  if (near([sol.sunrise, sol.sunset].filter(Boolean), 45)) sc += .6;
  return Math.max(0, Math.min(10, sc));
}
function dayCtx(day, pt) {
  const st = tideStFor(pt); const lat = pt ? pt.lat : st.latitude, lon = pt ? pt.lon : st.longitude;
  const td = tideDay(st, day); let maxRate = 0; const a = dayStart(day);
  for (let m = 0; m < 1440; m += 30) maxRate = Math.max(maxRate, Math.abs(trend(st, addMin(a, m))));
  return { st, td, lat, lon, sol: solunar(day, lat, lon), coef: coefMax(day), maxRate };
}

/* ---------- navigabilité ---------- */
const need = () => (+S.boat.draft || 0) + (+S.boat.margin || 0);
function windows(st, day, depth) {
  const a = dayStart(day), out = []; let open = null;
  for (let m = 0; m <= 1440; m += 5) { const ok = m < 1440 && depth + lvl(st, addMin(a, m)) >= need(); if (ok && open == null) open = m; if (!ok && open != null) { out.push([open, m - 5]); open = null; } }
  return out;
}
const mm = m => m >= 1435 ? '24:00' : pad(Math.floor(m / 60)) + ':' + pad(m % 60);

/* ---------- navigation ---------- */
const rendered = {};
function go(tab) {
  S.tab = tab; save();
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('on', s.dataset.tab === tab));
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.go === tab));
  if (tab === 'carte') { initMap(); setTimeout(() => { map.invalidateSize(); renderMapAll(); }, 30); }
  else render(tab);
}
function render(tab) { ({ port: renderPort, maree: renderMaree, session: renderSession, carte: renderMapAll })[tab](); }
function refreshAll() { render(S.tab); }
document.querySelectorAll('#nav button').forEach(b => b.addEventListener('click', () => go(b.dataset.go)));

/* ---------- courbe de marée (SVG) ---------- */
function tideSvg(st, day, opts) {
  const { W, H, cursor, depth, light } = opts; const td = tideDay(st, day); const a = dayStart(day);
  const L0 = 4, R0 = 4, T0 = opts.labels ? 22 : 6, B0 = opts.axis ? 18 : 4;
  const hs = td.tl.map(p => p.h); const lo = Math.min(0, ...hs), hi = Math.max(...hs) * 1.05;
  const x = t => L0 + (W - L0 - R0) * (t - a) / 864e5, y = h => T0 + (H - T0 - B0) * (1 - (h - lo) / (hi - lo));
  const pts = td.tl.filter(p => p.t >= addMin(a, -10) && p.t <= addMin(a, 1450));
  const line = pts.map((p, i) => (i ? 'L' : 'M') + x(p.t).toFixed(1) + ',' + y(p.h).toFixed(1)).join('');
  const area = line + `L${x(pts[pts.length - 1].t).toFixed(1)},${H - B0}L${x(pts[0].t).toFixed(1)},${H - B0}Z`;
  let g = '';
  if (opts.night) { const s = opts.night; if (s.sunrise) g += `<rect x="0" y="0" width="${Math.max(0, x(s.sunrise))}" height="${H - B0}" fill="#000" opacity=".18"/>`; if (s.sunset) g += `<rect x="${x(s.sunset)}" y="0" width="${Math.max(0, W - x(s.sunset))}" height="${H - B0}" fill="#000" opacity=".18"/>`; }
  g += `<path d="${area}" fill="#4cb8e6" opacity=".88"/><path d="${line}" fill="none" stroke="#eaf8ff" stroke-width="2.2"/>`;
  g += `<rect x="0" y="${H - B0}" width="${W}" height="3" fill="#d9c28f"/>`;
  if (depth != null) { const th = need() - depth; if (th > lo && th < hi) g += `<line x1="0" x2="${W}" y1="${y(th)}" y2="${y(th)}" stroke="#ff6b4a" stroke-width="1.5" stroke-dasharray="6 4"/>`; }
  if (opts.labels) td.inDay.forEach(e => { const X = Math.min(W - 30, Math.max(30, x(e.t))); g += `<text x="${X}" y="${e.high ? y(e.h) - 6 : y(e.h) + 20}" text-anchor="middle">${e.high ? 'PM' : 'BM'} ${hm(e.t)}</text>`; });
  if (opts.axis) for (let h = 0; h <= 24; h += 6) g += `<text x="${Math.min(W - 12, Math.max(10, x(addMin(a, h * 60))))}" y="${H - 3}" text-anchor="middle">${pad(h % 24)}h</text>`;
  if (cursor) { const ct = curTime(); const ch = lvl(st, ct); g += `<line x1="${x(ct)}" x2="${x(ct)}" y1="0" y2="${H - B0}" stroke="#fff" stroke-width="2"/><circle cx="${x(ct)}" cy="${y(ch)}" r="6" fill="#fff" stroke="#0b3a53" stroke-width="2.5"/>`; }
  return `<svg viewBox="0 0 ${W} ${H}"${opts.stretch ? ' preserveAspectRatio="none"' : ''} role="img" aria-label="Courbe de marée">${g}</svg>`;
}
function bindScrub(svgHost, onChange) {
  const el = svgHost.querySelector('svg'); if (!el) return;
  const set = e => { const r = el.getBoundingClientRect(); const f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); S.min = Math.min(1435, Math.round(f * 1440 / 5) * 5); onChange(); };
  let drag = false;
  el.addEventListener('pointerdown', e => { drag = true; el.setPointerCapture(e.pointerId); set(e); });
  el.addEventListener('pointermove', e => { if (drag) set(e); });
  el.addEventListener('pointerup', () => { drag = false; save(); });
  el.addEventListener('pointercancel', () => { drag = false; });
}
function daysChips(onPick) {
  return `<div class="chips days">${days().map((d, i) => `<button type="button" class="chip${d === S.day ? ' on' : ''}" data-day="${d}">${dayLabel(d, i)}</button>`).join('')}</div>`;
}
function bindDays(host, after) { host.querySelectorAll('[data-day]').forEach(b => b.addEventListener('click', () => { S.day = b.dataset.day; save(); after(); })); }

/* ---------- écran Port ---------- */
let portQuery = '', myPos = null;
function renderPort() {
  const el = $('#scr-port'); const p = port(); const now = new Date();
  const ref = myPos || { lat: p.latitude, lon: p.longitude };
  const q = portQuery.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  let list = ST.map(s => ({ s, d: km(ref.lat, ref.lon, s.latitude, s.longitude) }));
  if (q) list = list.filter(o => o.s.name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(q));
  list.sort((a, b) => a.d - b.d); list = list.slice(0, q ? 30 : 12);
  const nextPM = s => { const e = exts(s, now, addMin(now, 1500)).find(x => x.high); return e ? `PM ${hm(new Date(e.time))} · ${fr(e.level, 2)} m` : ''; };
  const c = coefMax(today0);
  el.innerHTML = `<div class="hero"><h1>Mon port</h1><p class="sub">${esc(p.name)} · ${c ? 'coef. ' + c + ' aujourd’hui' : ''}${c >= 95 ? ' · <span class="badge b-info">Grande marée</span>' : c && c <= 45 ? ' · <span class="badge b-warn">Morte-eau</span>' : ''}</p>${wavesSvg}</div>
  <div class="wrap">
   <div class="row" style="margin-bottom:10px"><input type="search" id="q" placeholder="Rechercher un port" value="${esc(portQuery)}" aria-label="Rechercher un port"><button class="btn ghost small" id="geo" type="button" style="min-height:46px">Autour de moi</button></div>
   <div class="list">${list.map(o => `<button type="button" class="item${o.s.name === p.name ? ' sel' : ''}" data-port="${esc(o.s.name)}"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#0b3a53" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="5" r="2"/><path d="M12 7v14M5 13a7 7 0 0 0 14 0M8 11h8"/></svg><span><span class="t">${esc(o.s.name)}${o.s.disclaimers && o.s.disclaimers !== 'No obvious issues' ? ' <span class="badge b-warn">qualité ?</span>' : ''}</span><span class="s">${nextPM(o.s)}</span></span><span class="r">${o.d < 1 ? '' : Math.round(o.d) + ' km'}</span></button>`).join('') || '<p class="empty">Aucun port trouvé.</p>'}</div>
   <div class="card" style="margin-top:16px"><h2>Mon bateau</h2><p class="lbl" style="margin-bottom:10px">Sert au calcul de l’eau sous la quille et aux alertes.</p>
    <div class="grid2">
     <div class="field"><label for="b-draft">Tirant d’eau (m)</label><input type="number" id="b-draft" step="0.1" min="0" inputmode="decimal" value="${S.boat.draft}"></div>
     <div class="field"><label for="b-margin">Pied de pilote (m)</label><input type="number" id="b-margin" step="0.1" min="0" inputmode="decimal" value="${S.boat.margin}"></div>
     <div class="field"><label for="b-wind">Vent max (nœuds)</label><input type="number" id="b-wind" step="1" min="0" inputmode="numeric" value="${S.boat.windMax}"></div>
     <div class="field"><label for="b-wave">Vagues max (m)</label><input type="number" id="b-wave" step="0.1" min="0" inputmode="decimal" value="${S.boat.waveMax}"></div>
    </div></div>
   <div class="card"><h2>Mes coins de pêche</h2>${S.spots.length ? `<div class="list">${S.spots.map((s, i) => `<div class="row"><button type="button" class="item" data-spot="${i}" style="flex:1"><span><span class="t">${esc(s.name)}</span><span class="s">${s.depth >= 0 ? 'Fond ' + fr(s.depth) + ' m' : 'Découvre de ' + fr(-s.depth) + ' m'} · ${s.lat.toFixed(4)}, ${s.lon.toFixed(4)}</span></span></button><button type="button" class="btn ghost small" data-del="${i}" aria-label="Supprimer ${esc(s.name)}">Suppr.</button></div>`).join('')}</div>` : '<p class="lbl">Touche un point sur la carte, puis « Enregistrer ce coin ».</p>'}</div>
   <details class="card"><summary><b>Sources et précautions</b></summary>
    <p class="note">Marées calculées sur le téléphone à partir des constantes harmoniques TICON-4 (REFMAR / SHOM), base Neaps, licence CC-BY 4.0. Coefficient estimé à partir de Brest.</p>
    <p class="note">Profondeurs : EMODnet Bathymetry, référencées aux plus basses mers astronomiques, maille d’environ 115 m. Corrige avec la sonde de ta carte près des roches.</p>
    <p class="note">Météo et état de la mer : Open-Meteo (usage non commercial). Radar : RainViewer. Fond de carte : © OpenStreetMap, balisage OpenSeaMap.</p>
    <p class="note"><b>Outil d’aide à la préparation. Il ne remplace pas une carte marine officielle, l’annuaire des marées ni le bulletin météo marine.</b></p>
   </details>
  </div>`;
  const qi = $('#q', el); qi.addEventListener('input', () => { portQuery = qi.value; const pos = qi.selectionStart; renderPort(); const n = $('#q'); n.focus(); n.setSelectionRange(pos, pos); });
  $('#geo', el).addEventListener('click', () => { if (!navigator.geolocation) return toast('Localisation indisponible'); toast('Recherche de ta position…'); navigator.geolocation.getCurrentPosition(p2 => { myPos = { lat: p2.coords.latitude, lon: p2.coords.longitude }; portQuery = ''; renderPort(); }, () => toast('Position refusée ou indisponible'), { timeout: 10000 }); });
  el.querySelectorAll('[data-port]').forEach(b => b.addEventListener('click', () => { S.port = b.dataset.port; save(); toast('Port : ' + S.port); renderPort(); if (map) map.setView([port().latitude, port().longitude], 12); }));
  [['b-draft', 'draft'], ['b-margin', 'margin'], ['b-wind', 'windMax'], ['b-wave', 'waveMax']].forEach(([id, k]) => $('#' + id, el).addEventListener('change', e => { const v = parseFloat(String(e.target.value).replace(',', '.')); if (isFinite(v) && v >= 0) { S.boat[k] = v; save(); toast('Enregistré'); } }));
  el.querySelectorAll('[data-spot]').forEach(b => b.addEventListener('click', () => { const s = S.spots[+b.dataset.spot]; S.point = { ...s }; save(); go('carte'); }));
  el.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => { S.spots.splice(+b.dataset.del, 1); save(); renderPort(); toast('Coin supprimé'); }));
}

/* ---------- carte ---------- */
let map, pinM, spotLayer, windLayer, layerObj = {}, radarLayer, windData = null, windKey = '', mapInited = false;
function initMap() {
  if (mapInited) return; mapInited = true;
  const p = port(); const c = S.point ? [S.point.lat, S.point.lon] : [p.latitude, p.longitude];
  map = L.map('map', { zoomControl: false, attributionControl: true }).setView(c, 12);
  map.attributionControl.setPosition('bottomleft').setPrefix(false);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
  layerObj.depth = L.tileLayer.wms('https://ows.emodnet-bathymetry.eu/wms', { layers: 'emodnet:mean_multicolour', format: 'image/png', transparent: true, opacity: .5, attribution: 'EMODnet Bathymetry' });
  layerObj.marks = L.tileLayer('https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png', { maxZoom: 18, attribution: 'OpenSeaMap' });
  windLayer = L.layerGroup(); spotLayer = L.layerGroup().addTo(map);
  layerObj.wind = windLayer;
  Object.keys(layerObj).forEach(k => { if (S.layers[k]) layerObj[k].addTo(map); });
  if (S.layers.radar) addRadar();
  map.on('click', e => selectPoint(e.latlng.lat, e.latlng.lng));
  map.on('moveend', () => { loadWind(); });
  renderChips();
}
function renderChips() {
  const names = [['wind', 'Vent'], ['depth', 'Fonds'], ['marks', 'Balises'], ['radar', 'Radar pluie']];
  const host = $('#layerChips'); host.innerHTML = names.map(([k, n]) => `<button type="button" class="chip${S.layers[k] ? ' on' : ''}" data-ly="${k}" aria-pressed="${!!S.layers[k]}">${n}</button>`).join('');
  host.querySelectorAll('[data-ly]').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.ly; S.layers[k] = !S.layers[k]; save();
    if (k === 'radar') { if (S.layers.radar) addRadar(); else if (radarLayer) map.removeLayer(radarLayer); }
    else if (S.layers[k]) layerObj[k].addTo(map); else map.removeLayer(layerObj[k]);
    if (k === 'wind' && S.layers.wind) loadWind();
    renderChips();
  }));
  const p = port(); $('#mapPort').textContent = p.name + ' · ' + dayLabel(S.day, days().indexOf(S.day));
  $('#mapPort').onclick = () => go('port');
}
async function addRadar() {
  try {
    const j = await fetchT('https://api.rainviewer.com/public/weather-maps.json');
    const fr0 = j?.radar?.past?.[j.radar.past.length - 1]; if (!fr0) throw 0;
    if (radarLayer) map.removeLayer(radarLayer);
    radarLayer = L.tileLayer(j.host + fr0.path + '/256/{z}/{x}/{y}/2/1_1.png', { opacity: .6, maxNativeZoom: 7, maxZoom: 18, attribution: 'Weather data by <a href="https://www.rainviewer.com/">RainViewer</a>' }).addTo(map);
    toast('Radar de ' + hm(new Date(fr0.time * 1000)));
  } catch (e) { toast('Radar indisponible pour le moment'); S.layers.radar = false; save(); renderChips(); }
}
async function loadWind() {
  if (!map || !S.layers.wind) return;
  const z = map.getZoom(); if (z < 6) { windLayer.clearLayers(); return; }
  const sz = map.getSize(); const top = 110, bot = Math.max(top + 100, sz.y - 215);
  const n = 4, m = 4; const pts = [];
  for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) { const ll = map.containerPointToLatLng([sz.x * (j + .5) / n, top + (bot - top) * (i + .5) / m]); pts.push([ll.lat, ll.lng]); }
  const key = pts.map(p => p[0].toFixed(2) + ',' + p[1].toFixed(2)).join(';');
  if (key === windKey && windData) return drawWind();
  windKey = key;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${pts.map(p => p[0].toFixed(3)).join(',')}&longitude=${pts.map(p => p[1].toFixed(3)).join(',')}&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m&wind_speed_unit=kn&timezone=Europe%2FParis&forecast_days=7`;
  try { const j = await fetchT(url, 12000); const arr = Array.isArray(j) ? j : [j]; if (key !== windKey) return; windData = arr.map((r, i) => ({ lat: pts[i][0], lon: pts[i][1], h: r.hourly })); drawWind(); }
  catch (e) { windData = null; }
}
const windCol = k => k < 8 ? '#1f7fb0' : k < 13 ? '#1f8a5b' : k < 18 ? '#d79b00' : k < 24 ? '#e2572f' : '#a3173d';
function drawWind() {
  windLayer.clearLayers(); if (!windData) return; const hk = hourKey(curTime());
  windData.forEach(p => { const i = p.h.time.indexOf(hk); if (i < 0) return; const s = p.h.wind_speed_10m[i], d = p.h.wind_direction_10m[i], gst = p.h.wind_gusts_10m[i]; const sz = 22 + Math.min(18, s);
    const html = `<div class="wa"><svg viewBox="-12 -12 24 24" style="width:${sz}px;height:${sz}px;transform:rotate(${d + 180}deg)"><path d="M0 10V-9M-6-3 0-10 6-3" fill="none" stroke="${windCol(s)}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg><span>${Math.round(s)} nd${gst > s + 5 ? ' · ' + Math.round(gst) : ''}</span></div>`;
    L.marker([p.lat, p.lon], { icon: L.divIcon({ className: 'windico', html, iconSize: [60, 56], iconAnchor: [30, 28] }), interactive: false, keyboard: false }).addTo(windLayer); });
}
function drawPins() {
  spotLayer.clearLayers();
  S.spots.forEach(s => L.marker([s.lat, s.lon], { icon: L.divIcon({ className: '', html: '<div class="spotpin"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), title: s.name }).on('click', () => { S.point = { ...s }; save(); renderPoint(); drawPins(); }).addTo(spotLayer));
  if (S.point) L.marker([S.point.lat, S.point.lon], { icon: L.divIcon({ className: '', html: '<div class="pin"></div>', iconSize: [26, 26], iconAnchor: [13, 13] }), interactive: false }).addTo(spotLayer);
}
async function selectPoint(lat, lon) {
  S.point = { lat, lon, name: '', depth: null, src: '' }; save(); drawPins(); renderPoint(true);
  const r = await depthAt(lat, lon);
  if (!S.point || S.point.lat !== lat) return;
  if (r) { S.point.depth = Math.round(r.depth * 10) / 10; S.point.src = r.src; }
  else { S.point.src = 'none'; }
  save(); renderPoint(); renderSheet();
}
function renderPoint(loading) {
  const el = $('#pointCard'); const pt = S.point;
  if (!pt) { el.hidden = true; return; }
  el.hidden = false; el.style.top = 'calc(104px + env(safe-area-inset-top,0px))';
  const st = tideStFor(pt); const t = curTime(); const h = lvl(st, t);
  let body;
  if (loading) body = `<p class="lbl"><span class="spin"></span> Lecture de la profondeur…</p>`;
  else if (pt.depth == null) body = `<p style="margin:4px 0">Profondeur indisponible ici.</p><p class="lbl">Saisis la sonde lue sur ta carte (<a href="https://data.shom.fr" target="_blank" rel="noopener">data.shom.fr</a>).</p>`;
  else {
    const water = pt.depth + h; const keel = water - (+S.boat.draft || 0); const ok = water >= need();
    body = `<div class="row" style="align-items:baseline;gap:10px"><span class="big" style="font-size:48px">${water <= 0 ? 'À sec' : fr(water) + ' m'}</span><span class="lbl">d’eau à ${hm(t)}</span></div>
    <p style="margin:4px 0 0;font-size:14px">${pt.depth >= 0 ? 'Fond ' + fr(pt.depth) + ' m' : 'Découvre de ' + fr(-pt.depth) + ' m'} + marée ${fr(h, 2)} m <span class="lbl">(${esc(st.name)})</span></p>
    <p style="margin:6px 0 0"><span class="badge ${ok ? 'b-ok' : 'b-ko'}">${ok ? 'Ça passe · ' + fr(keel) + ' m sous la quille' : 'Trop juste pour ' + fr(+S.boat.draft) + ' m de tirant'}</span></p>`;
  }
  el.innerHTML = `<button class="close" type="button" aria-label="Fermer">×</button><p class="lbl">${pt.name ? esc(pt.name) + ' · ' : ''}${pt.lat.toFixed(4)}, ${pt.lon.toFixed(4)}${pt.src === 'EMODnet' ? ' · EMODnet' : pt.src === 'manuel' ? ' · sonde saisie' : ''}</p>${body}
   <div class="acts"><button class="btn small" type="button" id="pSave">${S.spots.some(s => s.lat === pt.lat && s.lon === pt.lon) ? 'Renommer' : 'Enregistrer ce coin'}</button><button class="btn ghost small" type="button" id="pFix">Corriger la sonde</button><button class="btn ghost small" type="button" id="pSes">Session ici</button></div>`;
  $('.close', el).onclick = () => { S.point = null; save(); el.hidden = true; drawPins(); renderSheet(); };
  $('#pFix', el).onclick = () => askSonde();
  $('#pSave', el).onclick = () => askName();
  $('#pSes', el).onclick = () => go('session');
}
function dialog(html, onOk) {
  const d = $('#dlg'); d.innerHTML = `<form method="dialog">${html}<div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn ghost small" value="cancel" type="submit">Annuler</button><button class="btn small" value="ok" type="submit">Valider</button></div></form>`;
  d.onclose = () => { if (d.returnValue === 'ok') onOk(d); }; d.returnValue = ''; d.showModal(); const i = d.querySelector('input'); if (i) i.focus();
}
function askSonde() {
  const pt = S.point; if (!pt) return;
  dialog(`<h2>Sonde de la carte</h2><p class="lbl">Profondeur sous le zéro des cartes, lue sur ta carte marine.</p><div class="field" style="margin-top:10px"><label for="dS">Sonde (m)</label><input id="dS" type="number" step="0.1" min="0" inputmode="decimal" value="${pt.depth != null ? Math.abs(pt.depth) : ''}"></div><label class="row" style="min-height:44px;font-size:15px"><input type="checkbox" id="dU" ${pt.depth != null && pt.depth < 0 ? 'checked' : ''} style="width:22px;height:22px"> Sonde soulignée : le fond découvre</label>`, d => {
    const v = parseFloat(String($('#dS', d).value).replace(',', '.')); if (!isFinite(v)) return;
    pt.depth = $('#dU', d).checked ? -Math.abs(v) : Math.abs(v); pt.src = 'manuel';
    const i = S.spots.findIndex(s => s.lat === pt.lat && s.lon === pt.lon); if (i >= 0) S.spots[i].depth = pt.depth;
    save(); renderPoint(); renderSheet(); toast('Sonde mise à jour');
  });
}
function askName() {
  const pt = S.point; if (!pt) return;
  if (pt.depth == null) { toast('Indique d’abord la sonde'); return askSonde(); }
  dialog(`<h2>Nom du coin</h2><div class="field"><label for="dN">Nom</label><input id="dN" type="text" maxlength="40" value="${esc(pt.name || '')}" placeholder="Ex. la roche aux bars"></div>`, d => {
    const n = $('#dN', d).value.trim() || 'Coin sans nom'; pt.name = n;
    const i = S.spots.findIndex(s => s.lat === pt.lat && s.lon === pt.lon); const rec = { name: n, lat: pt.lat, lon: pt.lon, depth: pt.depth, src: pt.src };
    if (i >= 0) S.spots[i] = rec; else S.spots.push(rec);
    save(); drawPins(); renderPoint(); toast('Coin « ' + n + ' » enregistré');
  });
}
function timebar(host, st, opts = {}) {
  const t = curTime(); const h = lvl(st, t); const tr = trend(st, t);
  const near = tideDay(st, S.day).ex.find(e => e.t > t);
  host.innerHTML = `<div class="timebar"><div class="top"><span class="clock">${hm(t)}</span><span class="state">${tr > .05 ? 'Montante' : tr < -.05 ? 'Descendante' : 'Étale'} · ${fr(h, 2)} m${near ? '<br>' + (near.high ? 'PM ' : 'BM ') + hm(near.t) : ''}</span></div>
   <div class="fig">${tideSvg(st, S.day, { W: 360, H: 70, stretch: true, cursor: true, depth: opts.depth, night: solunar(S.day, st.latitude, st.longitude) })}</div><div class="legend"><span>00h</span><span>06h</span><span>12h</span><span>18h</span><span>24h</span></div>${daysChips()}</div>`;
  bindScrub($('.fig', host), () => { opts.onTime(); });
  bindDays(host, () => { opts.onDay(); });
}
function renderSheet() {
  const host = $('#mapSheet'); const st = tideStFor(S.point);
  host.innerHTML = '<div class="grab"></div><div id="tb"></div>';
  timebar($('#tb', host), st, { depth: S.point?.depth, onTime: () => { renderSheetLight(); }, onDay: () => { renderChips(); renderSheet(); renderPoint(); drawWind(); } });
}
let rafT = 0;
function renderSheetLight() { cancelAnimationFrame(rafT); rafT = requestAnimationFrame(() => { renderSheet(); renderPoint(); drawWind(); }); }
function renderMapAll() { if (!map) return; renderChips(); drawPins(); renderPoint(); renderSheet(); loadWind(); }

/* ---------- écran Marée ---------- */
function renderMaree() {
  const el = $('#scr-maree'); const st = tideStFor(S.point); const t = curTime(); const td = tideDay(st, S.day);
  const h = lvl(st, t), tr = trend(st, t); const cs = coefs(S.day); const sol = solunar(S.day, st.latitude, st.longitude);
  const dep = S.point?.depth; const win = dep != null ? windows(st, S.day, dep) : null;
  el.innerHTML = `<div class="hero"><p class="sub">${esc(st.name)} · ${longDay(S.day)}${cs.length ? ' · coef. ' + cs.map(c => c.c).join(' / ') : ''}</p><h1>Cycle de marée</h1>
   <div class="row" style="align-items:baseline;margin-top:8px;flex-wrap:wrap;column-gap:12px;row-gap:0"><span class="big">${fr(h, 2)} m</span><span style="color:#cfe6ef">à ${hm(t)}, ${tr > .05 ? 'en hausse' : tr < -.05 ? 'en baisse' : 'étale'} (${fr(Math.abs(tr), 1)} m/h)</span></div>
   <div class="fig tidefig" id="bigCurve" style="margin-top:10px">${tideSvg(st, S.day, { W: Math.max(300, Math.round((el.clientWidth || 380) - 36)), H: 220, cursor: true, labels: true, axis: true, depth: dep, night: sol })}</div>
   <div style="padding:8px 0 14px">${daysChips()}</div></div>
   <div class="wrap">
    <div class="ext">${td.inDay.map(e => `<div><span class="lbl">${e.high ? 'Pleine mer' : 'Basse mer'}</span><b>${hm(e.t)} · ${fr(e.h, 2)} m</b></div>`).join('')}</div>
    ${win ? `<div class="card" style="margin-top:12px;background:#e3f3fb"><p class="lbl">Créneaux à ${esc(S.point.name || 'ton point')} · ${S.point.depth >= 0 ? 'fond ' + fr(S.point.depth) + ' m' : 'découvre de ' + fr(-S.point.depth) + ' m'} · besoin ${fr(need())} m</p><p class="num" style="font-size:24px;font-weight:700;margin:4px 0 0">${win.length ? win.map(w => mm(w[0]) + ' – ' + mm(w[1])).join(' · ') : 'Aucun créneau ce jour-là'}</p></div>` : `<p class="note">Choisis un point sur la carte pour voir les créneaux où tu passes.</p>`}
    <div class="card"><h2>Soleil et lune</h2><p style="margin:0">Lever ${sol.sunrise ? hm(sol.sunrise) : '–'} · coucher ${sol.sunset ? hm(sol.sunset) : '–'}</p><p style="margin:4px 0 0">${moonName(sol.phase)} (${Math.round(sol.frac * 100)} %)</p><p class="lbl" style="margin-top:4px">Périodes majeures : ${sol.maj.map(hm).join(', ') || '–'} · mineures : ${sol.min.map(hm).join(', ') || '–'}</p></div>
    <p class="note">Hauteurs au-dessus du zéro des cartes. Prévision astronomique : le vent et la pression peuvent la décaler de plusieurs dizaines de centimètres.</p>
   </div>`;
  bindScrub($('#bigCurve', el), () => { cancelAnimationFrame(rafT); rafT = requestAnimationFrame(renderMaree); });
  bindDays(el, renderMaree);
}

/* ---------- écran Session ---------- */
let sesBusy = false;
async function renderSession(force) {
  const el = $('#scr-session'); const pt = S.point; const ctx = dayCtx(S.day, pt);
  const where = pt ? (pt.name || 'Point choisi') : ctx.st.name;
  const draw = w => {
    ctx.w = w; const a = dayStart(S.day); const rows = [];
    for (let hh = 0; hh < 24; hh++) { const t = addMin(a, hh * 60); const x = w?.H?.[hourKey(t)] || {}; rows.push({ hh, t, h: lvl(ctx.st, t), tr: trend(ctx.st, t), x, sc: scoreAt(addMin(t, 30), ctx) }); }
    const day = rows.filter(r => r.hh >= 5 && r.hh <= 21);
    let best = null; for (let i = 0; i < day.length - 2; i++) { const s = (day[i].sc + day[i + 1].sc + day[i + 2].sc) / 3; if (!best || s > best.s) best = { s, i }; }
    const bs = best ? day[best.i] : null; const note = best ? Math.round(best.s) : 0;
    const alerts = [];
    const windy = rows.filter(r => r.x.ws != null && (r.x.ws > S.boat.windMax || r.x.wg > S.boat.windMax + 10) && r.hh >= 5 && r.hh <= 21);
    if (windy.length) alerts.push(`Vent au-dessus de ton seuil (${S.boat.windMax} nd) de ${hm(windy[0].t)} à ${pad(windy[windy.length - 1].hh + 1)}:00.`);
    const wavy = rows.filter(r => r.x.wh != null && r.x.wh > S.boat.waveMax && r.hh >= 5 && r.hh <= 21);
    if (wavy.length) alerts.push(`Mer formée (vagues > ${fr(S.boat.waveMax)} m) de ${hm(wavy[0].t)} à ${pad(wavy[wavy.length - 1].hh + 1)}:00.`);
    if (pt?.depth != null) { const win = windows(ctx.st, S.day, pt.depth); if (!win.length) alerts.push('Pas assez d’eau à ton point ce jour-là.'); }
    const fill = Math.max(.08, note / 10);
    const nowH = S.day === dstr(new Date()) ? new Date().getHours() : -1;
    const bestHs = best ? [day[best.i].hh, day[best.i].hh + 1, day[best.i].hh + 2] : [];
    const verdict = note >= 8 ? 'Excellente session en vue' : note >= 6 ? 'Bonne session possible' : note >= 4 ? 'Session moyenne' : 'Mieux vaut rester au port';
    el.innerHTML = `<div class="hero"><p class="sub">${esc(where)} · ${longDay(S.day)}${ctx.coef ? ' · coef. ' + ctx.coef : ''}</p><h1>Préparer ma session</h1>
     <div class="score" style="margin-top:10px">
      <svg class="fish" viewBox="0 0 110 70" aria-hidden="true"><defs><clipPath id="fc"><path d="M8 35 C25 8 70 6 88 35 C70 64 25 62 8 35Z M88 35 L106 18 L102 35 L106 52Z"/></clipPath></defs><path d="M8 35 C25 8 70 6 88 35 C70 64 25 62 8 35Z M88 35 L106 18 L102 35 L106 52Z" fill="#123f58" stroke="#4cb8e6" stroke-width="2"/><rect clip-path="url(#fc)" x="0" y="0" width="${8 + 98 * fill}" height="70" fill="#4cb8e6"><animate attributeName="width" from="0" to="${8 + 98 * fill}" dur=".8s" fill="freeze"/></rect><circle cx="26" cy="31" r="4" fill="#fff"/><circle cx="25" cy="31" r="2" fill="#082b3e"/></svg>
      <div><span class="big">${note}<span style="font-size:28px">/10</span></span><p style="margin:4px 0 0;font-weight:600">${verdict}</p>${bs ? `<p style="margin:2px 0 0;color:#cfe6ef">Meilleur créneau ${pad(bs.hh)}:00 – ${pad(bs.hh + 3)}:00</p>` : ''}</div></div>
     <div style="padding:12px 0 14px">${daysChips()}</div></div>
     <div class="wrap">
      ${alerts.map(a => `<div class="alert">${esc(a)}</div>`).join('') || (w?.ok ? '<div class="alert ok">Aucune alerte vent ou mer sur la journée.</div>' : '')}
      ${!w?.ok ? `<div class="alert">Météo indisponible pour l’instant. L’indice ne tient compte que de la marée et de la lune.</div>` : ''}
      <div class="card" style="padding:8px 6px;overflow-x:auto"><table class="hours"><thead><tr><th>Heure</th><th>Marée</th><th>Vent</th><th>Vagues</th><th>Pluie</th><th>Indice</th></tr></thead><tbody>
      ${day.map(r => { const c = r.sc >= 7 ? '#1f8fc4' : r.sc >= 4.5 ? '#9cc9dd' : '#ff6b4a'; const x = r.x;
        return `<tr class="${bestHs.includes(r.hh) ? 'best' : ''}${r.hh === nowH ? ' now' : ''}" data-h="${r.hh}"><td class="h">${pad(r.hh)}h</td><td>${r.tr > .05 ? '↗' : r.tr < -.05 ? '↘' : '→'} ${fr(r.h, 1)}</td><td>${x.ws != null ? arrowSvg(x.wd + 180, windCol(x.ws)) + ' ' + cardinal(x.wd) + ' ' + Math.round(x.ws) + (x.wg > x.ws + 5 ? '<span class="lbl"> /' + Math.round(x.wg) + '</span>' : '') : '–'}</td><td>${x.wh != null ? fr(x.wh) + ' m' : '–'}</td><td>${x.pr != null ? (x.pr >= .2 ? fr(x.pr) + ' mm' : 'sec') : '–'}</td><td><span class="bar"><i style="width:${Math.round(r.sc * 10)}%;background:${c}"></i></span></td></tr>`; }).join('')}
      </tbody></table></div>
      <div class="card"><h2>Conditions</h2><p style="margin:0">${(() => { const x = rows[bs ? bs.hh + 1 : 12].x; return x.temp != null ? `Air ${Math.round(x.temp)} °C${x.sst != null ? ' · eau ' + fr(x.sst) + ' °C' : ''}${x.pres != null ? ' · ' + Math.round(x.pres) + ' hPa' : ''}${x.wp != null ? ' · période ' + Math.round(x.wp) + ' s' : ''}` : 'Données météo en attente.'; })()}</p>
       <p class="lbl" style="margin-top:6px">Lune : ${moonName(ctx.sol.phase)}. Périodes majeures ${ctx.sol.maj.map(hm).join(', ') || '–'}, mineures ${ctx.sol.min.map(hm).join(', ') || '–'}.</p></div>
      <div class="row" style="justify-content:space-between"><p class="note" style="margin:0">${w?.at ? 'Météo mise à jour à ' + hm(new Date(w.at)) : ''}</p><button class="btn ghost small" id="refresh" type="button">Actualiser</button></div>
      <p class="note">L’indice combine le courant de marée, le coefficient, le vent, la houle, la pluie, la lune et l’aube ou le crépuscule. C’est une aide, pas une garantie de prise.</p>
     </div>`;
    bindDays(el, () => renderSession());
    el.querySelectorAll('tr[data-h]').forEach(tr => tr.addEventListener('click', () => { S.min = +tr.dataset.h * 60; save(); toast('Heure réglée sur ' + pad(S.min / 60) + ':00'); }));
    $('#refresh', el).onclick = () => renderSession(true);
  };
  const wk = ctx.lat.toFixed(2) + ',' + ctx.lon.toFixed(2);
  draw(WX[wk] || null);
  if (sesBusy || (WX[wk] && !force && Date.now() - WX[wk].at < 30 * 60000)) return; sesBusy = true;
  try { const w = await weather(ctx.lat, ctx.lon, force); if (S.tab === 'session') draw(w); if (force) toast('Météo actualisée'); }
  finally { sesBusy = false; }
}

/* ---------- démarrage ---------- */
if (!S.point) { /* rien */ }
go(S.tab || 'port');
if (!S.seen) { S.seen = true; save(); setTimeout(() => toast('Bienvenue ! Choisis ton port, puis touche la carte.'), 600); }
setInterval(() => { if (S.day === dstr(new Date()) && document.visibilityState === 'visible' && S.tab !== 'carte') { /* garde l’heure choisie */ } }, 60000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { const t = dstr(new Date()); if (S.day < t) { S.day = t; save(); refreshAll(); } } });

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').then(reg => {
      reg.update();
      reg.addEventListener('updatefound', () => { const nw = reg.installing; nw && nw.addEventListener('statechange', () => { if (nw.state === 'installed' && navigator.serviceWorker.controller) toast('Nouvelle version prête : relance l’appli'); }); });
    }).catch(() => { });
  });
}
