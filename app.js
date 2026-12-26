/* beklenmeyen hata olursa sessiz kalma: ekranın üstünde göster */
addEventListener("error", e => { const b = document.getElementById("err"); if (b && b.hidden) { b.textContent = "Bir hata oluştu: " + (e.message || "bilinmiyor") + ". Sayfayı yenile; sürerse bu yazıyı bize ilet."; b.hidden = false; } });
addEventListener("unhandledrejection", e => { const b = document.getElementById("err"); if (b && b.hidden) { b.textContent = "Bir hata oluştu: " + ((e.reason && e.reason.message) || "bilinmiyor"); b.hidden = false; } });
"use strict";
const $ = id => document.getElementById(id);
const CFG = window.CONFIG || {};
const ONLINE = !!(CFG.SUPABASE_URL && CFG.SUPABASE_KEY);
const PREVIEW = !!window.claude;               // Claude önizlemesinde dosya indirme çalışmaz
const TIMES = ["14.00", "17.00", "19.00", "20.30"];

const cost = p => p[5];
const isCafe = p => /kahve|Kahve|çay$|Çay|çayı|Tatlı|tatlı|çikolata|Çikolata|Salep|Waffle|Pastane|Dondurma|Muhallebi|Boza|Sübye|Lokma|Yoğurt/.test(p[1]);
const THEMES = { "Hepsi": p => p[7] !== 2, "İlk buluşma": p => p[7] > 0 };

const FOOD_THEMES = { "Hepsi": () => true, "Hızlı": f => f[4].includes("hizli"), "Hafif": f => f[4].includes("hafif") };
let mode = "plan", date = false, groupSize = 2;
let n = 2, city = "İstanbul", side = "", budget = 3, theme = "Hepsi", own = [], mid = false, starts = [], askTime = false, cold = false;
let game = null;   // {city, cards, times, n, room, token}
let mySuper = null;
let player, i, busy, likes, myVeto, vetoLeft, ballots, result, winnerCard, poll, angle = 0;

const show = id => { document.querySelectorAll("section").forEach(s => s.hidden = s.id !== id); $("err").hidden = true; scrollTo(0, 0); };
const fail = msg => { $("err").textContent = msg; $("err").hidden = false; scrollTo(0, 0); };
const shuffle = a => a.map(x => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const cleanNick = v => v.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 20);
const myNick = id => { const v = cleanNick($(id).value); if (v) store.set("nick", v); return v; };
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
function copy(text, button) {
  const ok = () => button.textContent = "Kopyalandı", no = () => button.textContent = "Kopyalanamadı, linki elle seç";
  const old = () => {   // eski tarayıcılar ve uygulama içi tarayıcılar için yedek yöntem
    const t = document.createElement("textarea"); t.value = text; t.style.cssText = "position:fixed;opacity:0"; document.body.append(t); t.select(); t.setSelectionRange(0, text.length);
    let done = false; try { done = document.execCommand("copy"); } catch {} t.remove(); done ? ok() : no();
  };
  navigator.clipboard ? navigator.clipboard.writeText(text).then(ok, old) : old();
}

/* ---------- Supabase (yalnızca RPC) ---------- */
const ERRORS = { oda_yok: "Bu oda bulunamadı.", oda_kapali: "Oylama kapanmış.", oda_dolu: "Oda dolu.", oy_yok: "Henüz kimse oy vermedi.", oy_kullanilmis: "Oyun zaten alındı." };
let previewCall = null;   // Claude önizlemesinde ortak veritabanı
async function rpc(fn, args) {
  if (previewCall) {
    try { return await previewCall(fn, args); }
    catch (e) { throw { code: e.code, message: ERRORS[e.code] || "Oda işlemi yapılamadı. Tekrar dene." }; }
  }
  const headers = { "Content-Type": "application/json", apikey: CFG.SUPABASE_KEY };
  if (CFG.SUPABASE_KEY.startsWith("eyJ")) headers.Authorization = "Bearer " + CFG.SUPABASE_KEY;
  let res;
  try { res = await fetch(`${CFG.SUPABASE_URL.replace(/\/$/, "")}/rest/v1/rpc/${fn}`, { method: "POST", headers, body: JSON.stringify(args) }); }
  catch { throw { code: "ag", message: "Bağlantı kurulamadı. İnterneti kontrol edip tekrar dene." }; }
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch {}
  if (!res.ok) { const code = data && data.message; throw { code, message: ERRORS[code] || "Bir şeyler ters gitti. Tekrar dene." }; }
  return data;
}

/* ---------- Ana ekran ---------- */
function chips(id, items, current, pick) {
  $(id).replaceChildren(...items.map(([v, label]) => {
    const b = el("button", "pick", label); b.type = "button"; b.setAttribute("aria-pressed", v === current);
    b.onclick = () => { [...$(id).children].forEach(c => c.setAttribute("aria-pressed", c === b)); pick(v); };
    return b;
  }));
}
const pool = () => mode === "food" ? FOODS.filter(f => f[3] <= budget && FOOD_THEMES[theme](f)) : PLANS[city].filter(p => (city !== "İstanbul" || !side || p[4] === side) && cost(p) <= budget && THEMES[theme](p));
const km = ([a, b], [c, d]) => Math.hypot((a - c) * 111, (b - d) * 111 * Math.cos(a * Math.PI / 180));
/* ---------- Akıllı seçim: hava, saat ve senin zevkin; sunucu ya da yapay zekâ servisi yok, cihazda öğrenir ---------- */
const TASTE = () => store.get("taste") || {};
const hour = () => +new Date().toLocaleString("en-GB", { timeZone: "Europe/Istanbul", hour: "numeric", hour12: false }) % 24;
const catOf = p => iconKey({ name: p[1], place: p[2], k: "plan" });
const likeRate = cat => { const t = TASTE()[cat] || [0, 0], seen = t[0] + t[1]; return seen >= 3 ? (t[0] - t[1] * .7) / (seen + 2) : 0; };
function weightOf(p) {   // 1 = nötr; büyükse destede çıkma şansı artar
  const cat = catOf(p), out = p[6] === 1, h = hour();
  let w = 1 + likeRate(cat) * 1.5;
  if (cold) w *= out ? .25 : 1.3; else w *= out ? 1.2 : 1;
  if (h >= 19) w *= out ? .5 : /stage|game|food|coffee/.test(cat) ? 1.3 : 1;
  else if (h < 11 && cat === "coffee") w *= 1.4;
  if (p[8]) w *= .35;   // genel semt molaları, özel yerlerin önüne geçmesin
  return Math.max(.1, w);
}
const smart = (arr, plan) => arr.map(x => [Math.random() ** (1 / weightOf(plan(x))), x]).sort((a, b) => b[0] - a[0]).map(x => x[1]);   // ağırlıklı rastgele sıra
function learn(cards, likes) {
  const t = TASTE();
  cards.forEach((c, k) => { if (c.k === "food" || c.place === "Sizin öneriniz") return; const cat = iconKey(c); (t[cat] = t[cat] || [0, 0])[likes.includes(k) ? 0 : 1]++; });
  store.set("taste", t); store.set("taste-n", (store.get("taste-n") || 0) + 1);
}
const CATS = { coffee: "kahve ve tatlı molalarını", food: "yemek planlarını", museum: "müze ve sergileri", history: "tarihi yerleri", nature: "doğa planlarını", sea: "deniz kenarı planlarını", game: "oyun ve eğlenceyi", stage: "sinema ve sahneyi", walk: "yürüyüşleri" };
function brain() {
  const box = $("brain"), t = TASTE(), n = store.get("taste-n") || 0;
  if (mode === "food") { box.textContent = ""; return; }
  const parts = [];
  if (wx) parts.push(wx.rain >= 50 ? "Yağmur bekleniyor, kapalı alanları öne aldım." : cold ? "Hava serin, kapalı alanlar daha çok çıkacak." : "Hava uygun, açık hava planlarına şans verdim.");
  const ranked = Object.keys(t).filter(c => CATS[c]).map(c => [c, likeRate(c)]).sort((a, b) => b[1] - a[1]);
  if (ranked.length && ranked[0][1] > .25) parts.push(`${CATS[ranked[0][0]][0].toLocaleUpperCase("tr") + CATS[ranked[0][0]].slice(1)} sık beğendiğini fark ettim, daha çok koydum.`);
  const last = ranked[ranked.length - 1];
  if (last && last[1] < -.15 && last !== ranked[0]) parts.push(`${CATS[last[0]][0].toLocaleUpperCase("tr") + CATS[last[0]].slice(1)} genelde geçtiğin için azalttım.`);
  box.textContent = "🧠 " + parts.join(" ");
  $("resetTaste").disabled = !n;
}
function why(c) {   // kazanan plan için kısa yorum
  if (!wx || c.o === undefined || c.k === "food") return "";
  if (c.o && wx.rain >= 50) return " Yağmur ihtimali var, şemsiyeni unutma.";
  if (c.o && cold) return " Hava serin, kalın giyin.";
  if (!c.o && wx.rain >= 50) return " Yağmurlu havaya da uygun.";
  return c.o ? " Hava açık hava için uygun." : "";
}
function pickCards() {
  const slots = 10 - own.length;   // senin eklediklerin her zaman destede; kalan yerler rastgele dolar
  if (mode === "food") {
    const foods = shuffle(pool()).slice(0, slots).map(f => ({ k: "food", e: f[0], name: f[1], place: "", note: f[2], c: f[3], far: null }));
    return shuffle([...foods, ...own.map(v => ({ k: "food", e: "⭐", name: v, place: "Sizin öneriniz", note: "", far: null }))]);
  }
  let list = smart(pool(), p => p);   // havuzdan her turda rastgele 10 tane; hava, saat ve zevke göre ağırlıklı
  if (mid) {   // orta nokta: en dengeli 20 yer arasından rastgele 10
    list = smart(list.map(p => [p, Math.max(...starts.slice(0, n).map(s => km(XY[city][s], XY[city][p[2]])))]).sort((a, b) => a[1] - b[1]).slice(0, 20), x => x[0]);
  } else list = list.map(p => [p, null]);
  // Her destede 2 keyif molası (kahve/tatlı); kalanlar aktivite ve gezi. Tatlı-kahve ikiden fazla çıkmasın.
  const special = date ? list.filter(x => x[0][7] === 2).slice(0, Math.min(4, slots)) : [];
  const cafes = list.filter(x => isCafe(x[0]) && !special.includes(x)).slice(0, Math.min(2, slots - special.length));
  const others = list.filter(x => !special.includes(x) && !cafes.includes(x));
  const room = slots - special.length - cafes.length;
  const main = others.filter(x => !isCafe(x[0])), extra = others.filter(x => isCafe(x[0]));
  list = shuffle([...special, ...cafes, ...main.slice(0, room), ...(main.length < room ? extra.slice(0, room - main.length) : [])]);
  const cards = list.map(([p, far]) => ({ k: date ? "date" : "plan", e: p[0], name: p[1], place: p[2], note: p[3], o: p[6], c: p[5], far: far === null ? null : Math.max(1, Math.round(far)) }));
  return shuffle([...cards, ...own.map(v => ({ k: date ? "date" : "plan", e: "⭐", name: v, place: "Sizin öneriniz", note: "", far: null }))]);
}
function info() {
  brain();
  const size = pool().length, total = Math.min(size, 10 - own.length) + own.length;
  const word = mode === "food" ? "yemek" : "plan";
  $("deckInfo").textContent = total < 2 ? `Bu ayarlarla 2'den az ${word} var. Temayı ya da bütçeyi genişlet.` : "";   // yalnızca sorun varsa göster
  $("start").disabled = $("createRoom").disabled = total < 2;
  $("surprise").disabled = total < 1;
}
function drawStarts() {
  $("starts").hidden = !mid;
  const names = Object.keys(XY[city]).slice(0, city === "İstanbul" ? 17 : 9);
  starts = Array.from({ length: n }, (_, k) => names.includes(starts[k]) ? starts[k] : names[0]);
  $("starts").replaceChildren(...starts.map((v, k) => {
    const label = el("label", "", `${k + 1}. kişi`), s = el("select"); s.id = "start" + k;
    s.append(...names.map(x => new Option(x, x, false, x === v))); s.onchange = () => starts[k] = s.value; label.append(s); return label;
  }));
}
function drawOwn() {
  $("ownList").replaceChildren(...own.map((name, k) => {
    const b = el("button", "", name + " ✕"); b.type = "button"; b.setAttribute("aria-label", name + " seçeneğini sil");
    b.onclick = () => { own.splice(k, 1); drawOwn(); }; return b;
  }));
  info();
}

/* ---------- Konsept ---------- */
function romance(on) {   // İlk buluşma görünümü
  date = on;
  document.body.classList.toggle("date", on);
  if (mode === "plan") $("tagline").textContent = on ? "İlk buluşmada ne yapsak?" : "Bugün ne yapsak?";
}
function drawCounts() {
  chips("counts", [2, 3, 4, 5].map(k => [k, String(k)]), n, k => { n = k; drawStarts(); });
  $("peopleField").hidden = date;   // ilk buluşma her zaman 2 kişi
}
function pickTheme(t) {
  theme = t;
  const on = t === "İlk buluşma";
  if (on && !date) { groupSize = n; n = 2; }
  if (!on && date) n = groupSize;
  romance(on); drawCounts(); drawStarts(); info(); drawModes();
}
function look(m) {   // renkler, başlıklar ve düğme yazıları
  mode = m; romance(false);
  const food = m === "food";
  document.body.dataset.mode = m;
  document.title = $("appName").textContent = CFG.APP_NAME || "Bana Fark Eder";
  $("tagline").textContent = food ? "Bugün ne yesek?" : "Bugün ne yapsak?";
  $("yesBtn").textContent = food ? "♥ Yerim" : "♥ Varım";
  $("noBtn").textContent = food ? "✕ İstemem" : "✕ Pas";
  document.querySelector("#pass p").textContent = `Sağa kaydır: ${food ? "yerim" : "varım"}. Sola kaydır: ${food ? "istemem" : "pas"}. Seçimlerin diğerlerine gösterilmez.`;
}
const KINDS = [["plan", "🎡", "Ne yapsak", "gün planı"], ["food", "🍽️", "Ne yesek", "yemek seç"]];
const FAN = { plan: ["☕", "🎡", "🎬"], food: ["🍜", "🍕", "🧆"], date: ["🌅", "💘", "🍷"] };
const kind = () => mode === "food" ? "food" : date ? "date" : "plan";
function drawModes() {   // üç büyük seçenek; hangisi seçiliyse yelpaze de ona göre değişir
  if (!$("modes").children.length) $("modes").replaceChildren(...KINDS.map(([id, e, t, s]) => {
    const b = el("button", "tile"); b.type = "button"; b.dataset.kind = id; b.append(el("span", "ic", e), el("b", "", t), el("small", "", s));
    b.onclick = () => { if (id !== mode) setMode(id); };
    return b;
  }));
  const k = kind();
  [...$("modes").children].forEach(b => b.setAttribute("aria-pressed", b.dataset.kind === mode));
  $("dateToggle").hidden = mode === "food"; $("dateToggle").setAttribute("aria-pressed", date);
  $("fan").replaceChildren(...FAN[k].map(e => el("i", "", e)));
  $("fan").dataset.kind = k;
}
const FANPOOL = { plan: ["☕", "🎡", "🎬", "🎳", "🌉", "🍰", "🎨", "🚶", "🎯", "🧗", "🛶", "🏛️"], food: ["🍜", "🍕", "🧆", "🍣", "🥙", "🍔", "🥘", "🍛", "🥗", "🌮"], date: ["🌅", "💘", "🍷", "🌹", "🕯️", "🎻", "🍰", "✨"] };
const FANREST = [[-56, 0, -13], [0, -10, 0], [56, 0, 13]];
let fanBusy = false;
function scatterFan() {   // kartlara tıklayınca dağılır, yeni emojilerle toplanır
  const box = $("fan"), cards = [...box.children];
  if (fanBusy || !cards.length) return;
  fanBusy = true;
  const pool = shuffle(FANPOOL[box.dataset.kind] || FANPOOL.plan).slice(0, 3);
  const rest = i => `translateX(${FANREST[i][0]}px) translateY(${FANREST[i][1]}px) rotate(${FANREST[i][2]}deg)`;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    cards.forEach((c, i) => { c.textContent = pool[i]; c.animate([{ opacity: 0 }, { opacity: 1 }], 250); });
    setTimeout(() => { fanBusy = false; }, 260); return;
  }
  const dir = [[-150, -70, -38], [0, -110, 14], [150, -70, 38]];
  let done = 0;
  cards.forEach((c, i) => {
    const [dx, dy, dr] = dir[i], j = () => (Math.random() - .5) * 40;
    const out = `translateX(${dx + j()}px) translateY(${dy + j()}px) rotate(${dr * 2.4 + j()}deg) scale(1.12)`;
    const a = c.animate([{ transform: rest(i) }, { transform: out, offset: .38, easing: "ease-in-out" }, { transform: out, offset: .5 }, { transform: rest(i) }],
      { duration: 1100, delay: i * 60, easing: "cubic-bezier(.2,.9,.3,1.15)" });
    setTimeout(() => { c.textContent = pool[i]; }, 560 + i * 60);
    a.onfinish = () => { if (++done === cards.length) fanBusy = false; };
  });
}
$("fan").onclick = scatterFan;
$("fan").onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); scatterFan(); } };
function setMode(m) {   // ana ekrandaki anahtar
  if (date) n = groupSize;
  look(m); theme = "Hepsi"; own = []; budget = 3; drawCounts(); drawStarts();
  const food = m === "food";
  $("themeBox").hidden = !food;
  if (food) chips("themes", Object.keys(FOOD_THEMES).map(t => [t, t]), theme, pickTheme);
  chips("budgets", (food ? [[1, "₺"], [2, "₺₺"], [3, "₺₺₺"]] : [[0, "Ücretsiz"], [1, "₺"], [2, "₺₺"], [3, "₺₺₺"]]), budget, b => { budget = b; info(); });   // seçilen ve altındakiler gelir
  $("own").placeholder = food ? "Örn. annemin köftesi" : "Örn. bizim kafe";
  $("sideBox").hidden = food || city !== "İstanbul";
  $("cityField").hidden = food;   // yemekte şehir şimdilik yok
  $("weather").hidden = food; $("midBox").hidden = food;
  $("starts").hidden = food || !mid;
  drawOwn(); drawModes();
}

/* ---------- Hava ---------- */
const GEO = { "İstanbul": [41.01, 28.98], "Ankara": [39.93, 32.86], "İzmir": [38.42, 27.14], "Bursa": [40.19, 29.06], "Eskişehir": [39.78, 30.52] };
const SAVED = {   // [en yüksek, en düşük, yağış %]; canlı veri alınamazsa kullanılır
  "2026-12-10": { "İstanbul": [10.4, 7.3, 10], "Ankara": [1.4, -4.9, 10], "İzmir": [13, 5.8, 10] },
  "2026-12-11": { "İstanbul": [11.5, 7.8, 35], "Ankara": [2.7, -.5, 75], "İzmir": [14.8, 8.8, 20] },
  "2026-12-12": { "İstanbul": [12.5, 3.9, 75], "Ankara": [6.2, -.1, 20], "İzmir": [14.3, 6.6, 75] },
  "2026-12-13": { "İstanbul": [6.7, 4, 0], "Ankara": [4.7, -5.2, 75], "İzmir": [10.1, 2.4, 0] },
  "2026-12-14": { "İstanbul": [7.8, 4.6, 10], "Ankara": [.9, -6, 10], "İzmir": [9.9, 2.2, 10] },
  "2026-12-15": { "İstanbul": [8.4, 4.4, 15], "Ankara": [.4, -4.4, 10], "İzmir": [10.8, 2.8, 10] },
  "2026-12-16": { "İstanbul": [6.5, 3.9, 10], "Ankara": [1.8, -4.6, 5], "İzmir": [10.7, 4.6, 5] },
  "2026-12-17": { "İstanbul": [7.5, 4, 0], "Ankara": [.6, -5.8, 0], "İzmir": [11.5, 4.3, 0] }
};
let weatherOk = false, wx = null;
function paintWeather(name, max, min, rain, source) {
  cold = max < 10 || rain >= 50; weatherOk = true; wx = { max, min, rain }; $("weather").hidden = mode === "food";
  const sign = rain >= 50 ? "🌧️" : rain >= 25 ? "🌦️" : max < 6 ? "❄️" : max < 20 ? "⛅" : "☀️";
  $("weather").replaceChildren(el("b", "", `${sign} ${name} bugün ${Math.round(max)}° / ${Math.round(min)}° · yağış %${Math.round(rain)}`));
  brain();
}
async function weather() {
  const c = city, [lat, lon] = GEO[c]; cold = false; weatherOk = false; wx = null; brain(); $("weather").hidden = mode === "food"; $("weather").textContent = "Hava durumu alınıyor…";
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Europe%2FIstanbul&forecast_days=1`);
    if (!r.ok) throw 0;
    const d = (await r.json()).daily;
    if (c === city) paintWeather(c, d.temperature_2m_max[0], d.temperature_2m_min[0], d.precipitation_probability_max[0], "(canlı: Open-Meteo)");
  } catch {
    if (c !== city) return;
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
    const saved = SAVED[today] && SAVED[today][c];
    saved ? paintWeather(c, ...saved, "(kayıtlı tahmin, canlı değil)") : $("weather").textContent = "Hava durumu şu an alınamıyor.";
  }
}

/* ---------- İkonlar (24x24 çizgi; hem ekranda hem sonuç kartında) ---------- */
const ICONS = {
  coffee: "M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 10h2a2.5 2.5 0 0 1 0 5h-2M8 3v3M12 3v3",
  food: "M6 3v7a2 2 0 0 0 4 0V3M8 12v9M17 3c-2 2-3 5-3 8h3zM17 11v10",
  museum: "M3 9l9-5 9 5zM5 9v9M9.5 9v9M14.5 9v9M19 9v9M3 20h18",
  history: "M4 20V8h3v3h3V8h4v3h3V8h3v12zM10 20v-4a2 2 0 0 1 4 0v4",
  nature: "M12 3l6 8h-3l4 6H5l4-6H6zM12 17v4",
  sea: "M3 15c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 20c2-2 4-2 6 0s4 2 6 0 4-2 6 0M8 10a4 4 0 0 1 8 0",
  game: "M5 5h14v14H5zM9 9h.01M15 9h.01M12 12h.01M9 15h.01M15 15h.01",
  stage: "M4 8a2 2 0 0 0 0 4v5h16v-5a2 2 0 0 1 0-4V6H4zM14 6v11",
  walk: "M12 3a6 6 0 0 1 6 6c0 5-6 12-6 12S6 14 6 9a6 6 0 0 1 6-6zM12 7a2 2 0 1 0 0 4a2 2 0 1 0 0-4",
  star: "M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6-5.3-3-5.3 3 1.2-6L3.400 9.3l6-.7z"
};
function iconKey(c) {
  const n = c.name.toLocaleLowerCase("tr");
  if (c.place === "Sizin öneriniz") return "star";
  if (c.k === "food") return "food";
  const rules = [
    ["coffee", /kahve(?!ltı)|çay|çikolata|salep|waffle|pastane|boza|sübye|dondurma|yoğurt|tatlı|kedili/],
    ["food", /yemek|yemeğ|kahvaltı|balık|kumpir|simi|boyoz|lokma|muhallebi|bomba/],
    ["museum", /müze|sanat|modern|sergi|saray|kasr|sarnıc|ayasofya|anıtkabir|resim|seramik|atölye/],
    ["history", /kale|kule|cami|türbe|antik|agora|akropol|kariye|efes|gordion|asansör|çarşı|han/],
    ["game", /bilardo|bowling|oyun|kaçış|playstation|karaoke|paintball|tırmanma|paten|lunapark/],
    ["stage", /sinema|tiyatro|konser|caz|müzik/],
    ["sea", /vapur|sahil|deniz|göl|ada |feneri|liman|foça|akvaryum|gün batımı|kordon/],
    ["nature", /park|orman|koru|tepe|bahçe|doğa|bisiklet|cennet|çiftli/]
  ];
  const hit = rules.find(([, re]) => re.test(n));
  return hit ? hit[0] : "walk";
}
function icon(key) {
  const ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg"), p = document.createElementNS(ns, "path");
  svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("class", "icon"); svg.setAttribute("aria-hidden", "true"); p.setAttribute("d", ICONS[key]); svg.append(p);
  return svg;
}
const slug = c => (c.name + "-" + c.place).toLocaleLowerCase("tr").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const NAMED = /Ayasofya|Kapalıçarşı|Yerebatan|İstanbul Modern|Kariye|Miniatürk|Korusu|Atakule|CerModern|Altınpark|Gordion|Kadifekale|Asansör|Sanat Merkezi|Kültürpark|Kuş Cenneti|Akropol|Şirince|Orman Çiftliği|Harikalar Diyarı|Hasanağa|Rekreasyon|Kentpark|Sazova|Odunpazarı evleri|Cumalıkızık sokakları|Akvaryum|İznik surları|Dario Moreno|Tirilye|Levanten|Atlıhan|Haller|Şile feneri/;
const LANDMARK = /Cami|Türbe|Saray|Sarnı|Kale|Kule|Köprü|Han$|Hanı|Külliye|Müze|Kasrı|Sur|Hisar|Kilise|Çarşı|Meydan|Gölü|Vadi|Höyük|Antik|Agora|Kervansaray|Hamam|Medrese|Anıt|Tepesi|Teleferik|Şato|Park$|Parkı|Ada$|Köşk|Bedesten|Mağara|Şelale|Manastır|Tapınak|Stadyum|Ormanı/;
const GENERIC = /yürüyüş|molası|kahve|çay|atölye|kafe|tur$|turu|yemek|kahvaltı|gezi/i;
const isLandmark = n => NAMED.test(n) || (LANDMARK.test(n) && !GENERIC.test(n));
const WP = (() => { try { return JSON.parse(localStorage.getItem("wp2") || "{}"); } catch (e) { return {}; } })();
const wpSave = () => { try { localStorage.setItem("wp2", JSON.stringify(WP)); } catch (e) {} };
const norm = t => t.toLocaleLowerCase("tr").replace(/[^a-zçğıöşü0-9 ]/g, " ");
async function wikiPhoto(c) {   // Vikipedi aramasıyla ilk uygun görseli bulur, tarayıcıda saklar
  const key = slug(c);
  if (key in WP) return WP[key];
  try {
    const words = norm(c.name).split(" ").filter(w => w.length >= 4).map(w => w.slice(0, 5));
    for (const term of [c.name + " " + c.place, c.name + " " + city, c.name]) {
      const r = await fetch("https://tr.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrlimit=5&gsrsearch=" + encodeURIComponent(term) + "&prop=pageimages&piprop=thumbnail&pithumbsize=700");
      const pages = Object.values((await r.json()).query?.pages || {}).sort((a, b) => a.index - b.index);
      const hit = pages.find(p => p.thumbnail && words.some(w => norm(p.title).includes(w)));
      if (hit) { WP[key] = hit.thumbnail.source; wpSave(); return WP[key]; }
    }
    WP[key] = null; wpSave(); return null;
  } catch (e) { return null; }
}
const PH = {};   // kart fotoğrafları: adres, ya da yoksa false
const probe = u => new Promise(res => { const im = new Image(); im.onload = () => im.decode().then(() => res(u), () => res(u)); im.onerror = () => res(null); im.src = u; });
async function photoOf(c) {
  const k = slug(c);
  if (k in PH) return PH[k];
  let u = null;
  if (c.place && c.place !== "Sizin öneriniz") {
    u = await probe("photos/" + k + ".jpg");
    if (!u && isLandmark(c.name)) { const w = await wikiPhoto(c); if (w) u = await probe(w); }
  }
  return (PH[k] = u || false);
}
// Kartlar gösterilmeden önce fotoğrafları arka planda hazırlar; en fazla ms kadar bekler
const warm = (cards, ms = 1500) => Promise.race([Promise.all(cards.map(photoOf)), new Promise(r => setTimeout(r, ms))]);
let warming = Promise.resolve();
function face(c) {   // kartın içeriği: hazırsa fotoğraf, değilse emoji (sonradan değişmez, titremez)
  const url = PH[slug(c)];
  let visual;
  if (url) { visual = el("img", "photo"); visual.alt = c.name; visual.decoding = "sync"; visual.src = url; }
  else visual = el("div", "emoji", c.e);
  const meta = el("div", "meta");
  if (c.c !== undefined) {
    const price = el("span", "price"), level = c.c + 1;
    price.setAttribute("role", "img"); price.setAttribute("aria-label", c.c === 0 ? "Ücretsiz" : "Fiyat düzeyi " + (level - 1) + " / 3");
    if (c.c === 0) price.append(el("b", "", "Ücretsiz"));
    else for (let k = 1; k <= 3; k++) price.append(el("i", k <= level - 1 ? "on" : "", "₺"));
    meta.append(price);
  }
  if (c.o !== undefined && c.k !== "food") meta.append(el("span", "tag", c.o ? "Açık hava" + (cold ? " · bugün serin" : "") : "Kapalı alan"));
  if (c.far) meta.append(el("span", "tag", `En uzaktaki kişiye ~${c.far} km`));
  const parts = [visual, el("h2", "", c.name)];
  if (c.place) parts.push(el("span", "place", "📍 " + c.place));
  parts.push(el("p", "", c.note || ""));
  if (meta.childNodes.length) parts.push(meta);
  return parts;
}

/* ---------- Kaydırma ---------- */
function handoff() { $("passTitle").textContent = player ? `Telefonu ${player + 1}. kişiye ver` : "İlk sıra sende"; show("pass"); }
function startDeck() { i = 0; busy = false; likes = []; myVeto = null; mySuper = null; warming.then(() => { show("play"); render(); }); }
function cardEl(k, cls) {
  const c = game.cards[k], d = el("div", "card " + cls);
  d.append(el("span", "stamp y", mode === "food" ? "YERİM" : "VARIM"), el("span", "stamp n", "PAS"), ...face(c));
  return d;
}
function render() {
  $("superBtn").disabled = mySuper !== null; $("superBtn").textContent = mySuper === null ? "⭐ Süper beğeni (2 puan, 1 hakkın var)" : "Süper beğenini kullandın";
  $("who").textContent = (game.room ? "" : `${player + 1}. kişi / ${game.n} · `) + `kart ${i + 1} / ${game.cards.length}`;
  $("bar").firstChild.style.width = (i / game.cards.length * 100) + "%";
  $("stage").replaceChildren();
  if (i + 1 < game.cards.length) $("stage").append(cardEl(i + 1, "next"));
  const c = cardEl(i, ""); $("stage").append(c);
  let x0 = null, dx = 0;
  const move = v => { c.style.transform = `translateX(${v}px) rotate(${v / 18}deg)`; c.querySelector(".y").style.opacity = Math.max(0, v / 90); c.querySelector(".n").style.opacity = Math.max(0, -v / 90); };
  c.onpointerdown = e => { if (busy) return; x0 = e.clientX; c.setPointerCapture(e.pointerId); };
  c.onpointermove = e => { if (x0 !== null) { dx = e.clientX - x0; move(dx); } };
  c.onpointerup = () => { x0 = null; Math.abs(dx) > 90 ? swipe(dx > 0) : move(0); dx = 0; };
  c.onpointercancel = () => { x0 = null; dx = 0; move(0); };
}
function swipe(like) {
  if (busy || $("play").hidden) return; busy = true;
  const c = $("stage").lastChild; c.style.transition = "transform .25s, opacity .25s";
  c.style.transform = `translateX(${like ? 420 : -420}px) rotate(${like ? 20 : -20}deg)`; c.style.opacity = 0;
  setTimeout(() => {
    if (like) likes.push(i);
    i++; busy = false;
    if (i < game.cards.length) return render();
    game.times.length ? show("timeVote") : finishBallot(null);
  }, 250);
}
function drawTimes() {
  $("timeChoices").replaceChildren(...game.times.map((t, k) => { const b = el("button", "", t); b.onclick = () => finishBallot(k); return b; }));
}
async function finishBallot(time) {
  if (game.room || player === 0) learn(game.cards, likes);   // tek telefonda yalnızca ilk kişinin zevki
  const ballot = { likes, veto: myVeto, time, star: mySuper };
  if (!game.room) {
    ballots.push(ballot); player++;
    if (player < game.n) return handoff();
    result = tally(); return scoreboard();
  }
  const buttons = [...$("timeChoices").children]; buttons.forEach(b => b.disabled = true);
  try { await rpc("submit_vote", { p_room: game.room, p_token: game.token, p_likes: ballot.likes, p_veto: ballot.veto, p_time: ballot.time, p_star: ballot.star }); waitScreen(); }
  catch (e) {
    if (e.code === "oy_kullanilmis" || e.code === "oda_kapali") return waitScreen();
    show("timeVote"); buttons.forEach(b => b.disabled = false);
    if (!game.times.length) $("timeChoices").replaceChildren(Object.assign(el("button", "primary", "Oyumu tekrar gönder"), { onclick: () => finishBallot(null) }));
    fail(e.message);
  }
}
function tally() {   // tek telefon modu; oda modunda aynı hesabı sunucu yapar
  const scores = game.cards.map((_, k) => ballots.reduce((sum, b) => sum + (b.likes.includes(k) ? 1 : 0) + (b.star === k ? 1 : 0), 0));
  const vetoed = game.cards.map((_, k) => ballots.some(b => b.veto === k));
  const best = Math.max(0, ...scores.filter((_, k) => !vetoed[k]));
  const tied = best ? scores.map((s, k) => k).filter(k => !vetoed[k] && scores[k] === best) : [];
  const tc = game.times.map((_, k) => ballots.filter(b => b.time === k).length);
  return { scores, vetoed, tied, winner: tied.length ? tied[Math.random() * tied.length | 0] : null, time: game.times.length ? tc.indexOf(Math.max(...tc)) : null, voters: ballots.length };
}

/* ---------- Oda ---------- */
const roomUrl = () => location.href.split(/[?#]/)[0] + "?o=" + game.room + "#r-" + game.room;   // bazı uygulamalar # kısmını siler; ? kısmı onlarda da kalır
const wa = text => "https://wa.me/?text=" + encodeURIComponent(text);
const inviteText = () => `Bana fark eder! Bugün ${mode === "food" ? "ne yesek" : "ne yapsak"}? Oyunu ver: ${roomUrl()}`;
function shareable(a, text) {   // telefonda paylaşım menüsü (WhatsApp orada çıkar); yoksa wa.me bağlantısı
  a.href = wa(text());
  a.onclick = e => { if (!navigator.share) return; e.preventDefault(); navigator.share({ text: text() }).catch(() => {}); };
}
function useRoom(data, room, token) { look(data.cards[0].k === "food" ? "food" : "plan"); romance(data.cards[0].k === "date"); game = { room, token, city: data.city, cards: data.cards, times: data.times, n: data.expected }; warming = warm(game.cards); drawTimes(); }
async function createRoom() {
  const draft = { city, cards: pickCards(), times: askTime ? TIMES : [], expected: n };
  $("createRoom").disabled = true;
  try {
    const r = await rpc("create_room", { p_city: draft.city, p_cards: draft.cards, p_times: draft.times, p_expected: draft.expected, p_name: myNick("nickHome") });
    useRoom(draft, r.room, r.token); store.set("room-" + r.room, r.token); history.replaceState(null, "", "#r-" + r.room);
    $("roomLink").textContent = previewCall ? "Oda kodu: " + r.room : roomUrl(); $("roomLink").classList.toggle("code", !!previewCall); shareable($("wa"), inviteText); $("copyLink").textContent = "Linki kopyala";
    show("invite");
  } catch (e) { fail(e.message); }
  $("createRoom").disabled = false;
}
async function openRoom(room) {
  clearTimeout(poll);
  const token = store.get("room-" + room);
  try {
    const data = await rpc("get_room", { p_room: room, p_token: token });
    useRoom(data, room, token);
    if (data.result) { result = data.result; return scoreboard(); }
    if (data.voted) return waitScreen();
    if (data.member) return startDeck();
    $("joinInfo").textContent = `${data.city} · ${data.cards.length} plan · ${data.joined}/${data.expected} kişi katıldı`;
    $("joinBtn").disabled = data.joined >= data.expected;
    show("join");
    if (data.joined >= data.expected) fail("Oda dolu. Sonuç çıkınca bu sayfada görünür."), poll = setTimeout(() => openRoom(room), 5000);
  } catch (e) { show("home"); fail(e.message); }
}
async function waitScreen() {
  clearTimeout(poll);
  if ($("wait").hidden) { $("waitInfo").textContent = "Diğerleri bekleniyor…"; $("finishNow").hidden = true; show("wait"); }
  shareable($("remind"), () => `Oylamayı bekliyoruz: ${roomUrl()}`);
  const room = game.room;
  try {
    const d = await rpc("get_room", { p_room: room, p_token: game.token });
    if (!game || game.room !== room || $("wait").hidden) return;
    if (d.result) { result = d.result; return scoreboard(); }
    $("waitInfo").textContent = `${d.done}/${d.expected} kişi oyladı. Herkes bitirince puan tablosu açılacak.`;
    $("people").replaceChildren(...(d.people || []).map(p => { const li = el("li"); li.append(el("span", "", p.name), el("b", "", p.done ? "✓ oyladı" : "bekleniyor")); return li; }));
    $("finishNow").hidden = !d.host;
    $("err").hidden = true;
  } catch (e) { fail(e.message); }
  poll = setTimeout(waitScreen, 2500);
}

/* ---------- Puan tablosu ve çark ---------- */
const label = c => c.place ? `${c.name}, ${c.place}` : c.name;
function scoreboard() {
  clearTimeout(poll);
  const { scores, vetoed, tied, voters } = result, m = tied.length;
  const ranked = game.cards.map((_, k) => k).sort((a, b) => vetoed[a] - vetoed[b] || scores[b] - scores[a]);
  $("top").replaceChildren(...ranked.map(k => { const c = game.cards[k], li = el("li"); li.append(el("span", "", `${c.e} ${label(c)}`), el("b", "", vetoed[k] ? "🚫 Veto" : `${scores[k]} puan`)); return li; }));
  $("scoreNote").textContent = !m ? "Kazanabilecek seçenek kalmadı. Yeni bir tur deneyin." : m > 1 ? `${m} seçenek berabere. Beraberliği çark bozacak.` : `Her "${mode === "food" ? "Yerim" : "Varım"}" 1 puan.` + " Süper beğeni 2 puan.";
  $("spin").textContent = !m ? "Yeni tur" : m > 1 ? "Çarkı çevir" : "Kazananı açıkla";
  $("spin").disabled = false; $("wheelBox").hidden = m < 2;
  $("wheel").style.transform = "none"; angle = 0;
  const g = $("wheel").getContext("2d"), cols = ["#0b7a6b", "#c0334d", "#f2b632", "#2468a0"], slice = Math.PI * 2 / m;
  g.clearRect(0, 0, 600, 600);
  if (m > 1) tied.forEach((k, s) => {
    const c = game.cards[k], a = -Math.PI / 2 + s * slice, col = (s === m - 1 && s % 4 === 0) ? cols[2] : cols[s % 4];
    g.beginPath(); g.moveTo(300, 300); g.arc(300, 300, 296, a, a + slice); g.fillStyle = col; g.fill();
    g.save(); g.translate(300, 300); g.rotate(a + slice / 2 + Math.PI / 2); g.textAlign = "center"; g.fillStyle = col === cols[2] ? "#2b1c00" : "#fff";
    g.font = (m > 6 ? "56px" : "80px") + " sans-serif"; g.fillText(c.e, 0, -190);
    if (m <= 4) { g.font = "800 32px 'Bricolage Grotesque',sans-serif"; g.fillText(c.name, 0, -132, 230); g.font = "600 26px sans-serif"; g.fillText(c.place, 0, -98, 190); }
    g.restore();
  });
  show("spinner");
}
function spin() {
  const { tied, winner } = result, m = tied.length;
  if (!m) return home();
  if (m === 1) return win(mode === "food" ? "Kazanan yemek" : "Kazanan plan");
  $("spin").disabled = true;
  angle = 1800 + (360 - (tied.indexOf(winner) + .5) * 360 / m);
  $("wheel").style.transform = `rotate(${angle}deg)`;
  setTimeout(() => win("Çark kararını verdi"), matchMedia("(prefers-reduced-motion:reduce)").matches ? 200 : 3700);
}

/* ---------- Şaşırt beni ---------- */
let surpriseCard;
function surprise() {
  const last = surpriseCard && surpriseCard.name;
  const options = pickCards();
  surpriseCard = options.find(c => c.name !== last) || options[0];
  const c = surpriseCard;
  warm([c], 1200).then(() => { $("surpriseCard").replaceChildren(...face(c)); show("surpriseView"); });
}
function takeSurprise() {
  game = { city, cards: [surpriseCard], times: [], n: 1 };
  result = { scores: [0], vetoed: [false], tied: [0], winner: 0, time: null, voters: 0 };
  win("Karar senin");
}

/* ---------- Mini rota ---------- */
function drawRoute(first) {
  const box = $("route"), here = mode === "plan" && XY[game.city][first.place];
  box.hidden = !here;
  if (!here) return;
  const near = PLANS[game.city]
    .filter(p => p[1] !== first.name && (date ? p[7] > 0 : p[7] !== 2) && !(cold && p[6]))
    .map(p => [p, km(here, XY[game.city][p[2]])]).sort((a, b) => a[1] - b[1]).slice(0, 5);
  if (!near.length) { box.hidden = true; return; }
  const [next, far] = near[Math.random() * near.length | 0];
  const food = FOODS[Math.random() * FOODS.length | 0];
  const link = el("a", "", "Rotayı haritada aç"); link.target = "_blank"; link.rel = "noopener";
  link.href = "https://www.google.com/maps/dir/?api=1&origin=" + encodeURIComponent(`${first.name} ${first.place} ${game.city}`) + "&destination=" + encodeURIComponent(`${next[1]} ${next[2]} ${game.city}`);
  const again = el("button", "", "Başka rota"); again.type = "button"; again.onclick = () => drawRoute(first);
  box.replaceChildren(el("h3", "", "Mini rota"),
    el("span", "", `1. ${first.e} ${first.name}, ${first.place}`),
    el("span", "", `2. ${next[0]} ${next[1]}, ${next[2]} (${far < 1 ? "1 km'den yakın" : "~" + Math.round(far) + " km"})`),
    el("span", "", `3. ${food[0]} Acıkınca: ${food[1]}`), link, again);
}

/* ---------- Sonuç kartı ---------- */
function drawResult(c, time) {
  const cv = el("canvas"); cv.width = 1080; cv.height = 1350; const g = cv.getContext("2d");
  const food = mode === "food", accent = food ? "#ff8a3d" : date ? "#f08c9c" : "#f2b632";
  g.fillStyle = food ? "#3a1c10" : date ? "#43141d" : "#10303a"; g.fillRect(0, 0, 1080, 1350);
  g.fillStyle = accent; g.fillRect(70, 70, 940, 14);
  g.textAlign = "center"; g.fillStyle = "#eaf4f5";
  g.font = "600 52px Figtree,sans-serif"; g.fillText(food ? "Bugünün menüsü" : date ? "İlk buluşma planı" : "Bugünün planı", 540, 210);
  g.font = "320px sans-serif"; g.fillText(c.e, 540, 600);
  g.font = "800 104px 'Bricolage Grotesque',sans-serif"; g.fillText(c.name, 540, 830, 940);
  g.font = "700 62px Figtree,sans-serif"; g.fillStyle = accent; g.fillText(c.place, 540, 940, 940);
  g.fillStyle = "#eaf4f5"; g.fillText(game.city + (time ? " · " + time : ""), 540, 1040, 940);
  g.font = "600 40px Figtree,sans-serif"; g.fillStyle = date ? "#d2a3aa" : "#9bbac2"; g.fillText($("appName").textContent, 540, 1260, 940);
  return cv;
}
let resultCanvas, resultText;
function win(title) {
  const c = winnerCard = game.cards[result.winner], time = result.time === null || result.time < 0 ? "" : game.times[result.time];
  resultCanvas = drawResult(c, time);
  resultText = `Karar verildi: ${c.e} ${label(c)}` + (time ? ` · saat ${time}` : "");
  $("matchTitle").textContent = title;
  $("resultImg").src = resultCanvas.toDataURL("image/png"); $("resultImg").alt = resultText;
  $("matchNote").textContent = (result.voters ? `${result.scores[result.winner]} puan aldı.` : "") + why(c) + (PREVIEW ? " Kartı kaydetmek için görsele basılı tut." : "");
  $("shareImg").hidden = PREVIEW; $("shareImg").textContent = "Kartı paylaş";
  $("waResult").href = wa(resultText);
  $("map").textContent = mode === "food" ? "Yakında nerede yenir?" : "Haritada yer bul";
  $("map").href = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(`${c.name} ${mode === "food" ? "restoran" : ""} ${c.place === "Sizin öneriniz" ? "" : c.place} ${game.city}`);
  drawRoute(c);
  show("match"); confetti();
}
function shareImage() {
  resultCanvas.toBlob(async blob => {
    const file = new File([blob], "plan.png", { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], text: resultText }); } catch {} return; }
    const a = el("a"); a.href = URL.createObjectURL(blob); a.download = "plan.png"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    $("shareImg").textContent = "Kart indirildi";
  });
}
function confetti() {
  if (matchMedia("(prefers-reduced-motion:reduce)").matches) return;
  const c = $("confetti"), g = c.getContext("2d"); c.width = innerWidth; c.height = innerHeight;
  const ps = Array.from({ length: 160 }, () => ({ x: c.width / 2, y: c.height * .4, vx: (Math.random() - .5) * 14, vy: -Math.random() * 13 - 2, c: ["#0b7a6b", "#c0334d", "#f2b632", "#3a8fd0"][Math.random() * 4 | 0] }));
  let f = 0; (function step() { g.clearRect(0, 0, c.width, c.height); if (++f > 150) return; ps.forEach(p => { p.vy += .3; p.vx *= .98; p.x += p.vx; p.y += p.vy; g.fillStyle = p.c; g.fillRect(p.x, p.y, 8, 12 * Math.abs(Math.cos(f / 8 + p.vx))); }); requestAnimationFrame(step); })();
}

/* ---------- Başlat ---------- */
document.documentElement.lang = "tr";
{ const saved = store.get("nick"); if (typeof saved === "string") $("nickHome").value = $("nickJoin").value = cleanNick(saved); }
function home() { clearTimeout(poll); game = null; setMode(mode); if (ONLINE) history.replaceState(null, "", location.href.split(/[?#]/)[0]); show("home"); }
chips("cities", Object.keys(PLANS).map(c => [c, c]), city, c => { city = c; $("sideBox").hidden = mode === "food" || c !== "İstanbul"; drawStarts(); info(); weather(); });
chips("sides", [["", "Fark etmez"], ["A", "Anadolu"], ["V", "Avrupa"]], side, s => { side = s; info(); });
chips("timeToggle", [[false, "Hayır"], [true, "Evet"]], askTime, v => askTime = v);
chips("midToggle", [[false, "Kapalı"], [true, "Açık"]], mid, v => { mid = v; drawStarts(); info(); });
$("addForm").onsubmit = e => { e.preventDefault(); const v = $("own").value.trim(); if (v && own.length < 5 && !own.includes(v)) { own.push(v); $("own").value = ""; drawOwn(); } };
$("createRoom").hidden = !ONLINE;
if (!ONLINE) $("start").className = "primary";
$("modeNote").textContent = ONLINE ? "Planlar örnektir; seans ve açılış saatlerini kontrol et." : "Önizleme: oda linki Supabase ayarlanınca açılır. Planlar örnektir.";
$("dateToggle").onclick = () => pickTheme(date ? "Hepsi" : "İlk buluşma");
$("resetTaste").onclick = () => { store.set("taste", {}); store.set("taste-n", 0); brain(); };
$("createRoom").onclick = createRoom;
$("start").onclick = () => { game = { city, cards: pickCards(), times: askTime ? TIMES : [], n }; warming = warm(game.cards); player = 0; ballots = []; drawTimes(); handoff(); };
$("ready").onclick = startDeck;
$("voteNow").onclick = startDeck;
$("joinBtn").onclick = async () => {
  $("joinBtn").disabled = true;
  try { const r = await rpc("join_room", { p_room: game.room, p_name: myNick("nickJoin") }); game.token = r.token; store.set("room-" + game.room, r.token); startDeck(); }
  catch (e) { await openRoom(game.room); fail(e.message); }
};
$("copyLink").onclick = () => copy(roomUrl(), $("copyLink"));
$("finishNow").onclick = async () => { try { await rpc("finish_room", { p_room: game.room, p_token: game.token }); waitScreen(); } catch (e) { fail(e.message); } };
$("noBtn").onclick = () => swipe(false);
$("yesBtn").onclick = () => swipe(true);
addEventListener("keydown", e => { if (e.key === "ArrowRight") swipe(true); if (e.key === "ArrowLeft") swipe(false); });
$("spin").onclick = spin;
$("shareImg").onclick = shareImage;
document.querySelectorAll(".again").forEach(b => b.onclick = home);
$("surprise").onclick = surprise;
$("another").onclick = surprise;
$("takeIt").onclick = takeSurprise;
$("superBtn").onclick = () => { if (busy || mySuper !== null) return; mySuper = i; swipe(true); };
setMode("plan"); weather();
async function enablePreviewRooms() {
  if (ONLINE || !window.claude?.use || !window.previewRooms) return;
  const db = await window.claude.use("db");
  if (!db) return;
  previewCall = window.previewRooms(db);
  $("createRoom").hidden = $("joinForm").hidden = false;
  $("createRoom").textContent = "Oda kur"; $("createRoom").className = "primary"; $("start").className = "";
  $("wa").hidden = $("remind").hidden = $("copyLink").hidden = true;
  document.querySelector("#invite p").textContent = "Diğer cihazda bu sayfayı aç, kodu gir ve katıl.";
  $("modeNote").textContent = "Önizlemede oda yalnızca senin Claude hesabınla açtığın cihazlar arasında çalışır. Planlar örnektir.";
}
$("joinForm").onsubmit = e => { e.preventDefault(); const code = $("code").value.trim(); if (/^\d{5}$/.test(code)) openRoom(code); else fail("Oda kodu 5 rakamdır."); };
enablePreviewRooms();
function route() {
  const m = location.hash.match(/^#r-([a-f0-9]{10})$/) || location.search.match(/^\?o=([a-f0-9]{10})$/);
  if (!m) return;
  if (!ONLINE) { fail("Bu sayfa oda özelliğine bağlı değil. config.js eksik ya da eski kalmış olabilir; sayfayı yenile."); return; }
  if (!game || game.room !== m[1]) openRoom(m[1]);
}
addEventListener("hashchange", route);
route();
