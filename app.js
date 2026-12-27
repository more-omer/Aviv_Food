(() => {
  "use strict";

  const CFG = window.APP_CONFIG;
  const { recommend } = window.Recommend;
  const LS = { token: "avivFood.token", me: "avivFood.me", theme: "avivFood.theme" };
  const REPO_API = `https://api.github.com/repos/${CFG.owner}/${CFG.repo}`;
  const FILE_API = `${REPO_API}/contents/${CFG.dataPath}`;
  const RAW_URL = `https://raw.githubusercontent.com/${CFG.owner}/${CFG.repo}/${CFG.dataBranch}/${CFG.dataPath}`;

  // סוגי אירועים
  const TYPES = {
    feed: { emoji: "🍼", label: "האכלה" },
    solid: { emoji: "🥣", label: "אוכל מוצק" },
    burp: { emoji: "😮‍💨", label: "גרעפס" },
    diaper: { emoji: "🧷", label: "חיתול" },
    spit: { emoji: "🤮", label: "פליטה" },
    sleep: { emoji: "😴", label: "שינה" },
    bath: { emoji: "🛁", label: "אמבטיה" },
    med: { emoji: "💊", label: "תרופה / ויטמין" },
    temp: { emoji: "🌡️", label: "חום" },
    note: { emoji: "📝", label: "הערה" }
  };
  const DAY_NAMES = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
  const DAY_SHORT = ["א׳", "ב׳", "ג׳", "ד׳", "ה׳", "ו׳", "ש׳"];
  const SIDES = { R: "ימין", L: "שמאל", both: "שני הצדדים" };

  const state = {
    data: emptyData(),
    sha: null,
    missing: false,
    day: todayStr(),
    view: "day",
    token: localStorage.getItem(LS.token) || "",
    me: localStorage.getItem(LS.me) || "",
    editing: null,       // id של אירוע בעריכה
    editingCheckup: null,
    lastLoaded: null,
    loadError: false,
    metric: "weight",
    saving: false
  };

  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // טווח מספרים שנקרא נכון גם בתוך טקסט בעברית (למשל 100–120)
  const rng = (a, b) => `\u2066${a}–${b}\u2069`;
  const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

  // ---------- תאריכים ----------
  function pad(n) { return String(n).padStart(2, "0"); }
  function dateToStr(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
  function todayStr() { return dateToStr(new Date()); }
  function strToDate(s) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); }
  function addDays(s, n) { const d = strToDate(s); d.setDate(d.getDate() + n); return dateToStr(d); }
  function nowTime() { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
  function atToDate(at) { const [d, t] = at.split("T"); const x = strToDate(d); const [h, m] = (t || "0:0").split(":").map(Number); x.setHours(h, m); return x; }
  function minutesOfDay(at) { const [h, m] = at.slice(11, 16).split(":").map(Number); return h * 60 + m; }
  function prettyDay(s) {
    const t = todayStr();
    if (s === t) return "היום";
    if (s === addDays(t, -1)) return "אתמול";
    const d = strToDate(s);
    return `יום ${DAY_NAMES[d.getDay()]}, ${d.getDate()}/${d.getMonth() + 1}`;
  }
  function shortDate(s) { const d = strToDate(s); return `${d.getDate()}/${d.getMonth() + 1}/${String(d.getFullYear()).slice(2)}`; }
  function ago(date) {
    const min = Math.floor((Date.now() - date.getTime()) / 60000);
    if (min < 1) return "עכשיו";
    if (min < 60) return `לפני ${min} דק׳`;
    const h = Math.floor(min / 60);
    if (h < 24) return `לפני ${h}:${pad(min % 60)} ש׳`;
    const d = Math.floor(h / 24);
    return d === 1 ? "לפני יום" : `לפני ${d} ימים`;
  }
  function duration(min) {
    if (min < 60) return `${min} דק׳`;
    return `${Math.floor(min / 60)}:${pad(min % 60)} ש׳`;
  }
  function ageDays() {
    const b = state.data.profile.birthDate;
    if (!b) return null;
    return Math.floor((strToDate(todayStr()) - strToDate(b)) / 86400000);
  }
  function ageText(days) {
    if (days == null) return "";
    if (days < 0) return "עוד לא נולד 🙂";
    if (days < 14) return days === 1 ? "בן יום" : `בן ${days} ימים`;
    if (days < 91) { const w = Math.floor(days / 7), d = days % 7; return `בן ${w} שבועות${d ? ` ו-${d} ימים` : ""}`; }
    const m = Math.floor(days / 30.44);
    if (m < 24) return `בן ${m} חודשים`;
    return `בן ${Math.floor(m / 12)} שנים ו-${m % 12} חודשים`;
  }

  // ---------- base64 UTF-8 ----------
  function b64encode(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function b64decode(b64) {
    const bin = atob(b64.replace(/\n/g, ""));
    return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  }

  // ---------- מודל נתונים ----------
  function emptyData() {
    return { version: 1, profile: { ...CFG.defaults, parents: [...CFG.defaults.parents] }, checkups: [], events: [] };
  }
  function normalize(raw) {
    const d = emptyData();
    if (raw && typeof raw === "object") {
      if (raw.profile) d.profile = { ...d.profile, ...raw.profile };
      if (!Array.isArray(d.profile.parents) || !d.profile.parents.length) d.profile.parents = [...CFG.defaults.parents];
      if (Array.isArray(raw.events)) d.events = raw.events.filter((e) => e && e.id && e.at && e.type);
      if (Array.isArray(raw.checkups)) d.checkups = raw.checkups.filter((c) => c && c.id && c.date);
    }
    d.events.sort((a, b) => a.at.localeCompare(b.at));
    d.checkups.sort((a, b) => a.date.localeCompare(b.date));
    return d;
  }
  // שורה לכל אירוע, כדי שההיסטוריה ב-GitHub תהיה קריאה
  function serialize(d) {
    const line = (x) => "  " + JSON.stringify(x);
    return "{\n" +
      `"version": 1,\n` +
      `"profile": ${JSON.stringify(d.profile)},\n` +
      `"checkups": [\n${d.checkups.map(line).join(",\n")}\n],\n` +
      `"events": [\n${d.events.map(line).join(",\n")}\n]\n}\n`;
  }

  // ---------- GitHub ----------
  function headers(extra) {
    const h = { Accept: "application/vnd.github+json", ...extra };
    if (state.token) h.Authorization = `Bearer ${state.token}`;
    return h;
  }

  async function loadRemote() {
    const res = await fetch(`${FILE_API}?ref=${encodeURIComponent(CFG.dataBranch)}`, { headers: headers(), cache: "no-cache" });
    if (res.status === 404) return { data: emptyData(), sha: null, missing: true };
    if (!res.ok) {
      if (!state.token && (res.status === 403 || res.status === 429)) return loadRaw(); // מגבלת קריאות לצופים
      if (state.token && res.status === 401) {
        // הטוקן השמור כבר לא עובד (נמחק, נוצר מחדש או פג תוקפו). ממשיכים להציג את הנתונים בלי טוקן.
        if (!state.tokenWarned) { state.tokenWarned = true; toast("הטוקן בטלפון הזה כבר לא עובד 😕 אפשר לצפות, ולעדכון צריך טוקן או קישור הצטרפות חדש"); }
        return loadRaw();
      }
      throw new Error(`GitHub ${res.status}`);
    }
    const json = await res.json();
    let text;
    if (json.content) {
      text = b64decode(json.content);
    } else {
      // קובץ גדול מ-1MB: GitHub לא מחזיר את התוכן, טוענים אותו בנפרד
      const r2 = await fetch(`${FILE_API}?ref=${encodeURIComponent(CFG.dataBranch)}`, { headers: headers({ Accept: "application/vnd.github.raw+json" }), cache: "no-cache" });
      if (!r2.ok) throw new Error(`GitHub ${r2.status}`);
      text = await r2.text();
    }
    return { data: normalize(JSON.parse(text)), sha: json.sha, missing: false };
  }

  async function loadRaw() {
    const res = await fetch(`${RAW_URL}?t=${Date.now()}`, { cache: "no-store" });
    if (res.status === 404) return { data: emptyData(), sha: null, missing: true };
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { data: normalize(await res.json()), sha: null, missing: false };
  }

  async function load(silent) {
    try {
      const r = await loadRemote();
      state.data = r.data;
      state.sha = r.sha;
      state.missing = r.missing;
      state.lastLoaded = new Date();
      state.loadError = false;
      render();
    } catch (err) {
      console.error(err);
      state.loadError = true;
      renderStatusLine();
      if (!silent) toast("לא הצלחתי לטעון את הנתונים 😕");
    }
  }

  async function gh(path, method, body) {
    const res = await fetch(`${REPO_API}${path}`, {
      method,
      headers: headers({ "Content-Type": "application/json" }),
      body: body ? JSON.stringify(body) : undefined
    });
    if (!res.ok) {
      const err = new Error(`GitHub ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return res.json();
  }

  // יוצר את ענף הנתונים (ענף נפרד, רק עם קובץ הנתונים) אם הוא עוד לא קיים
  async function createDataBranch(content, message) {
    const tree = await gh("/git/trees", "POST", { tree: [{ path: CFG.dataPath, mode: "100644", type: "blob", content }] });
    const commit = await gh("/git/commits", "POST", { message, tree: tree.sha, parents: [] });
    await gh("/git/refs", "POST", { ref: `refs/heads/${CFG.dataBranch}`, sha: commit.sha });
  }

  // טוען גרסה עדכנית, מחיל את השינוי ושומר. אם מישהו אחר שמר באותו רגע, מנסה שוב.
  async function save(mutate, message) {
    if (!state.token) throw new Error("כדי לעדכן, בקשו מההורים קישור הצטרפות");
    state.saving = true;
    renderStatusLine();
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        const fresh = await loadRemote();
        const data = fresh.data;
        mutate(data);
        const norm = normalize(data);
        const content = serialize(norm);
        try {
          if (fresh.missing) {
            try {
              await createDataBranch(content, message);
            } catch (e) {
              if (e.status !== 422) throw e;
              // הענף קיים אבל הקובץ לא: נשמור אותו כרגיל
              await gh(`/contents/${CFG.dataPath}`, "PUT", { message, branch: CFG.dataBranch, content: b64encode(content) });
            }
          } else {
            const res = await gh(`/contents/${CFG.dataPath}`, "PUT", { message, branch: CFG.dataBranch, content: b64encode(content), sha: fresh.sha });
            state.sha = res.content && res.content.sha;
          }
          state.data = norm;
          state.missing = false;
          state.lastLoaded = new Date();
          return;
        } catch (e) {
          if (e.status === 409 || e.status === 422) { await new Promise((r) => setTimeout(r, 400 + Math.random() * 600)); continue; }
          if (e.status === 401) throw new Error("הטוקן לא תקין או שפג תוקפו 😕 צרו טוקן חדש (או בקשו מההורים קישור הצטרפות חדש)");
          if (e.status === 403) throw new Error("לטוקן אין הרשאת כתיבה 😕 ב-GitHub צריך לתת לו Contents: Read and write (או לבקש מההורים קישור הצטרפות חדש)");
          throw e;
        }
      }
      throw new Error("התנגשות בשמירה, נסו שוב");
    } finally {
      state.saving = false;
      render();
    }
  }

  // ---------- הורים וצבעים ----------
  function parents() { return state.data.profile.parents.filter(Boolean); }
  function parentSlot(name) {
    const i = parents().indexOf(name);
    return i >= 0 && i < 4 ? i + 1 : 5;
  }
  function parentChip(name) {
    if (!name) return "";
    return `<span class="who"><i class="pdot p${parentSlot(name)}"></i>${esc(name)}</span>`;
  }
  function renderLegend(el) {
    el.innerHTML = parents().map((n) => `<span><i class="pdot p${parentSlot(n)}"></i>${esc(n)}</span>`).join("");
  }

  // ---------- המלצה ----------
  function latestCheckup(field) {
    const list = state.data.checkups.filter((c) => c[field] > 0);
    return list.length ? list[list.length - 1] : null;
  }
  function currentRec() {
    const days = ageDays();
    if (days == null || days < 0) return null;
    const w = latestCheckup("weight");
    return recommend(days, w ? w.weight : null);
  }

  // ---------- שאילתות ----------
  function eventsOn(day) { return state.data.events.filter((e) => e.at.slice(0, 10) === day); }
  function lastOf(pred) {
    const ev = state.data.events;
    for (let i = ev.length - 1; i >= 0; i--) if (pred(ev[i]) && atToDate(ev[i].at) <= new Date()) return ev[i];
    return null;
  }
  function dayStats(day) {
    const list = eventsOn(day);
    const feeds = list.filter((e) => e.type === "feed");
    return {
      list,
      feeds,
      ml: feeds.reduce((s, e) => s + (Number(e.ml) || 0), 0),
      breast: feeds.filter((e) => e.method === "breast").length,
      pee: list.filter((e) => e.type === "diaper" && e.pee).length,
      poop: list.filter((e) => e.type === "diaper" && e.poop).length,
      spit: list.filter((e) => e.type === "spit").length,
      burp: list.filter((e) => e.type === "burp").length,
      solid: list.filter((e) => e.type === "solid").length
    };
  }
  function eventTitle(e) {
    switch (e.type) {
      case "feed":
        if (e.method === "breast") return `הנקה${e.side ? " · " + SIDES[e.side] : ""}${e.minutes ? ` · ${e.minutes} דק׳` : ""}`;
        return `${e.ml ? e.ml + " מ״ל" : "בקבוק"}${e.milk === "breastmilk" ? " · חלב אם" : e.milk === "formula" ? " · תמ״ל" : ""}`;
      case "solid": return `${foodsOf(e).join(", ") || "אוכל מוצק"}${e.reaction === "yes" ? " ⚠️" : ""}`;
      case "diaper": return e.pee && e.poop ? "פיפי + קקי" : e.poop ? "קקי" : e.pee ? "פיפי" : "חיתול";
      case "spit": return e.size === "big" ? "פליטה גדולה" : "פליטה";
      case "sleep": return e.state === "awake" ? "התעורר" : "נרדם";
      case "med": return e.what || "תרופה / ויטמין";
      case "temp": return e.temp ? `חום ${e.temp}°` : "חום";
      default: return TYPES[e.type] ? TYPES[e.type].label : e.type;
    }
  }
  function eventEmoji(e) {
    if (e.type === "diaper") return e.poop ? "💩" : "💧";
    if (e.type === "feed" && e.method === "breast") return "🤱";
    if (e.type === "sleep" && e.state === "awake") return "☀️";
    return TYPES[e.type] ? TYPES[e.type].emoji : "•";
  }

  // ---------- רינדור ----------
  function render() {
    const p = state.data.profile;
    $("#childName").textContent = p.name || "התינוק";
    document.title = `שביל החלב · ${p.name || "התינוק"} 🍼`;
    const editor = !!state.token;
    $("#quickAdd").classList.toggle("hidden", !editor);
    $("#startEdit").classList.toggle("hidden", editor);
    $("#addCheckupBtn").classList.toggle("hidden", !editor);
    renderStatusLine();
    renderStatus();
    renderDay();
    renderCharts();
    renderGrowth();
    if (state.view === "summary") renderSummary();
    if (state.view === "solids") renderSolids();
  }

  function renderStatusLine() {
    const t = state.lastLoaded;
    let s = state.token && state.me ? `✏️ ${state.me}` : "";
    let st;
    if (state.saving) st = "שומר…";
    else if (state.loadError) st = "אין חיבור, מנסה שוב…";
    else if (t) st = `עודכן ב-${pad(t.getHours())}:${pad(t.getMinutes())}`;
    else st = "טוען…";
    $("#syncStatus").textContent = s ? `${s} · ${st}` : st;
  }

  function renderStatus() {
    const rec = currentRec();
    const cards = [];
    const feed = lastOf((e) => e.type === "feed");
    if (feed) {
      const d = atToDate(feed.at);
      let next = "";
      if (rec) {
        const n = new Date(d.getTime() + rec.intervalHours * 3600000);
        next = `<div class="s-next">הבאה בערך ב-${pad(n.getHours())}:${pad(n.getMinutes())}</div>`;
      }
      cards.push(`<div class="s-card s-feed"><div class="s-label">🍼 האכלה אחרונה</div><div class="s-big">${ago(d)}</div>
        <div class="s-sub">${esc(eventTitle(feed))} · ${feed.at.slice(11, 16)} ${parentChip(feed.by)}</div>${next}</div>`);
    } else {
      cards.push(`<div class="s-card s-feed"><div class="s-label">🍼 האכלה אחרונה</div><div class="s-big">—</div><div class="s-sub">עוד לא נרשמה האכלה</div></div>`);
    }
    const diaper = lastOf((e) => e.type === "diaper");
    cards.push(`<div class="s-card"><div class="s-label">🧷 חיתול אחרון</div><div class="s-big">${diaper ? ago(atToDate(diaper.at)) : "—"}</div>
      <div class="s-sub">${diaper ? `${esc(eventTitle(diaper))} · ${diaper.at.slice(11, 16)} ${parentChip(diaper.by)}` : "עוד לא נרשם"}</div></div>`);
    const sleep = lastOf((e) => e.type === "sleep");
    const asleep = sleep && sleep.state !== "awake";
    if (sleep) {
      const min = Math.floor((Date.now() - atToDate(sleep.at).getTime()) / 60000);
      cards.push(`<div class="s-card ${asleep ? "s-asleep" : ""}"><div class="s-label">${asleep ? "😴 ישן" : "☀️ ער"}</div>
        <div class="s-big">${duration(Math.max(0, min))}</div><div class="s-sub">מאז ${sleep.at.slice(11, 16)} ${parentChip(sleep.by)}</div></div>`);
    }
    $("#statusCards").innerHTML = cards.join("");
    const sb = $("#sleepQuick");
    sb.innerHTML = asleep ? "<span>☀️</span>התעורר" : "<span>😴</span>נרדם";
    sb.dataset.state = asleep ? "awake" : "asleep";
  }

  function renderDay() {
    const day = state.day;
    $("#dayTitle").textContent = prettyDay(day);
    $("#dayPicker").value = day;
    $("#nextDay").disabled = day >= todayStr();

    const st = dayStats(day);
    const rec = currentRec();
    let totals = `<div class="totals">`;
    totals += `<div class="t-main"><div class="t-num">${st.ml}<small> מ״ל</small></div><div class="t-cap">ב-${st.feeds.length} האכלות${st.breast ? ` (${st.breast} הנקות)` : ""}</div></div>`;
    if (rec) {
      const [lo, hi] = rec.daily;
      const max = Math.max(hi * 1.15, st.ml);
      totals += `<div class="t-goal">
        <div class="goal-bar" data-tip="מומלץ ליממה: ${rng(lo, hi)} מ״ל">
          <div class="goal-band" style="inset-inline-start:${(lo / max) * 100}%;width:${((hi - lo) / max) * 100}%"></div>
          <div class="goal-fill" style="width:${Math.min(100, (st.ml / max) * 100)}%"></div>
        </div>
        <div class="t-cap">מומלץ ליממה: ${rng(lo, hi)} מ״ל</div></div>`;
    }
    totals += `</div><div class="mini-stats">
      <span>💧 ${st.pee} פיפי</span><span>💩 ${st.poop} קקי</span><span>😮‍💨 ${st.burp} גרעפסים</span><span>🤮 ${st.spit} פליטות</span><span>🥣 ${st.solid} אוכל מוצק</span></div>`;
    $("#dayTotals").innerHTML = totals;
    $("#dayChart").innerHTML = dayChartSvg(st, rec);
    renderLegend($("#parentLegend"));

    const box = $("#dayEntries");
    if (!st.list.length) {
      box.innerHTML = `<div class="empty"><span class="big">🍼</span>עוד לא נרשם כלום ביום הזה${state.token ? "<br>אפשר להוסיף בכפתורים למעלה" : ""}</div>`;
      return;
    }
    box.innerHTML = st.list.slice().reverse().map((e) => `
      <article class="entry t-${e.type} ${state.token ? "editable" : ""}" data-id="${esc(e.id)}">
        <div class="e-emoji">${eventEmoji(e)}</div>
        <div class="e-body">
          <div class="e-title">${esc(eventTitle(e))}</div>
          ${e.type === "solid" ? solidDetails(e) : ""}
          ${e.note ? `<div class="e-note">📝 ${esc(e.note)}</div>` : ""}
        </div>
        <div class="e-side"><div class="e-time">${e.at.slice(11, 16)}</div>${parentChip(e.by)}</div>
      </article>`).join("");
  }

  // גרף יממה: עמודה לכל האכלה במיקום השעה שלה, גובה לפי מ"ל, צבע לפי ההורה
  function dayChartSvg(st, rec) {
    const W = chartWidth("#dayChart"), solidRow = st.solid ? 22 : 0, H = 210 + solidRow, L = 12, R = 34, T = 18, B = 52 + solidRow;
    const pw = W - L - R, ph = H - T - B;
    const bottles = st.feeds.filter((e) => e.method !== "breast" && e.ml > 0);
    const maxMl = Math.max(60, ...(rec ? [rec.perFeed[1]] : []), ...bottles.map((e) => e.ml)) * 1.15;
    const step = maxMl > 200 ? 100 : 50;
    const x = (min) => W - R - (min / 1440) * pw; // ימין לשמאל, כמו בעברית
    const y = (ml) => T + ph - (ml / maxMl) * ph;
    let s = `<svg viewBox="0 0 ${W} ${H}" class="svg" role="img" aria-label="האכלות לאורך היום">`;
    for (let v = step; v < maxMl; v += step) {
      s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${W - R + 6}" y="${y(v) + 4}" text-anchor="start">${v}</text>`;
    }
    if (rec) {
      s += `<rect class="band" x="${L}" width="${pw}" y="${y(rec.perFeed[1])}" height="${y(rec.perFeed[0]) - y(rec.perFeed[1])}" data-tip="מומלץ להאכלה: ${rng(rec.perFeed[0], rec.perFeed[1])} מ״ל"/>`;
    }
    for (let h = 0; h <= 24; h += 3) {
      s += `<line class="tick" x1="${x(h * 60)}" x2="${x(h * 60)}" y1="${T + ph}" y2="${T + ph + 4}"/>`;
      s += `<text class="axis" x="${x(h * 60)}" y="${T + ph + 16}" text-anchor="middle">${pad(h % 24)}:00</text>`;
    }
    s += `<line class="base" x1="${L}" x2="${W - R}" y1="${T + ph}" y2="${T + ph}"/>`;
    // האכלות
    let lastLabelX = -99;
    st.feeds.forEach((e) => {
      const cx = x(minutesOfDay(e.at));
      const slot = parentSlot(e.by);
      const tip = `${e.at.slice(11, 16)} · ${eventTitle(e)}${e.by ? " · " + e.by : ""}`;
      if (e.method === "breast" || !(e.ml > 0)) {
        s += `<g class="hit" data-tip="${esc(tip)}"><rect x="${cx - 10}" y="${T}" width="20" height="${ph}" fill="transparent"/>
          <circle class="mark-ring p${slot}" cx="${cx}" cy="${T + ph - 10}" r="7"/><text x="${cx}" y="${T + ph - 22}" text-anchor="middle" class="emoji-s">🤱</text></g>`;
        return;
      }
      const bw = 9, top = y(e.ml);
      s += `<g class="hit" data-tip="${esc(tip)}"><rect x="${cx - 11}" y="${T}" width="22" height="${ph}" fill="transparent"/>
        <path class="bar p${slot}" d="M${cx - bw / 2},${T + ph} V${top + 4} q0,-4 4,-4 h${bw - 8} q4,0 4,4 V${T + ph} Z"/></g>`;
      if (Math.abs(cx - lastLabelX) > 30) {
        s += `<text class="val" x="${cx}" y="${top - 5}" text-anchor="middle">${e.ml}</text>`;
        lastLabelX = cx;
      }
    });
    // שאר האירועים בשורה מתחת לציר
    const rowY = T + ph + 38;
    const others = st.list.filter((e) => e.type !== "feed" && e.type !== "solid");
    let lastX = -99, lane = 0;
    others.forEach((e) => {
      const cx = x(minutesOfDay(e.at));
      lane = Math.abs(cx - lastX) < 14 ? (lane + 1) % 2 : 0;
      lastX = cx;
      s += `<text class="emoji-s hit" x="${cx}" y="${rowY - lane * 13}" text-anchor="middle" data-tip="${esc(`${e.at.slice(11, 16)} · ${eventTitle(e)}${e.by ? " · " + e.by : ""}`)}">${eventEmoji(e)}</text>`;
    });
    // אוכל מוצק: שורה משלו, כדי שלא יתערבב עם שאר הסמלים
    st.list.filter((e) => e.type === "solid").forEach((e) => {
      s += `<text class="emoji-solid hit" x="${x(minutesOfDay(e.at))}" y="${rowY + 22}" text-anchor="middle" data-tip="${esc(`${e.at.slice(11, 16)} · ${eventTitle(e)}${e.by ? " · " + e.by : ""}`)}">🥣</text>`;
    });
    if (state.day === todayStr()) {
      const n = new Date();
      const nx = x(n.getHours() * 60 + n.getMinutes());
      s += `<line class="now" x1="${nx}" x2="${nx}" y1="${T - 6}" y2="${T + ph}"/><text class="axis now-t" x="${nx}" y="${T - 8}" text-anchor="middle">עכשיו</text>`;
    }
    if (!st.list.length) s += `<text class="axis" x="${L + pw / 2}" y="${T + ph / 2}" text-anchor="middle">אין נתונים</text>`;
    return s + "</svg>";
  }

  function renderCharts() {
    const today = todayStr();
    const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
    const stats = days.map(dayStats);
    const rec = currentRec();
    $("#weekChart").innerHTML = weekChartSvg(days, stats, rec);
    renderLegend($("#weekLegend"));

    // טבלה: חיתולים ופליטות
    let t = `<table class="tbl"><thead><tr><th></th>${days.map((d) => `<th class="${d === today ? "is-today" : ""}">${DAY_SHORT[strToDate(d).getDay()]}<br><small>${strToDate(d).getDate()}/${strToDate(d).getMonth() + 1}</small></th>`).join("")}</tr></thead><tbody>`;
    const rows = [["🍼 האכלות", "feeds"], ["🥣 מוצקים", "solid"], ["💧 פיפי", "pee"], ["💩 קקי", "poop"], ["😮‍💨 גרעפס", "burp"], ["🤮 פליטות", "spit"]];
    rows.forEach(([label, k]) => {
      t += `<tr><th>${label}</th>${stats.map((s) => { const v = k === "feeds" ? s.feeds.length : s[k]; return `<td class="${v ? "" : "zero"}">${v}</td>`; }).join("")}</tr>`;
    });
    $("#weekTable").innerHTML = t + "</tbody></table>";

    // מי עדכן
    const counts = new Map();
    stats.forEach((s) => s.list.forEach((e) => { const k = e.by || "לא ידוע"; counts.set(k, (counts.get(k) || 0) + 1); }));
    const items = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const max = items.length ? items[0][1] : 1;
    $("#parentShare").innerHTML = items.length ? items.map(([n, c]) => `
      <div class="share-row"><div class="share-name">${parentChip(n)}</div>
        <div class="share-bar"><div class="share-fill p${parentSlot(n)}" style="width:${(c / max) * 100}%"></div></div>
        <div class="share-n">${c}</div></div>`).join("") : `<div class="empty small">עוד אין עדכונים השבוע</div>`;
  }

  function weekChartSvg(days, stats, rec) {
    const W = chartWidth("#weekChart"), H = 254, L = 8, R = 40, T = 22, B = 40;
    const pw = W - L - R, ph = H - T - B;
    const maxMl = Math.max(300, ...(rec ? [rec.daily[1]] : []), ...stats.map((s) => s.ml)) * 1.12;
    const step = maxMl > 1000 ? 250 : maxMl > 500 ? 200 : 100;
    const y = (ml) => T + ph - (ml / maxMl) * ph;
    const slotW = pw / days.length, bw = Math.min(44, slotW * 0.55);
    let s = `<svg viewBox="0 0 ${W} ${H}" class="svg" role="img" aria-label="כמות האכלה יומית בשבוע האחרון">`;
    for (let v = step; v < maxMl; v += step) {
      s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${W - R + 6}" y="${y(v) + 4}" text-anchor="start">${v}</text>`;
    }
    if (rec) {
      s += `<rect class="band" x="${L}" width="${pw}" y="${y(rec.daily[1])}" height="${y(rec.daily[0]) - y(rec.daily[1])}"/>
        <line class="goal-line" x1="${L}" x2="${W - R}" y1="${y(rec.daily[0])}" y2="${y(rec.daily[0])}"/>`;
    }
    s += `<line class="base" x1="${L}" x2="${W - R}" y1="${T + ph}" y2="${T + ph}"/>`;
    const today = todayStr();
    days.forEach((d, i) => {
      const cx = W - R - slotW * (i + 0.5);
      const st = stats[i];
      let acc = 0;
      const bottles = st.feeds.filter((e) => e.ml > 0);
      s += `<g class="wday" data-day="${d}"><rect x="${cx - slotW / 2}" y="${T}" width="${slotW}" height="${ph + B}" fill="transparent"/>`;
      bottles.forEach((e, j) => {
        const y0 = y(acc), y1 = y(acc + e.ml);
        acc += e.ml;
        const gap = j < bottles.length - 1 ? 2 : 0;
        const h = Math.max(1, y0 - y1 - gap);
        const isTop = j === bottles.length - 1;
        const tip = `${prettyDay(d)} ${e.at.slice(11, 16)} · ${e.ml} מ״ל${e.by ? " · " + e.by : ""}`;
        s += isTop
          ? `<path class="bar p${parentSlot(e.by)} hit" data-tip="${esc(tip)}" d="M${cx - bw / 2},${y1 + h} V${y1 + Math.min(4, h)} q0,-${Math.min(4, h)} 4,-${Math.min(4, h)} h${bw - 8} q4,0 4,${Math.min(4, h)} V${y1 + h} Z"/>`
          : `<rect class="bar p${parentSlot(e.by)} hit" data-tip="${esc(tip)}" x="${cx - bw / 2}" y="${y1 + gap}" width="${bw}" height="${h}"/>`;
      });
      if (st.ml) s += `<text class="val" x="${cx}" y="${y(st.ml) - 6}" text-anchor="middle">${st.ml}</text>`;
      const dd = strToDate(d);
      s += `<text class="axis ${d === today ? "today-t" : ""}" x="${cx}" y="${T + ph + 16}" text-anchor="middle">${DAY_SHORT[dd.getDay()]}</text>`;
      s += `<text class="axis small-t" x="${cx}" y="${T + ph + 30}" text-anchor="middle">${dd.getDate()}/${dd.getMonth() + 1}</text></g>`;
    });
    return s + "</svg>";
  }

  function renderGrowth() {
    const p = state.data.profile;
    const days = ageDays();
    const w = latestCheckup("weight"), h = latestCheckup("height"), hd = latestCheckup("head");
    const tile = (label, val, unit, c) => `<div class="tile"><div class="tile-l">${label}</div><div class="tile-v">${val != null ? val : "—"}<small>${val != null ? " " + unit : ""}</small></div><div class="tile-d">${c ? shortDate(c.date) : ""}</div></div>`;
    $("#profileCard").innerHTML = `
      <div class="profile-head"><div class="avatar">👶</div><div><div class="p-name">${esc(p.name || "")}</div>
      <div class="muted">${p.birthDate ? `${ageText(days)} · נולד ב-${shortDate(p.birthDate)}` : `לא הוגדר תאריך לידה${state.token ? " (⚙️)" : ""}`}</div></div></div>
      <div class="tiles">${tile("משקל אחרון", w ? w.weight : null, "ק״ג", w)}${tile("גובה", h ? h.height : null, "ס״מ", h)}${tile("היקף ראש", hd ? hd.head : null, "ס״מ", hd)}</div>`;

    // מילוי שדות ההמלצה (רק אם המשתמש לא שינה אותם בעצמו)
    const ageIn = $("#recAge"), wIn = $("#recWeight");
    if (!ageIn.dataset.touched) ageIn.value = days != null && days >= 0 ? Math.round((days / 7) * 2) / 2 : "";
    if (!wIn.dataset.touched) wIn.value = w ? w.weight : "";
    renderRec();

    $("#growthChart").innerHTML = growthChartSvg(state.metric);

    const list = state.data.checkups.slice().reverse();
    $("#checkupList").innerHTML = list.length ? list.map((c) => `
      <article class="checkup ${state.token ? "editable" : ""}" data-id="${esc(c.id)}">
        <div class="c-date">${shortDate(c.date)}</div>
        <div class="c-vals">${c.weight ? `<span>⚖️ ${c.weight} ק״ג</span>` : ""}${c.height ? `<span>📏 ${c.height} ס״מ</span>` : ""}${c.head ? `<span>🟠 ${c.head} ס״מ</span>` : ""}</div>
        ${c.note ? `<div class="e-note">📝 ${esc(c.note)}</div>` : ""}
        ${c.by ? `<div class="c-by">${parentChip(c.by)}</div>` : ""}
      </article>`).join("") : `<div class="empty small">עוד לא נרשמו בדיקות</div>`;
  }

  function renderRec() {
    const weeks = parseFloat($("#recAge").value);
    const weight = parseFloat($("#recWeight").value);
    const box = $("#recResult");
    if (!(weeks >= 0)) { box.innerHTML = `<p class="muted">הכניסו גיל (ומשקל אם יש) כדי לקבל המלצה.</p>`; return; }
    const r = recommend(Math.round(weeks * 7), weight > 0 ? weight : null);
    box.innerHTML = `
      <div class="tiles rec">
        <div class="tile"><div class="tile-l">בכל האכלה</div><div class="tile-v">${rng(r.perFeed[0], r.perFeed[1])}<small> מ״ל</small></div></div>
        <div class="tile"><div class="tile-l">פעמים ביממה</div><div class="tile-v">${rng(r.feeds[0], r.feeds[2])}</div></div>
        <div class="tile"><div class="tile-l">סה״כ ביממה</div><div class="tile-v">${rng(r.daily[0], r.daily[1])}<small> מ״ל</small></div></div>
        <div class="tile"><div class="tile-l">בערך כל</div><div class="tile-v">${r.intervalHours}<small> שעות</small></div></div>
      </div>
      ${r.weightGuessed ? `<p class="muted small">⚠️ לא הוכנס משקל, אז החישוב לפי משקל משוער (${r.weightUsed} ק״ג).</p>` : ""}
      <ul class="muted small">${r.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>
      <p class="disclaimer">זו הערכה כללית לתמ״ל או חלב שאוב בבקבוק. כל תינוק שונה, וההמלצה של טיפת חלב או רופא/ת הילדים קודמת תמיד.</p>`;
  }

  function growthChartSvg(metric) {
    const unit = metric === "weight" ? "ק״ג" : "ס״מ";
    const pts = state.data.checkups.filter((c) => c[metric] > 0).map((c) => ({ d: strToDate(c.date).getTime(), v: Number(c[metric]), c }));
    if (!pts.length) return `<div class="empty small">עוד אין מדידות. הוסיפו בדיקה מטיפת חלב 👇</div>`;
    const W = chartWidth("#growthChart"), H = 220, L = 24, R = 44, T = 20, B = 30;
    const pw = W - L - R, ph = H - T - B;
    const birth = state.data.profile.birthDate ? strToDate(state.data.profile.birthDate).getTime() : null;
    let d0 = Math.min(...pts.map((p) => p.d)), d1 = Math.max(...pts.map((p) => p.d));
    if (birth && birth < d0) d0 = birth;
    if (d1 - d0 < 14 * 86400000) d1 = d0 + 14 * 86400000;
    let v0 = Math.min(...pts.map((p) => p.v)), v1 = Math.max(...pts.map((p) => p.v));
    const padV = Math.max((v1 - v0) * 0.2, metric === "weight" ? 0.5 : 2);
    v0 = Math.max(0, v0 - padV); v1 += padV;
    const x = (d) => W - R - ((d - d0) / (d1 - d0)) * pw;
    const y = (v) => T + ph - ((v - v0) / (v1 - v0)) * ph;
    const step = niceStep((v1 - v0) / 4);
    let s = `<svg viewBox="0 0 ${W} ${H}" class="svg" role="img" aria-label="גרף ${unit}">`;
    for (let v = Math.ceil(v0 / step) * step; v <= v1; v += step) {
      s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${W - R + 6}" y="${y(v) + 4}" text-anchor="start">${+v.toFixed(2)}</text>`;
    }
    s += `<line class="base" x1="${L}" x2="${W - R}" y1="${T + ph}" y2="${T + ph}"/>`;
    // תוויות תאריך: התחלה וסוף
    [d0, d1].forEach((d, i) => { const dt = new Date(d); s += `<text class="axis" x="${x(d)}" y="${T + ph + 18}" text-anchor="${i ? "start" : "end"}">${dt.getDate()}/${dt.getMonth() + 1}</text>`; });
    if (pts.length > 1) s += `<polyline class="line" points="${pts.map((p) => `${x(p.d)},${y(p.v)}`).join(" ")}"/>`;
    pts.forEach((p, i) => {
      const last = i === pts.length - 1;
      s += `<g class="hit" data-tip="${esc(`${shortDate(p.c.date)} · ${p.v} ${unit}`)}"><circle cx="${x(p.d)}" cy="${y(p.v)}" r="14" fill="transparent"/><circle class="dot" cx="${x(p.d)}" cy="${y(p.v)}" r="5"/></g>`;
      if (last) s += `<text class="val" x="${x(p.d)}" y="${y(p.v) - 12}" text-anchor="start">${p.v} ${unit}</text>`;
    });
    return s + "</svg>";
  }
  // רוחב הגרף בפיקסלים אמיתיים, כדי שהטקסט יישאר קריא בנייד
  function chartWidth(sel) {
    const el = $(sel);
    const w = el && el.clientWidth;
    return Math.max(280, w || Math.min(720, window.innerWidth) - 64);
  }
  function niceStep(raw) {
    const p = Math.pow(10, Math.floor(Math.log10(raw || 1)));
    const n = raw / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
  }

  // ---------- הסיכום השבועי: 7 ימים אחורה מרגע הפתיחה ----------
  const HOUR_MS = 3600000, DAY_MS = 24 * HOUR_MS;
  const PART_OF_DAY = [["בלילה", 0, 6], ["בבוקר", 6, 12], ["בצהריים", 12, 18], ["בערב", 18, 24]];
  const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const dm = (d) => `${d.getDate()}/${d.getMonth() + 1}`;
  const hoursText = (ms) => duration(Math.round(ms / 60000));
  // מעוגל לרבע שעה, לטקסט כמו "בערך כל 3 שעות"
  function aboutHours(ms) {
    const m = Math.round(ms / 60000 / 15) * 15;
    if (m % 60) return duration(m);
    return m === 60 ? "שעה" : m === 120 ? "שעתיים" : `${m / 60} שעות`;
  }
  const span = (a, b) => `\u2066${a}–${b}\u2069`;
  function median(arr) {
    if (!arr.length) return null;
    const a = arr.slice().sort((x, y) => x - y), m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }
  function mostCommon(arr) {
    const c = new Map();
    arr.forEach((v) => c.set(v, (c.get(v) || 0) + 1));
    let best = null, n = 0;
    c.forEach((k, v) => { if (k > n) { best = v; n = k; } });
    return best;
  }
  function partOfDay(d) { const h = d.getHours(); return PART_OF_DAY.find(([, a, b]) => h >= a && h < b)[0]; }
  function hebList(items) { return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} ו${items[items.length - 1]}`; }

  // זוגות של "נרדם" ← "התעורר". אם נרשם "נרדם" פעמיים ברצף, סופרים מהאחרון.
  // שינה של יותר מ-14 שעות כנראה נשכח בה "התעורר", אז לא סופרים אותה.
  function sleepSessions(end) {
    const out = [];
    let from = null;
    state.data.events.forEach((e) => {
      if (e.type !== "sleep") return;
      const t = atToDate(e.at);
      if (t > end) return;
      if (e.state === "awake") {
        if (from && t - from > 0 && t - from <= 14 * HOUR_MS) out.push({ s: from, e: t });
        from = null;
      } else from = t;
    });
    if (from && end - from <= 14 * HOUR_MS) out.push({ s: from, e: end, ongoing: true });
    return out;
  }

  function weekSummary() {
    const end = new Date();
    const start = new Date(end.getTime() - 7 * DAY_MS);
    const inWin = (e) => { const t = atToDate(e.at); return t >= start && t <= end; };
    const list = state.data.events.filter(inWin);
    const feeds = list.filter((e) => e.type === "feed");
    const bottles = feeds.filter((e) => e.method !== "breast" && e.ml > 0);
    const totalMl = bottles.reduce((s, e) => s + Number(e.ml), 0);
    const gaps = [];
    for (let i = 1; i < feeds.length; i++) {
      const g = atToDate(feeds[i].at) - atToDate(feeds[i - 1].at);
      if (g > 0 && g < 12 * HOUR_MS) gaps.push(g);
    }
    // ימים שכולם בתוך השבוע: בלי היום (עוד לא נגמר) ובלי היום שבו התחילו לרשום
    const fullDays = [];
    const firstDay = state.data.events.length ? state.data.events[0].at.slice(0, 10) : todayStr();
    const from = addDays(dateToStr(start) > firstDay ? dateToStr(start) : firstDay, 1);
    for (let d = from; d < todayStr(); d = addDays(d, 1)) {
      const st = dayStats(d);
      if (st.feeds.length) fullDays.push({ day: d, ml: st.ml, feeds: st.feeds.length });
    }
    const sleeps = sleepSessions(end)
      .map((x) => ({ ...x, s: x.s < start ? start : x.s }))
      .filter((x) => x.e > start && x.e - x.s > 0);
    const sleepMs = sleeps.reduce((s, x) => s + (x.e - x.s), 0);
    const longest = sleeps.reduce((b, x) => (!b || x.e - x.s > b.e - b.s ? x : b), null);
    // באיזה חלק של היום הוא ישן הכי הרבה (לפי דקות שינה)
    const sleepByPart = new Map(PART_OF_DAY.map(([n]) => [n, 0]));
    sleeps.forEach((x) => {
      for (let t = x.s.getTime(); t < x.e.getTime(); t += 15 * 60000) {
        const n = partOfDay(new Date(t));
        sleepByPart.set(n, sleepByPart.get(n) + 15);
      }
    });
    const diapers = list.filter((e) => e.type === "diaper");
    const poops = diapers.filter((e) => e.poop);
    const meds = new Map();
    list.filter((e) => e.type === "med").forEach((e) => {
      const k = (e.what || "תרופה / ויטמין").trim();
      if (!meds.has(k)) meds.set(k, new Set());
      meds.get(k).add(e.at.slice(0, 10));
    });
    return {
      start, end, list, feeds, bottles, totalMl, gaps, fullDays, sleeps, sleepMs, longest, sleepByPart,
      diapers, pee: diapers.filter((e) => e.pee).length, poop: poops.length,
      poopParts: poops.map((e) => partOfDay(atToDate(e.at))),
      meds,
      milk: {
        formula: feeds.filter((e) => e.method !== "breast" && e.milk === "formula").length,
        breastmilk: feeds.filter((e) => e.method !== "breast" && e.milk === "breastmilk").length,
        breast: feeds.filter((e) => e.method === "breast").length
      }
    };
  }

  function renderSummary() {
    const S = weekSummary();
    const rec = currentRec();
    const name = state.data.profile.name || "התינוק";
    // אם התחילו לרשום רק באמצע השבוע, הממוצע הוא לפי הזמן שנרשם ולא לפי 7 ימים
    const firstAt = S.list.length ? atToDate(state.data.events[0].at) : S.start;
    const days = Math.max(1, (S.end - Math.max(S.start, firstAt)) / DAY_MS);
    $("#sumRange").textContent = `מ-${dm(S.start)} בשעה ${hm(S.start)} ועד עכשיו (${dm(S.end)}, ${hm(S.end)})`;

    if (!S.list.length) {
      $("#sumLead").textContent = `בשבוע האחרון לא נרשם כלום על ${name}.`;
      ["#sumFeed", "#sumSleep", "#sumDiaper"].forEach((s) => { $(s).innerHTML = `<div class="empty small">אין נתונים</div>`; });
      $("#sumTimeline").innerHTML = "";
      $("#sumMedCard").classList.add("hidden");
      $("#sumNote").textContent = "";
      return;
    }

    // ---- אכילה ----
    const typicalMl = mostCommon(S.bottles.map((e) => Math.round(e.ml / 10) * 10));
    const gapMed = median(S.gaps);
    const perDayMl = Math.round(S.totalMl / days);
    const perDayFeeds = Math.round((S.feeds.length / days) * 10) / 10;
    const milkParts = [];
    if (S.milk.formula) milkParts.push(`${S.milk.formula} תמ״ל`);
    if (S.milk.breastmilk) milkParts.push(`${S.milk.breastmilk} חלב אם בבקבוק`);
    if (S.milk.breast) milkParts.push(`${S.milk.breast} הנקות`);
    const onlyOne = milkParts.length === 1 && S.feeds.length > 1;
    const milkText = !milkParts.length ? "" : onlyOne
      ? (S.milk.formula ? "כולן תמ״ל" : S.milk.breastmilk ? "כולן חלב אם בבקבוק" : "כולן הנקה")
      : hebList(milkParts);
    const mls = S.fullDays.map((d) => d.ml);
    const lo = mls.length ? Math.min(...mls) : null, hi = mls.length ? Math.max(...mls) : null;

    const lead = [`${S.feeds.length} האכלות${milkText ? ` (${milkText})` : ""}`];
    if (typicalMl) lead.push(`לרוב ${typicalMl} מ״ל`);
    if (gapMed) lead.push(`בערך כל ${aboutHours(gapMed)}`);
    let leadText = `ב-7 הימים האחרונים ${name} אכל ${lead.join(", ")}.`;
    if (mls.length > 1) leadText += ` בימים המלאים הוא שתה בין ${rng(lo, hi)} מ״ל ביום.`;
    if (S.sleepMs) leadText += ` נרשמו ${hoursText(S.sleepMs / days)} שינה ביום בממוצע.`;
    if (S.diapers.length) leadText += ` ${S.pee} פיפי ו-${S.poop} קקי.`;
    const solids = S.list.filter((e) => e.type === "solid");
    if (solids.length) leadText += ` אוכל מוצק: ${solids.length === 1 ? "ארוחה אחת" : `${solids.length} ארוחות`} (${[...new Set(solids.flatMap(foodsOf))].join(", ")}).`;
    $("#sumLead").textContent = leadText;

    const tile = (l, v, u, d) => `<div class="tile"><div class="tile-l">${l}</div><div class="tile-v">${v}${u ? `<small> ${u}</small>` : ""}</div>${d ? `<div class="tile-d">${d}</div>` : ""}</div>`;
    let f = `<div class="tiles sum-tiles">
      ${tile("האכלות", S.feeds.length, "", `${perDayFeeds} ביום בממוצע`)}
      ${tile("סה״כ", S.totalMl, "מ״ל", `${perDayMl} מ״ל ביום בממוצע`)}
      ${tile("כמות רגילה", typicalMl || "—", typicalMl ? "מ״ל" : "", "בהאכלה אחת")}
      ${tile("זמן בין האכלות", gapMed ? aboutHours(gapMed) : "—", "", "בדרך כלל")}
    </div>`;
    if (mls.length) {
      const maxMl = Math.max(...mls, rec ? rec.daily[1] : 0) * 1.08;
      f += `<h3 class="sum-sub">כמה שתה בכל יום מלא</h3><div class="sum-bars">` + S.fullDays.map((d) => {
        const dd = strToDate(d.day);
        return `<div class="sb-row" data-day="${d.day}"><span class="sb-day">${DAY_SHORT[dd.getDay()]} ${dm(dd)}</span>
          <span class="sb-track">${rec ? `<i class="sb-band" style="inset-inline-start:${(rec.daily[0] / maxMl) * 100}%;width:${((rec.daily[1] - rec.daily[0]) / maxMl) * 100}%"></i>` : ""}
          <i class="sb-fill" style="width:${(d.ml / maxMl) * 100}%"></i></span><span class="sb-val">${d.ml} מ״ל · ${d.feeds} האכלות</span></div>`;
      }).join("") + `</div>`;
      if (rec) {
        const avgFull = Math.round(mls.reduce((a, b) => a + b, 0) / mls.length);
        const verdict = avgFull < rec.daily[0] ? "קצת פחות מההמלצה" : avgFull > rec.daily[1] ? "קצת יותר מההמלצה" : "בתוך הטווח המומלץ";
        f += `<p class="muted small">בממוצע ${avgFull} מ״ל ביום מלא, ${verdict} (${rng(rec.daily[0], rec.daily[1])} מ״ל, האזור הירוק). ההמלצה כללית, וטיפת חלב קודמת.</p>`;
      }
    }
    $("#sumFeed").innerHTML = f;

    // ---- ציר זמן ----
    $("#sumTimeline").innerHTML = timelineSvg(S);

    // ---- שינה ----
    if (S.sleeps.length) {
      const parts = [...S.sleepByPart.entries()].sort((a, b) => b[1] - a[1]);
      const night = S.sleeps.filter((x) => x.s.getHours() >= 18 || x.s.getHours() < 6);
      const nightLong = night.filter((x) => x.e - x.s >= 2 * HOUR_MS);
      const bedtime = median(nightLong.map((x) => { const m = x.s.getHours() * 60 + x.s.getMinutes(); return m < 12 * 60 ? m + 1440 : m; }));
      let sl = `<div class="tiles sum-tiles">
        ${tile("שינה ביום", hoursText(S.sleepMs / days), "", "בממוצע, לפי מה שנרשם")}
        ${tile("פעמים שנרדם", S.sleeps.length, "", `${Math.round((S.sleeps.length / days) * 10) / 10} ביום`)}
        ${tile("הכי ארוכה", hoursText(S.longest.e - S.longest.s), "", `${dm(S.longest.s)}, ${span(hm(S.longest.s), hm(S.longest.e))}`)}
        ${tile("ישן בעיקר", parts[0][0], "", `${hoursText((parts[0][1] * 60000) / days)} ביום`)}
      </div>`;
      if (bedtime != null) {
        const b = Math.round(bedtime) % 1440;
        sl += `<p class="muted small">בלילות הוא נרדם לשינה ארוכה בדרך כלל בסביבות ${pad(Math.floor(b / 60))}:${pad(b % 60)}.</p>`;
      }
      sl += `<p class="muted small">הסיכום מבוסס על "נרדם" ו"התעורר" שנרשמו. שינה שלא נרשם לה "התעורר" לא נספרת.</p>`;
      $("#sumSleep").innerHTML = sl;
    } else {
      $("#sumSleep").innerHTML = `<div class="empty small">לא נרשמה שינה השבוע. כדי לראות מתי הוא ישן, לוחצים על 😴 נרדם ו-☀️ התעורר ביומן.</div>`;
    }

    // ---- חיתולים ----
    if (S.diapers.length) {
      const pp = mostCommon(S.poopParts);
      let dp = `<div class="tiles sum-tiles">
        ${tile("💧 פיפי", S.pee, "", `${Math.round((S.pee / days) * 10) / 10} ביום`)}
        ${tile("💩 קקי", S.poop, "", `${Math.round((S.poop / days) * 10) / 10} ביום`)}
        ${tile("חיתולים", S.diapers.length, "", `${Math.round((S.diapers.length / days) * 10) / 10} ביום`)}
        ${tile("קקי בדרך כלל", pp || "—", "", pp ? "לפי השעות שנרשמו" : "")}
      </div>`;
      const dCounts = PART_OF_DAY.map(([n]) => [n, S.diapers.filter((e) => partOfDay(atToDate(e.at)) === n).length]);
      dp += `<p class="muted small">לפי שעות: ${dCounts.map(([n, c]) => `${n} ${c}`).join(" · ")}</p>`;
      $("#sumDiaper").innerHTML = dp;
    } else {
      $("#sumDiaper").innerHTML = `<div class="empty small">לא נרשמו חיתולים השבוע</div>`;
    }

    // ---- ויטמינים ----
    $("#sumMedCard").classList.toggle("hidden", !S.meds.size);
    if (S.meds.size) {
      const today = todayStr();
      $("#sumMed").innerHTML = [...S.meds.entries()].map(([k, set]) => {
        const ds = [...set].sort();
        const todayText = /ויטמין/.test(k) ? (set.has(today) ? " · היום כבר קיבל ✔️" : " · <b>היום עוד לא</b>") : "";
        return `<div class="sum-med"><b><bdi>${esc(k)}</bdi></b> · ניתן ב-${ds.length} ימים: ${ds.map((d) => dm(strToDate(d))).join(", ")}${todayText}</div>`;
      }).join("");
    }

    // ---- מה חסר ----
    const missing = [];
    if (!state.data.profile.birthDate) missing.push("תאריך לידה");
    if (!latestCheckup("weight")) missing.push("משקל");
    $("#sumNote").textContent = missing.length
      ? `כדי להשוות את הכמויות להמלצה, חסרים ${hebList(missing)} (${missing[0] === "תאריך לידה" ? "⚙️ הגדרות" : "טיפת חלב"}).`
      : "";
  }

  // ציר זמן: שורה לכל יום, משמאל לימין הפוך (00:00 בצד ימין) כמו ביומן
  function timelineSvg(S) {
    const W = chartWidth("#sumTimeline"), Lw = 56, R = 6, T = 22, RH = 34;
    const pw = W - Lw - R;
    const days = [];
    for (let d = dateToStr(S.start); d <= todayStr(); d = addDays(d, 1)) days.push(d);
    days.reverse(); // היום למעלה
    const H = T + days.length * RH + 4;
    const x = (min) => W - Lw - (min / 1440) * pw;
    let s = `<svg viewBox="0 0 ${W} ${H}" class="svg tl" role="img" aria-label="שינה, האכלות וחיתולים בכל יום">`;
    for (let h = 0; h <= 24; h += 6) {
      s += `<text class="axis" x="${x(h * 60)}" y="${T - 8}" text-anchor="middle">${pad(h % 24)}:00</text>`;
      s += `<line class="grid" x1="${x(h * 60)}" x2="${x(h * 60)}" y1="${T - 2}" y2="${H - 4}"/>`;
    }
    const today = todayStr();
    days.forEach((d, i) => {
      const y0 = T + i * RH;
      const dayStart = strToDate(d).getTime(), dayEnd = dayStart + DAY_MS;
      const dd = strToDate(d);
      s += `<g class="wday" data-day="${d}">`;
      s += `<rect class="tl-row" x="${W - Lw - pw}" y="${y0 + 3}" width="${pw}" height="${RH - 6}" rx="6"/>`;
      // חלקים מחוץ לשבוע (לפני ההתחלה, אחרי עכשיו)
      const winS = Math.max(dayStart, S.start.getTime()), winE = Math.min(dayEnd, S.end.getTime());
      if (winS > dayStart) s += `<rect class="tl-out" x="${x((winS - dayStart) / 60000)}" y="${y0 + 3}" width="${x(0) - x((winS - dayStart) / 60000)}" height="${RH - 6}"/>`;
      if (winE < dayEnd) s += `<rect class="tl-out" x="${x(1440)}" y="${y0 + 3}" width="${x((winE - dayStart) / 60000) - x(1440)}" height="${RH - 6}"/>`;
      S.sleeps.forEach((z) => {
        const a = Math.max(z.s.getTime(), dayStart), b = Math.min(z.e.getTime(), dayEnd);
        if (b <= a) return;
        const xa = x((a - dayStart) / 60000), xb = x((b - dayStart) / 60000);
        s += `<rect class="tl-sleep hit" x="${xb}" y="${y0 + 6}" width="${Math.max(1.5, xa - xb)}" height="${RH - 16}" rx="3" data-tip="${esc(`😴 ${z.ongoing ? `מ-${hm(z.s)} ועד עכשיו` : span(hm(z.s), hm(z.e))} · ${hoursText(z.e - z.s)}`)}"/>`;
      });
      S.list.forEach((e) => {
        if (e.at.slice(0, 10) !== d) return;
        const cx = x(minutesOfDay(e.at));
        if (e.type === "feed") s += `<circle class="tl-feed hit" cx="${cx}" cy="${y0 + RH / 2 - 2}" r="4" data-tip="${esc(`🍼 ${e.at.slice(11, 16)} · ${eventTitle(e)}`)}"/>`;
        if (e.type === "solid") s += `<rect class="tl-solid hit" x="${cx - 4}" y="${y0 + RH / 2 - 6}" width="8" height="8" rx="1.5" data-tip="${esc(`🥣 ${e.at.slice(11, 16)} · ${eventTitle(e)}`)}"/>`;
        if (e.type === "diaper") s += `<circle class="${e.poop ? "tl-poop" : "tl-pee"} hit" cx="${cx}" cy="${y0 + RH - 5}" r="2.6" data-tip="${esc(`${eventEmoji(e)} ${e.at.slice(11, 16)} · ${eventTitle(e)}`)}"/>`;
      });
      s += `<text class="axis ${d === today ? "today-t" : ""}" x="${W - Lw + 8}" y="${y0 + RH / 2 + 4}" text-anchor="start">${DAY_SHORT[dd.getDay()]} ${dm(dd)}</text></g>`;
    });
    return s + "</svg>";
  }

  // ---------- אוכל מוצק ואלרגנים ----------
  // הזיהוי לפי מילים הוא רק הצעה: בטופס אפשר לסמן ולבטל, ונשמר מה שההורה בחר.
  const ALLERGENS = {
    milk: { emoji: "🥛", label: "חלב", re: /חלב(?!ון|ה)(?!\s*(אם|סויה|שקדים|אורז|שיבולת|קוקוס))|יוגורט|גבינ|קוטג|חמאה|שמנת/ },
    egg: { emoji: "🥚", label: "ביצה", re: /ביצ|חבית|חלמון/ },
    peanut: { emoji: "🥜", label: "בוטנים", re: /בוטנ|במבה/ },
    nuts: { emoji: "🌰", label: "אגוזים", re: /אגוז(?!\s*מוסקט)|שקד|קשיו|פיסטוק|פקאן/ },
    sesame: { emoji: "🫘", label: "שומשום", re: /טחינה|שומשום|חלבה|חלווה/ },
    wheat: { emoji: "🌾", label: "חיטה", re: /חיטה|לחם|לחמני|פסטה|קוסקוס|סולת|פתיתים|בורגול|פיתה|ביסקוויט|אטריות|(^|\s)חלה(\s|$)/ },
    soy: { emoji: "🌱", label: "סויה", re: /סויה|טופו|אדממה/ },
    fish: { emoji: "🐟", label: "דגים", re: /(^|\s)דג(ים)?(\s|$)|סלמון|טונה|אמנון|בקלה|דניס|לברק/ }
  };
  const AMOUNTS = { taste: "טעימה", little: "קצת", most: "רוב המנה", all: "הכול" };
  const FIRST_FOODS = ["בטטה", "גזר", "קישוא", "דלעת", "בננה", "תפוח", "אגס", "אבוקדו", "עוף", "ביצה", "טחינה", "במבה"];
  const EMERGENCY = "קושי בנשימה, נפיחות בפנים או בשפתיים, חיוורון, אפאטיות או הקאות חוזרות: מתקשרים מיד ל-101.";

  function splitFoods(s) {
    const seen = new Set();
    return String(s || "").split(/[,،\n]+/).map((x) => x.trim().replace(/\s+/g, " ")).filter((x) => x && !seen.has(x) && seen.add(x));
  }
  function detectAllergens(foods) {
    return Object.keys(ALLERGENS).filter((k) => foods.some((x) => ALLERGENS[k].re.test(x)));
  }
  function solidEvents() { return state.data.events.filter((e) => e.type === "solid"); }
  function foodsOf(e) { return Array.isArray(e.foods) ? e.foods : []; }
  function allergensOf(e) { return (Array.isArray(e.allergens) ? e.allergens : []).filter((k) => ALLERGENS[k]); }
  function foodStats() {
    const map = new Map();
    solidEvents().forEach((e) => foodsOf(e).forEach((name) => {
      const x = map.get(name) || { name, n: 0, first: e.at, last: e.at, bad: false };
      x.n++; x.last = e.at;
      if (e.reaction === "yes") x.bad = true;
      map.set(name, x);
    }));
    return [...map.values()];
  }

  // בחירות ידניות של אלרגנים בטופס גוברות על הזיהוי האוטומטי
  let allergenPicks = {};
  function refreshSolidForm() {
    const f = $("#eventForm");
    const foods = splitFoods(f.foods.value);
    $$("#foodChips button").forEach((b) => b.classList.toggle("on", foods.includes(b.dataset.food)));
    const auto = detectAllergens(foods);
    $$(".pills[data-name='allergens'] button").forEach((b) => {
      const k = b.dataset.value;
      b.classList.toggle("on", k in allergenPicks ? allergenPicks[k] : auto.includes(k));
    });
    const picked = getMulti("allergens");
    const warn = [];
    const days = ageDays();
    if (/דבש/.test(f.foods.value) && !(days >= 365)) warn.push("🍯 דבש אסור לתינוקות עד גיל שנה.");
    if (picked.includes("nuts") || picked.includes("peanut")) warn.push("🥜 רק טחון דק או ממרח מדולל. אגוזים ובוטנים שלמים הם סכנת חנק.");
    const before = solidEvents().filter((e) => e.id !== state.editing);
    const bad = picked.filter((k) => before.some((e) => e.reaction === "yes" && allergensOf(e).includes(k)));
    const badFoods = foods.filter((x) => before.some((e) => e.reaction === "yes" && foodsOf(e).includes(x)));
    if (bad.length || badFoods.length) warn.push(`⚠️ כבר נרשמה תגובה אחרי: ${[...new Set([...badFoods, ...bad.map((k) => ALLERGENS[k].label)])].join(", ")}. לא נותנים שוב לפני שמתייעצים עם רופא.`);
    const fresh = picked.filter((k) => !before.some((e) => allergensOf(e).includes(k)));
    if (fresh.length > 1) warn.push("💡 יש כאן כמה אלרגנים חדשים ביחד. עדיף אחד בכל פעם, כדי לדעת למה הגיב.");
    if (getPill("reaction") === "yes") warn.push(`🚑 ${EMERGENCY} כתבו בהערה מה ראיתם ומתי.`);
    $("#solidWarn").innerHTML = warn.map((w) => `<p>${esc(w)}</p>`).join("");
    $("#solidWarn").classList.toggle("hidden", !warn.length);
  }

  function fillSolidForm(ev) {
    const f = $("#eventForm");
    const known = foodStats().sort((a, b) => b.n - a.n).slice(0, 8).map((x) => x.name);
    $("#foodChips").innerHTML = [...new Set([...known, ...FIRST_FOODS])].slice(0, 14)
      .map((n) => `<button type="button" data-food="${esc(n)}">${esc(n)}</button>`).join("");
    $(".pills[data-name='allergens']").innerHTML = Object.entries(ALLERGENS)
      .map(([k, a]) => `<button type="button" data-value="${k}">${a.emoji} ${a.label}</button>`).join("");
    const solid = ev && ev.type === "solid" ? ev : null;
    f.foods.value = solid ? foodsOf(solid).join(", ") : "";
    allergenPicks = {};
    if (solid) {
      const saved = allergensOf(solid);
      new Set([...saved, ...detectAllergens(foodsOf(solid))]).forEach((k) => { allergenPicks[k] = saved.includes(k); });
    }
    setPill("amount", (solid && solid.amount) || "taste");
    setPill("reaction", (solid && solid.reaction) || "watch");
    refreshSolidForm();
  }

  function renderSolids() {
    const name = state.data.profile.name || "התינוק";
    const list = solidEvents();
    const days = ageDays();
    const stats = foodStats();
    $("#solidAdd").classList.toggle("hidden", !state.token);
    let lead;
    if (!list.length) {
      lead = `${name} עוד לא התחיל מוצקים. בדרך כלל מתחילים סביב גיל חצי שנה, אחרי התייעצות בטיפת חלב.`;
      if (days != null && days >= 0) lead += ` עכשיו הוא ${ageText(days)}.`;
    } else {
      const weekAgo = Date.now() - 7 * 86400000;
      const week = list.filter((e) => atToDate(e.at) >= weekAgo).length;
      lead = `${name} טעם ${stats.length === 1 ? "מאכל אחד" : `${stats.length} מאכלים`} ב-${list.length === 1 ? "ארוחה אחת" : `${list.length} ארוחות`}, מאז ${shortDate(list[0].at.slice(0, 10))}. בשבוע האחרון: ${week}.`;
    }
    $("#solidLead").textContent = lead;

    const bad = list.filter((e) => e.reaction === "yes");
    $("#solidBad").classList.toggle("hidden", !bad.length);
    $("#solidBad").innerHTML = bad.length ? `<h2>⚠️ נרשמה תגובה</h2>${bad.slice().reverse().map((e) => `
      <div class="solid-bad ${state.token ? "editable" : ""}" data-id="${esc(e.id)}"><b>${esc(foodsOf(e).join(", "))}</b> · ${shortDate(e.at.slice(0, 10))} ${e.at.slice(11, 16)}${e.note ? `<div class="e-note">📝 ${esc(e.note)}</div>` : ""}</div>`).join("")}
      <p class="small">לא נותנים שוב לפני שמתייעצים עם רופא. ${esc(EMERGENCY)}</p>` : "";

    $("#allergenGrid").innerHTML = Object.entries(ALLERGENS).map(([k, a]) => {
      const es = list.filter((e) => allergensOf(e).includes(k));
      const cls = es.some((e) => e.reaction === "yes") ? "bad" : es.some((e) => e.reaction === "ok") ? "ok" : es.length ? "watch" : "none";
      const text = { bad: "⚠️ הייתה תגובה", ok: "✅ בלי תגובה", watch: "👀 עוד לא סומן", none: "עוד לא ניסה" }[cls];
      const times = es.length ? `${es.length === 1 ? "פעם אחת" : `${es.length} פעמים`} · ${dm(atToDate(es[es.length - 1].at))}` : "";
      return `<div class="al-tile al-${cls}"><div class="al-name">${a.emoji} ${a.label}</div><div class="al-st">${text}</div><div class="tile-d">${times}</div></div>`;
    }).join("");

    $("#foodTable").innerHTML = stats.length ? `<table class="tbl"><thead><tr><th>מאכל</th><th>פעמים</th><th>ראשונה</th><th>אחרונה</th></tr></thead><tbody>${
      stats.sort((a, b) => b.last.localeCompare(a.last)).map((x) => `<tr><th class="food-name">${x.bad ? "⚠️ " : ""}${esc(x.name)}</th><td>${x.n}</td><td>${dm(atToDate(x.first))}</td><td>${dm(atToDate(x.last))}</td></tr>`).join("")
    }</tbody></table>` : `<div class="empty small">כאן יופיע כל מאכל שהוא טעם</div>`;

    $("#solidMeals").innerHTML = list.length ? list.slice(-20).reverse().map((e) => `
      <article class="checkup solid-meal ${state.token ? "editable" : ""}" data-id="${esc(e.id)}">
        <div class="c-date">${prettyDay(e.at.slice(0, 10))} · ${e.at.slice(11, 16)}</div>
        <div>${esc(foodsOf(e).join(", "))}</div>
        <div class="c-by">${solidDetails(e)} ${parentChip(e.by)}</div>
        ${e.note ? `<div class="e-note">📝 ${esc(e.note)}</div>` : ""}
      </article>`).join("") : `<div class="empty small">עוד לא נרשמו ארוחות מוצקים</div>`;
  }
  function solidDetails(e) {
    const r = { ok: "✅ בלי תגובה", yes: "⚠️ הייתה תגובה" }[e.reaction] || "👀 עוד לא סומן";
    return `<span class="e-note">${[AMOUNTS[e.amount], ...allergensOf(e).map((k) => `${ALLERGENS[k].emoji} ${ALLERGENS[k].label}`), r].filter(Boolean).join(" · ")}</span>`;
  }

  // ---------- פילס (כפתורי בחירה) ----------
  function setPill(name, value, root = document) {
    $$(`.pills[data-name="${name}"] button`, root).forEach((b) => b.classList.toggle("on", b.dataset.value === value));
  }
  function getPill(name, root = document) {
    const b = $(`.pills[data-name="${name}"] button.on`, root);
    return b ? b.dataset.value : "";
  }
  function getMulti(name) { return $$(`.pills[data-name="${name}"] button.on`).map((b) => b.dataset.value); }
  function fillParentPills(name, root) {
    const el = $(`.pills[data-name="${name}"]`, root);
    el.innerHTML = parents().map((n) => `<button type="button" data-value="${esc(n)}"><i class="pdot p${parentSlot(n)}"></i>${esc(n)}</button>`).join("");
  }

  // ---------- טופס אירוע ----------
  function showSections() {
    const type = getPill("type");
    $$("#eventForm .sect").forEach((s) => s.classList.toggle("hidden", s.dataset.for !== type));
    const method = getPill("method") || "bottle";
    $$("#eventForm .sub-sect").forEach((s) => s.classList.toggle("hidden", s.dataset.method !== method));
  }

  function lastBottleMl() {
    const e = lastOf((x) => x.type === "feed" && x.ml > 0);
    return e ? e.ml : null;
  }

  function openEvent(ev, presetType) {
    if (!state.token) return;
    const f = $("#eventForm");
    state.editing = ev ? ev.id : null;
    const type = ev ? ev.type : presetType || "feed";
    $("#eventTitle").textContent = ev ? `עריכה: ${TYPES[type].label}` : presetType === "more" ? "אירוע חדש" : `${TYPES[type] ? TYPES[type].emoji + " " + TYPES[type].label : "אירוע חדש"}`;
    $("#typeField").classList.toggle("hidden", !ev && presetType !== "more");
    $(".pills[data-name='type']").innerHTML = Object.entries(TYPES).map(([k, t]) => `<button type="button" data-value="${k}">${t.emoji} ${t.label}</button>`).join("");
    setPill("type", presetType === "more" && !ev ? "bath" : type);
    $("#deleteBtn").classList.toggle("hidden", !ev);
    f.date.value = ev ? ev.at.slice(0, 10) : todayStr();
    f.time.value = ev ? ev.at.slice(11, 16) : nowTime();
    f.note.value = ev ? ev.note || "" : "";

    const rec = currentRec();
    setPill("method", ev && ev.method ? ev.method : "bottle");
    setPill("milk", ev && ev.milk ? ev.milk : (lastOf((x) => x.type === "feed" && x.milk) || {}).milk || "formula");
    f.ml.value = ev && ev.ml ? ev.ml : lastBottleMl() || (rec ? Math.round((rec.perFeed[0] + rec.perFeed[1]) / 10) * 5 : 60);
    const chips = [30, 60, 90, 120, 150, 180, 210];
    $("#mlChips").innerHTML = chips.map((c) => `<button type="button" data-ml="${c}">${c}</button>`).join("");
    $("#mlHint").textContent = rec ? `💡 מומלץ עכשיו: ${rng(rec.perFeed[0], rec.perFeed[1])} מ״ל בהאכלה` : "";
    setPill("side", ev && ev.side ? ev.side : "");
    f.minutes.value = ev && ev.minutes ? ev.minutes : "";
    $$(".pills[data-name='diaper'] button").forEach((b) => b.classList.toggle("on", ev ? !!ev[b.dataset.value] : b.dataset.value === "pee"));
    setPill("size", ev && ev.size ? ev.size : "small");
    setPill("sleep", ev && ev.state ? ev.state : ($("#sleepQuick").dataset.state || "asleep"));
    f.what.value = ev && ev.what ? ev.what : "";
    f.temp.value = ev && ev.temp ? ev.temp : "";

    fillSolidForm(ev);

    fillParentPills("by", $("#eventDialog"));
    setPill("by", ev ? ev.by : state.me);
    showSections();
    $("#eventDialog").showModal();
  }

  function readEventForm() {
    const f = $("#eventForm");
    const type = getPill("type");
    const e = { id: state.editing || newId(), at: `${f.date.value}T${f.time.value}`, type, by: getPill("by") || state.me || undefined };
    if (type === "feed") {
      e.method = getPill("method") || "bottle";
      if (e.method === "bottle") {
        e.ml = Math.max(0, Math.round(Number(f.ml.value) || 0));
        e.milk = getPill("milk") || undefined;
      } else {
        e.side = getPill("side") || undefined;
        e.minutes = Number(f.minutes.value) || undefined;
      }
    } else if (type === "diaper") {
      const m = getMulti("diaper");
      if (m.includes("pee")) e.pee = true;
      if (m.includes("poop")) e.poop = true;
    } else if (type === "spit") e.size = getPill("size") || "small";
    else if (type === "sleep") e.state = getPill("sleep") || "asleep";
    else if (type === "solid") {
      e.foods = splitFoods(f.foods.value);
      e.amount = getPill("amount") || "taste";
      e.reaction = getPill("reaction") || "watch";
      const al = getMulti("allergens");
      if (al.length) e.allergens = al;
    } else if (type === "med") e.what = f.what.value.trim() || undefined;
    else if (type === "temp") e.temp = Number(f.temp.value) || undefined;
    const note = f.note.value.trim();
    if (note) e.note = note;
    Object.keys(e).forEach((k) => e[k] === undefined && delete e[k]);
    return e;
  }

  function describe(e) { return `${TYPES[e.type].emoji} ${eventTitle(e)} ${e.at.replace("T", " ")}${e.by ? " (" + e.by + ")" : ""}`; }

  async function submitEvent(ev) {
    ev.preventDefault();
    const f = $("#eventForm");
    if (!f.date.value || !f.time.value) { toast("חסרים תאריך או שעה"); return; }
    const e = readEventForm();
    if (e.type === "feed" && e.method === "bottle" && !e.ml) { toast("כמה מ״ל?"); return; }
    if (e.type === "diaper" && !e.pee && !e.poop) { toast("פיפי, קקי או שניהם?"); return; }
    if (e.type === "solid" && !e.foods.length) { toast("מה הוא אכל?"); return; }
    const btn = $("#saveBtn");
    btn.disabled = true; btn.textContent = "שומר…";
    try {
      const editing = state.editing;
      await save((d) => {
        if (editing) d.events = d.events.map((x) => (x.id === editing ? e : x));
        else d.events.push(e);
      }, `${editing ? "עדכון" : "הוספה"}: ${describe(e)}`);
      $("#eventDialog").close();
      state.day = e.at.slice(0, 10);
      render();
      toast(editing ? "עודכן ✔️" : "נשמר ✔️");
    } catch (err) {
      toast(err.message);
    } finally {
      btn.disabled = false; btn.textContent = "שמירה";
    }
  }

  function confirmTwice(btn, label) {
    if (btn.dataset.confirm === "1") return true;
    btn.dataset.confirm = "1"; btn.textContent = "בטוח? לחצו שוב";
    setTimeout(() => { btn.dataset.confirm = ""; btn.textContent = label; }, 3000);
    return false;
  }

  async function deleteEvent() {
    const id = state.editing;
    const btn = $("#deleteBtn");
    if (!id || !confirmTwice(btn, "🗑️ מחיקה")) return;
    btn.disabled = true;
    try {
      const e = state.data.events.find((x) => x.id === id);
      await save((d) => { d.events = d.events.filter((x) => x.id !== id); }, `מחיקה: ${e ? describe(e) : id}`);
      $("#eventDialog").close();
      toast("נמחק");
    } catch (err) { toast(err.message); }
    finally { btn.disabled = false; btn.dataset.confirm = ""; btn.textContent = "🗑️ מחיקה"; }
  }

  // לחיצה אחת: שומר מיד, עם אפשרות ביטול
  async function quickAdd(kind, btn) {
    if (kind === "feed") return openEvent(null, "feed");
    if (kind === "solid") return openEvent(null, "solid");
    if (kind === "more") return openEvent(null, "more");
    if (!state.me) { openJoin(); return; }
    const e = { id: newId(), at: `${todayStr()}T${nowTime()}`, by: state.me };
    if (kind === "burp") e.type = "burp";
    else if (kind === "pee") Object.assign(e, { type: "diaper", pee: true });
    else if (kind === "poop") Object.assign(e, { type: "diaper", poop: true });
    else if (kind === "both") Object.assign(e, { type: "diaper", pee: true, poop: true });
    else if (kind === "spit") Object.assign(e, { type: "spit", size: "small" });
    else if (kind === "sleep") Object.assign(e, { type: "sleep", state: btn.dataset.state || "asleep" });
    else return;
    btn.classList.add("busy");
    try {
      await save((d) => { d.events.push(e); }, `הוספה: ${describe(e)}`);
      state.day = todayStr();
      render();
      toast(`${eventEmoji(e)} ${eventTitle(e)} נשמר ב-${e.at.slice(11, 16)}`, "ביטול", async () => {
        try { await save((d) => { d.events = d.events.filter((x) => x.id !== e.id); }, `ביטול: ${describe(e)}`); toast("בוטל"); }
        catch (err) { toast(err.message); }
      });
    } catch (err) {
      toast(err.message);
    } finally {
      btn.classList.remove("busy");
    }
  }

  // ---------- בדיקות טיפת חלב ----------
  function openCheckup(c) {
    if (!state.token) return;
    const f = $("#checkupForm");
    state.editingCheckup = c ? c.id : null;
    $("#checkupTitle").textContent = c ? "עריכת בדיקה" : "בדיקה בטיפת חלב";
    $("#deleteCheckupBtn").classList.toggle("hidden", !c);
    f.date.value = c ? c.date : todayStr();
    f.weight.value = c && c.weight ? c.weight : "";
    f.height.value = c && c.height ? c.height : "";
    f.head.value = c && c.head ? c.head : "";
    f.note.value = c && c.note ? c.note : "";
    $("#checkupDialog").showModal();
  }

  async function submitCheckup(ev) {
    ev.preventDefault();
    const f = $("#checkupForm");
    if (!f.date.value) { toast("חסר תאריך"); return; }
    const c = { id: state.editingCheckup || newId(), date: f.date.value };
    let w = Number(f.weight.value);
    if (w > 100) w = w / 1000; // הכניסו גרמים
    if (w > 0) c.weight = Math.round(w * 1000) / 1000;
    if (Number(f.height.value) > 0) c.height = Number(f.height.value);
    if (Number(f.head.value) > 0) c.head = Number(f.head.value);
    if (f.note.value.trim()) c.note = f.note.value.trim();
    if (state.me) c.by = state.me;
    if (!c.weight && !c.height && !c.head && !c.note) { toast("הכניסו לפחות מדידה אחת"); return; }
    const editing = state.editingCheckup;
    try {
      await save((d) => {
        if (editing) d.checkups = d.checkups.map((x) => (x.id === editing ? c : x));
        else d.checkups.push(c);
      }, `טיפת חלב ${c.date}: ${[c.weight && c.weight + " ק\"ג", c.height && c.height + " ס\"מ"].filter(Boolean).join(", ")}`);
      $("#checkupDialog").close();
      $("#recWeight").dataset.touched = "";
      render();
      toast("נשמר ✔️");
    } catch (err) { toast(err.message); }
  }

  async function deleteCheckup() {
    const id = state.editingCheckup;
    const btn = $("#deleteCheckupBtn");
    if (!id || !confirmTwice(btn, "🗑️ מחיקה")) return;
    try {
      await save((d) => { d.checkups = d.checkups.filter((x) => x.id !== id); }, "מחיקת בדיקת טיפת חלב");
      $("#checkupDialog").close();
      toast("נמחק");
    } catch (err) { toast(err.message); }
    finally { btn.dataset.confirm = ""; btn.textContent = "🗑️ מחיקה"; }
  }

  // ---------- הגדרות ----------
  function inviteLink() {
    return `${location.origin}${location.pathname}#join=${encodeURIComponent(state.token)}`;
  }

  function openSettings() {
    const f = $("#settingsForm");
    const p = state.data.profile;
    const editor = !!state.token;
    f.token.value = state.token;
    $("#settingsMsg").textContent = "";
    $("#joinHint").classList.toggle("hidden", editor);
    $("#techSect").open = !editor;
    ["#whoSect", "#inviteSect", "#profileSect", "#logoutBtn"].forEach((s) => $(s).classList.toggle("hidden", !editor));
    if (editor) {
      const name = p.name || "התינוק";
      const text = `היי! 👶 זה הקישור ל"שביל החלב", המעקב של ${name}. לוחצים עליו פעם אחת, בוחרים מי אתם, ומשם אפשר לעדכן האכלות וחיתולים:\n${inviteLink()}`;
      $("#inviteWa").href = `https://wa.me/?text=${encodeURIComponent(text)}`;
    }
    fillParentPills("me", $("#settingsDialog"));
    setPill("me", state.me, $("#settingsDialog"));
    f.name.value = p.name || "";
    f.birthDate.value = p.birthDate || "";
    for (let i = 0; i < 4; i++) f[`parent${i}`].value = p.parents[i] || "";
    $("#settingsDialog").showModal();
  }

  async function checkToken(token) {
    let res;
    try {
      res = await fetch(REPO_API, { headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" } });
    } catch { throw new Error("אין חיבור לאינטרנט כרגע. נסו שוב בעוד רגע."); }
    if (!res.ok) throw new Error("הקישור או הטוקן כבר לא עובדים 😕 בקשו מההורים קישור חדש.");
    const repo = await res.json();
    if (repo.permissions && !repo.permissions.push) throw new Error("לטוקן אין הרשאת כתיבה (Contents: Read and write).");
    // בטוקן Fine-grained, השדה permissions משקף את ההרשאות של המשתמש ולא של הטוקן,
    // אז הרשאת Contents לקריאה בלבד מתגלה רק בשמירה הראשונה (שגיאה 403).
  }

  async function saveSettings(ev) {
    ev.preventDefault();
    const f = $("#settingsForm");
    const msg = $("#settingsMsg");
    const btn = $("#settingsSave");
    const token = f.token.value.trim();
    btn.disabled = true;
    try {
      if (token !== state.token) {
        if (!token) { msg.textContent = "הדביקו טוקן"; return; }
        msg.textContent = "בודק…";
        await checkToken(token);
        state.token = token;
        localStorage.setItem(LS.token, token);
        await load(true);
        $("#settingsDialog").close();
        if (!state.me) openJoin(); else toast("אפשר לעדכן ✔️");
        return;
      }
      if (!state.token) { $("#settingsDialog").close(); return; }
      const me = getPill("me", $("#settingsDialog"));
      const p = state.data.profile;
      const raw = [0, 1, 2, 3].map((i) => f[`parent${i}`].value.trim());
      const newParents = raw.filter(Boolean);
      const np = { ...p, name: f.name.value.trim() || p.name, birthDate: f.birthDate.value || "", parents: newParents.length ? newParents : p.parents };
      // שינוי שם של בן משפחה: לעדכן גם את כל מה שהוא הזין
      const renames = {};
      p.parents.forEach((old, i) => { if (old && raw[i] && raw[i] !== old) renames[old] = raw[i]; });
      const meName = renames[me] || me;
      if (JSON.stringify(np) !== JSON.stringify(p)) {
        msg.textContent = "שומר…";
        await save((d) => {
          d.profile = { ...d.profile, ...np };
          if (Object.keys(renames).length) d.events.forEach((e) => { if (renames[e.by]) e.by = renames[e.by]; });
        }, "עדכון פרטים");
      }
      if (meName) { state.me = meName; localStorage.setItem(LS.me, meName); }
      $("#settingsDialog").close();
      render();
      toast("נשמר ✔️");
    } catch (err) {
      msg.textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- הצטרפות בלחיצה על קישור (לסבא, לסבתא…) ----------
  async function handleJoinLink() {
    const m = location.hash.match(/^#join=(.+)$/);
    if (!m) return false;
    history.replaceState(null, "", location.pathname + location.search); // מוחקים את המפתח מהכתובת
    const token = decodeURIComponent(m[1]);
    try {
      await checkToken(token);
      state.token = token;
      localStorage.setItem(LS.token, token);
      await load(true);
      openJoin();
    } catch (err) {
      toast(err.message);
      load();
    }
    return true;
  }

  function openJoin() {
    const box = $("#joinWho");
    box.innerHTML = parents().map((n) => `<button type="button" data-value="${esc(n)}"><i class="pdot p${parentSlot(n)}"></i>${esc(n)}</button>`).join("");
    $$("button", box).forEach((b) => b.classList.toggle("on", b.dataset.value === state.me));
    $("#joinForm").other.value = "";
    $("#joinMsg").textContent = "";
    $("#joinDialog").showModal();
  }

  async function saveJoin(ev) {
    ev.preventDefault();
    const other = $("#joinForm").other.value.trim();
    const picked = $("#joinWho button.on");
    const name = other || (picked && picked.dataset.value);
    if (!name) { $("#joinMsg").textContent = "לחצו על השם שלכם 👆"; return; }
    const btn = $("#joinSave");
    btn.disabled = true;
    try {
      if (!parents().includes(name)) {
        $("#joinMsg").textContent = "שומר…";
        await save((d) => { if (!d.profile.parents.includes(name)) d.profile.parents.push(name); }, `הצטרפות: ${name}`);
      }
      state.me = name;
      localStorage.setItem(LS.me, name);
      $("#joinDialog").close();
      render();
      toast(`שלום ${name} 👋 מעכשיו מעדכנים בכפתורים הגדולים`);
    } catch (err) {
      $("#joinMsg").textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- ערכת נושא (מצב לילה) ----------
  function applyTheme() {
    const pref = localStorage.getItem(LS.theme) || "auto";
    let dark;
    if (pref === "auto") {
      const h = new Date().getHours();
      dark = (window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches) || h >= 21 || h < 6;
    } else dark = pref === "dark";
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    $("#themeBtn").textContent = dark ? "☀️" : "🌙";
    $("meta[name=theme-color]").content = dark ? "#16141f" : "#7c6cf0";
  }

  // ---------- כללי ----------
  let toastTimer;
  function toast(text, actionLabel, action) {
    const t = $("#toast");
    $("#toastText").textContent = text;
    const a = $("#toastAction");
    a.classList.toggle("hidden", !actionLabel);
    a.textContent = actionLabel || "";
    a.onclick = action ? () => { t.classList.remove("show"); action(); } : null;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), actionLabel ? 6000 : 2600);
  }

  function setView(v) {
    state.view = v;
    $$(".tab").forEach((t) => t.classList.toggle("active", t.dataset.view === v));
    $$(".view").forEach((s) => s.classList.toggle("active", s.id === `view-${v}`));
    $("#summaryBtn").classList.toggle("on", v === "summary");
    $("#summaryBtn").setAttribute("aria-pressed", v === "summary" ? "true" : "false");
    $("#solidsBtn").classList.toggle("on", v === "solids");
    $("#solidsBtn").setAttribute("aria-pressed", v === "solids" ? "true" : "false");
    if (v === "summary") renderSummary();
    if (v === "solids") renderSolids();
    if (v === "charts") renderCharts();
    if (v === "growth") renderGrowth();
    if (v === "day") renderDay();
  }

  // תיבת מידע לגרפים (עובד גם במגע)
  function bindTips() {
    const tip = $("#tip");
    const show = (el, ev) => {
      tip.textContent = el.dataset.tip;
      tip.classList.add("show");
      const r = tip.getBoundingClientRect();
      let x = ev.clientX - r.width / 2, y = ev.clientY - r.height - 14;
      x = Math.max(8, Math.min(window.innerWidth - r.width - 8, x));
      if (y < 8) y = ev.clientY + 18;
      tip.style.left = `${x}px`; tip.style.top = `${y}px`;
    };
    const hide = () => tip.classList.remove("show");
    document.addEventListener("pointermove", (ev) => {
      if (ev.pointerType !== "mouse") return;
      const el = ev.target.closest && ev.target.closest("[data-tip]");
      if (el) show(el, ev); else hide();
    });
    document.addEventListener("click", (ev) => {
      const el = ev.target.closest && ev.target.closest("[data-tip]");
      if (el && !el.closest(".wday")) { show(el, ev); clearTimeout(bindTips.t); bindTips.t = setTimeout(hide, 2500); }
      else if (!el) hide();
    });
    window.addEventListener("scroll", hide, { passive: true });
  }

  function bind() {
    $$(".tab").forEach((t) => t.addEventListener("click", () => setView(t.dataset.view)));
    $("#prevDay").addEventListener("click", () => { state.day = addDays(state.day, -1); renderDay(); });
    $("#nextDay").addEventListener("click", () => { if (state.day < todayStr()) { state.day = addDays(state.day, 1); renderDay(); } });
    $("#dayPicker").addEventListener("change", (e) => { if (e.target.value) { state.day = e.target.value; renderDay(); } });
    $("#weekChart").addEventListener("click", (e) => {
      if (e.target.closest("[data-tip]")) return;
      const d = e.target.closest(".wday");
      if (d) { state.day = d.dataset.day; renderDay(); setView("day"); window.scrollTo({ top: 0, behavior: "smooth" }); }
    });

    $("#quickAdd").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-quick]");
      if (b && !b.classList.contains("busy")) quickAdd(b.dataset.quick, b);
    });
    $("#dayEntries").addEventListener("click", (e) => {
      const el = e.target.closest(".entry");
      const ev = el && state.data.events.find((x) => x.id === el.dataset.id);
      if (ev) openEvent(ev);
    });

    // כפתורי בחירה
    document.addEventListener("click", (e) => {
      const b = e.target.closest(".pills button");
      if (!b) return;
      const p = b.closest(".pills");
      if (p.id === "growthMetric") { state.metric = b.dataset.value; $$("button", p).forEach((x) => x.classList.toggle("on", x === b)); renderGrowth(); return; }
      if (p.classList.contains("multi")) b.classList.toggle("on");
      else $$("button", p).forEach((x) => x.classList.toggle("on", x === b));
      if (p.closest("#eventForm")) {
        if (p.dataset.name === "type") {
          const t = b.dataset.value;
          if (!state.editing) $("#eventTitle").textContent = `${TYPES[t].emoji} ${TYPES[t].label}`;
        }
        if (p.dataset.name === "allergens") allergenPicks[b.dataset.value] = b.classList.contains("on");
        if (p.dataset.name === "allergens" || p.dataset.name === "reaction") refreshSolidForm();
        showSections();
      }
    });
    $("#foodChips").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-food]");
      if (!b) return;
      const f = $("#eventForm"), foods = splitFoods(f.foods.value), n = b.dataset.food;
      f.foods.value = (foods.includes(n) ? foods.filter((x) => x !== n) : [...foods, n]).join(", ");
      refreshSolidForm();
    });
    $("#eventForm").foods.addEventListener("input", refreshSolidForm);
    $(".stepper").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-step]");
      if (!b) return;
      const f = $("#eventForm");
      f.ml.value = Math.max(0, (Number(f.ml.value) || 0) + Number(b.dataset.step));
    });
    $("#mlChips").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-ml]");
      if (b) $("#eventForm").ml.value = b.dataset.ml;
    });
    $("#eventForm").addEventListener("submit", submitEvent);
    $("#deleteBtn").addEventListener("click", deleteEvent);

    $("#addCheckupBtn").addEventListener("click", () => openCheckup(null));
    $("#checkupList").addEventListener("click", (e) => {
      const el = e.target.closest(".checkup");
      const c = el && state.data.checkups.find((x) => x.id === el.dataset.id);
      if (c) openCheckup(c);
    });
    $("#checkupForm").addEventListener("submit", submitCheckup);
    $("#deleteCheckupBtn").addEventListener("click", deleteCheckup);
    ["#recAge", "#recWeight"].forEach((s) => $(s).addEventListener("input", (e) => { e.target.dataset.touched = "1"; renderRec(); }));

    $$("[data-close]").forEach((b) => b.addEventListener("click", () => b.closest("dialog").close()));
    $("#settingsBtn").addEventListener("click", openSettings);
    $("#summaryBtn").addEventListener("click", () => { setView(state.view === "summary" ? "day" : "summary"); window.scrollTo({ top: 0, behavior: "smooth" }); });
    $("#solidsBtn").addEventListener("click", () => { setView(state.view === "solids" ? "day" : "solids"); window.scrollTo({ top: 0, behavior: "smooth" }); });
    $("#solidsClose").addEventListener("click", () => setView("day"));
    $("#solidAdd").addEventListener("click", () => openEvent(null, "solid"));
    $("#view-solids").addEventListener("click", (e) => {
      const el = e.target.closest("[data-id]");
      const ev = el && state.data.events.find((x) => x.id === el.dataset.id);
      if (ev) openEvent(ev);
    });
    $("#summaryClose").addEventListener("click", () => setView("day"));
    const openDay = (e) => {
      if (e.target.closest("[data-tip]")) return;
      const d = e.target.closest("[data-day]");
      if (d) { state.day = d.dataset.day; setView("day"); window.scrollTo({ top: 0, behavior: "smooth" }); }
    };
    $("#sumTimeline").addEventListener("click", openDay);
    $("#sumFeed").addEventListener("click", openDay);
    $("#startEdit").addEventListener("click", openSettings);
    $("#settingsForm").addEventListener("submit", saveSettings);
    $("#joinForm").addEventListener("submit", saveJoin);
    $("#joinWho").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      $$("#joinWho button").forEach((x) => x.classList.toggle("on", x === b));
      $("#joinForm").other.value = "";
    });
    $("#inviteCopy").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(inviteLink()); toast("הקישור הועתק ✔️"); }
      catch { prompt("העתיקו את הקישור:", inviteLink()); }
    });
    $("#logoutBtn").addEventListener("click", () => {
      state.token = ""; localStorage.removeItem(LS.token);
      $("#settingsDialog").close(); toast("יצאת ממצב עריכה"); render();
    });
    $("#themeBtn").addEventListener("click", () => {
      const dark = document.documentElement.dataset.theme === "dark";
      localStorage.setItem(LS.theme, dark ? "light" : "dark");
      applyTheme();
    });
    bindTips();
    let rt;
    window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => setView(state.view), 150); });

    // רענון אוטומטי, כדי שכל מי שצופה יראה עדכונים
    const anyDialogOpen = () => $$("dialog").some((d) => d.open);
    const every = (state.token ? CFG.refreshSeconds.editor : CFG.refreshSeconds.viewer) * 1000;
    setInterval(() => {
      if (document.visibilityState === "visible" && !anyDialogOpen() && !state.saving) load(true);
    }, every);
    // עדכון "לפני X דקות" בלי לטעון מחדש
    setInterval(() => { if (!anyDialogOpen()) { renderStatus(); applyTheme(); } }, 30000);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && !anyDialogOpen()) { applyTheme(); load(true); }
    });
  }

  applyTheme();
  bind();
  render();
  handleJoinLink().then((joined) => { if (!joined) load(); });
})();
