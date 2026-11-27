// Zinfty Hub — 메인 스크립트
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect,
  getRedirectResult, onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, doc, getDoc, getDocs, addDoc, updateDoc, onSnapshot,
  query, where, orderBy, limit, serverTimestamp, increment, arrayUnion, runTransaction
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyACPThFj93lZ__x6OjIsNQaifL9LAEleGw",
  authDomain: "zinfty.firebaseapp.com",
  projectId: "zinfty",
  storageBucket: "zinfty.firebasestorage.app",
  messagingSenderId: "858644844927",
  appId: "1:858644844927:web:43427e13c7c01a8f288a4a",
  measurementId: "G-04QXTF2YYQ"
};
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);

// =========================================================
// 상수
// =========================================================
const CATEGORIES = {
  social:        { label: "소셜 & 채팅",   icon: "💬" },
  entertainment: { label: "게임 & 엔터",   icon: "🎮" },
  tools:         { label: "유틸리티 & AI", icon: "🛠️" }
};
const STATUS = {
  live:        { label: "LIVE",   title: "정상 운영 중",           open: true },
  beta:        { label: "BETA",   title: "베타 운영 중",           open: true },
  soon:        { label: "SOON",   title: "준비 중",                open: false },
  maintenance: { label: "점검중", title: "점검 중 — 잠시 후 이용해 주세요", open: false }
};
const FRESH_DAYS = 7;                 // NEW / UPDATE 배지 노출 기간
const UPDATE_MIN_GAP_MS = 60 * 60e3;  // 생성 직후 저장(updatedAt≈createdAt)은 UPDATE로 보지 않음
const FEEDBACK_COOLDOWN_MS = 60e3;
const FEEDBACK_TYPES = { bug: "🐞 버그", idea: "💡 개선 제안", other: "💬 기타" };
const FEEDBACK_STATUS = { new: "접수됨", progress: "처리 중", done: "완료" };

// =========================================================
// 유틸
// =========================================================
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const store = {
  get(key, fallback = null) {
    try { const v = localStorage.getItem(key); return v === null ? fallback : v; } catch { return fallback; }
  },
  set(key, value) { try { localStorage.setItem(key, value); } catch {} }
};

function esc(str) {
  return String(str ?? "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}
function safeUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol === "https:" || u.protocol === "http:") return u.href;
  } catch {}
  return null;
}
function toMs(t) {
  if (!t) return 0;
  if (typeof t.toMillis === "function") return t.toMillis();
  if (typeof t.seconds === "number") return t.seconds * 1000;
  const n = typeof t === "number" ? t : Date.parse(t);
  return Number.isFinite(n) ? n : 0;
}
function stars(avg) {
  const full = Math.round(avg);
  return "★".repeat(full) + "☆".repeat(5 - full);
}
function maskName(name) {
  const n = String(name || "").trim();
  if (!n) return "익명";
  return n.length <= 1 ? n + "*" : n[0] + "*".repeat(Math.min(n.length - 1, 3));
}
function timeAgo(ms) {
  if (!ms) return "";
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "방금 전";
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}일 전`;
  return new Date(ms).toLocaleDateString("ko-KR");
}
let toastTimer = null;
function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

// =========================================================
// 기본 보호 · PWA · 파비콘
// =========================================================
document.addEventListener("contextmenu", e => {
  if (!e.target.closest("input, textarea")) e.preventDefault();
});
document.addEventListener("selectstart", e => {
  if (!e.target.closest?.("input, textarea, .rv p")) e.preventDefault();
});
document.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "u") e.preventDefault();
});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});

const isStandalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const UA = navigator.userAgent || "";
const isIOS = /iPad|iPhone|iPod/.test(UA) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isKakao = /KAKAOTALK/i.test(UA);
const isInApp = isKakao || /NAVER\(inapp|Instagram|FBAN|FBAV|Line\/|DaumApps|everytimeApp|BAND\//i.test(UA);
let deferredPrompt = null;
const pwaBtn = $("#pwaBtn");

// 설치 가능: 크롬·엣지 등(설치 창) / 아이폰(공유 → 홈 화면에 추가 안내) / 앱 안 브라우저(외부 브라우저로 열기 안내)
function installAvailable() {
  return !isStandalone && !!(deferredPrompt || isIOS || isInApp);
}
function updateInstallBtn() {
  pwaBtn.hidden = !installAvailable();
}
window.addEventListener("beforeinstallprompt", e => {
  e.preventDefault();
  deferredPrompt = e;
  updateInstallBtn();
  if (state.view === "me") renderMe();
});
window.addEventListener("appinstalled", () => {
  deferredPrompt = null;
  updateInstallBtn();
  toast("설치했어요! 홈 화면에서 Zinfty를 열어보세요.");
});
async function installApp() {
  if (deferredPrompt) {
    deferredPrompt.prompt();
    await deferredPrompt.userChoice.catch(() => {});
    deferredPrompt = null;
    updateInstallBtn();
    return;
  }
  showInstallGuide();
}
pwaBtn.addEventListener("click", installApp);
updateInstallBtn();

const infoDlg = $("#infoDlg");
function showInstallGuide() {
  let body;
  if (isInApp) {
    body = `
      <p class="sd">${isKakao ? "카카오톡" : "앱"} 안에서 열린 브라우저에서는 설치할 수 없어요. 기본 브라우저로 열어서 설치해 주세요.</p>
      ${isKakao ? `<button class="btn pri full" type="button" data-i="external" style="margin-bottom:14px">${isIOS ? "Safari" : "Chrome"}로 열기</button>` : ""}
      <ol class="steps">
        <li><span>화면 ${isIOS ? "아래" : "오른쪽 위"}의 <span class="kbd">${isIOS ? "⬆︎ 공유" : "⋮"}</span> 메뉴를 눌러요.</span></li>
        <li><span><b>다른 브라우저로 열기</b>(${isIOS ? "Safari" : "Chrome"})를 골라요.</span></li>
        <li><span>열린 화면에서 다시 <b>📲 앱 설치</b>를 눌러요.</span></li>
      </ol>`;
  } else if (isIOS) {
    body = `
      <p class="sd">아이폰·아이패드에서는 Safari 메뉴로 홈 화면에 추가할 수 있어요.</p>
      <ol class="steps">
        <li><span>화면 아래(아이패드는 위)의 <span class="kbd">⬆︎ 공유</span> 버튼을 눌러요.</span></li>
        <li><span>목록을 내려 <span class="kbd">＋ 홈 화면에 추가</span>를 눌러요.</span></li>
        <li><span>오른쪽 위 <b>추가</b>를 누르면 끝! 홈 화면의 Zinfty 아이콘으로 열면 돼요.</span></li>
      </ol>`;
  } else {
    body = `
      <ol class="steps">
        <li><span>주소창 오른쪽의 <span class="kbd">설치 ⊕</span> 아이콘을 누르거나,</span></li>
        <li><span>브라우저 메뉴 <span class="kbd">⋮</span>에서 <b>앱 설치</b> / <b>홈 화면에 추가</b>를 눌러요.</span></li>
      </ol>`;
  }
  infoDlg.innerHTML = `
    <div class="dlg-in">
      <div class="dlg-h">
        <h2 id="infoTitle">📲 앱으로 설치하기</h2>
        <button class="x" type="button" data-i="close" aria-label="닫기">✕</button>
      </div>
      ${body}
      <button class="btn full" type="button" data-i="close">확인</button>
    </div>`;
  if (!infoDlg.open) infoDlg.showModal();
}
infoDlg.addEventListener("click", e => {
  if (e.target === infoDlg) return infoDlg.close();
  const act = e.target.closest("[data-i]")?.dataset.i;
  if (act === "close") infoDlg.close();
  if (act === "external") location.href = "kakaotalk://web/openExternal?url=" + encodeURIComponent(location.href);
});

// =========================================================
// 화면 테마 (자동 / 라이트 / 다크)
// =========================================================
const THEMES = { system: "🖥️ 자동", light: "☀️ 라이트", dark: "🌙 다크" };
const darkMQ = window.matchMedia("(prefers-color-scheme: dark)");
function themePref() {
  const v = store.get("zinfty_theme", "system");
  return THEMES[v] ? v : "system";
}
function applyTheme() {
  const pref = themePref();
  const dark = pref === "dark" || (pref === "system" && darkMQ.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  $('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0b1220" : "#0ea5e9");
  const b = $("#themeBtn");
  b.textContent = dark ? "☀️" : "🌙";
  b.setAttribute("aria-label", dark ? "라이트 모드로 전환" : "다크 모드로 전환");
}
function setTheme(pref) {
  store.set("zinfty_theme", pref);
  applyTheme();
  if (state.view === "me") renderMe();
}
darkMQ.addEventListener?.("change", applyTheme);
$("#themeBtn").addEventListener("click", () => {
  setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
});
applyTheme();

(function roundedFavicon() {
  const img = new Image();
  img.onload = () => {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const ctx = c.getContext("2d");
    const side = Math.min(img.width, img.height);
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(0, 0, 64, 64, 14) : ctx.rect(0, 0, 64, 64);
    ctx.clip();
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, 64, 64);
    ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 64, 64);
    try { $("#dynamicFavicon").href = c.toDataURL("image/png"); } catch {}
  };
  img.src = "./logo.png";
})();

// =========================================================
// 상태
// =========================================================
const state = {
  services: [],
  loaded: false,
  loadError: null,
  category: "all",
  query: "",
  view: "home",
  user: null,
  favorites: new Set(parseJSON(store.get("zinfty_favs"), []))
};
function parseJSON(s, fallback) {
  try { const v = JSON.parse(s); return v ?? fallback; } catch { return fallback; }
}
function saveFavorites() {
  store.set("zinfty_favs", JSON.stringify([...state.favorites]));
}
function visibleServices() {
  return state.services
    .filter(s => s.status !== "blocked")
    .sort((a, b) => (Number(a.order) || 999) - (Number(b.order) || 999));
}
function serviceById(id) {
  return state.services.find(s => s.id === id && s.status !== "blocked");
}
function statusOf(s) {
  return STATUS[s.status] ? s.status : "live";
}
function isOpen(s) {
  return STATUS[statusOf(s)].open;
}
function freshness(s) {
  const now = Date.now(), win = FRESH_DAYS * 864e5;
  const created = toMs(s.createdAt), updated = toMs(s.updatedAt);
  if (created && now - created < win) return "new";
  if (updated && now - updated < win && (!created || updated - created > UPDATE_MIN_GAP_MS)) return "update";
  return null;
}
function ratingOf(s) {
  const count = Math.max(0, Number(s.ratingCount) || 0);
  const sum = Number(s.ratingSum) || 0;
  return count ? { count, avg: Math.min(5, Math.max(0, sum / count)) } : { count: 0, avg: 0 };
}

// =========================================================
// 카드 렌더링
// =========================================================
function logoHTML(s) {
  const src = String(s.iconImage || "").trim();
  if (src.startsWith("data:image/") || src.startsWith("https://")) return `<img src="${esc(src)}" alt="" loading="lazy" />`;
  if (s.icon && String(s.icon).trim()) return esc(s.icon);
  return `<img src="./logo.png" alt="" />`;
}
function highlight(text, q) {
  const t = String(text ?? "");
  if (!q) return esc(t);
  const i = t.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return esc(t);
  return esc(t.slice(0, i)) + "<mark>" + esc(t.slice(i, i + q.length)) + "</mark>" + esc(t.slice(i + q.length));
}
function badgesHTML(s) {
  const st = statusOf(s);
  const fresh = freshness(s);
  let html = "";
  if (fresh === "new") html += `<span class="bg bg-new" title="${FRESH_DAYS}일 이내 새로 추가됨">NEW</span>`;
  if (fresh === "update") html += `<span class="bg bg-update" title="${FRESH_DAYS}일 이내 업데이트됨">UPDATE</span>`;
  html += `<span class="bg bg-${st}" title="${esc(STATUS[st].title)}">${STATUS[st].label}</span>`;
  return html;
}
function ratingLineHTML(s) {
  const r = ratingOf(s);
  if (!r.count) return `<div class="rt"><span class="none">☆ 아직 평가가 없어요</span></div>`;
  return `<div class="rt"><span class="stars" aria-hidden="true">${stars(r.avg)}</span><span>${r.avg.toFixed(1)}</span><span class="none">(${r.count.toLocaleString()})</span></div>`;
}
function cardHTML(s, q = "") {
  const cat = CATEGORIES[s.category];
  const open = isOpen(s);
  const fav = state.favorites.has(s.id);
  const st = statusOf(s);
  return `
    <article class="sc ${open ? "" : "sn"} ${cat ? "cat-" + s.category : ""}" data-id="${esc(s.id)}"
      ${open ? `tabindex="0" role="link" aria-label="${esc(s.name)} 열기"` : `aria-disabled="true"`}>
      <div>
        <div class="ct">
          <div class="sib">${logoHTML(s)}</div>
          <div class="bgs">${badgesHTML(s)}</div>
        </div>
        ${cat ? `<span class="cl"><span aria-hidden="true">${cat.icon}</span>${esc(cat.label)}</span>` : ""}
        <h2 class="st">${highlight(s.name, q)}</h2>
        <p class="sd">${highlight(s.description, q)}</p>
        ${ratingLineHTML(s)}
      </div>
      <div class="cf">
        <span class="sub">${highlight(s.subdomain, q)}</span>
        <span class="acts">
          <button type="button" class="ab ${fav ? "on" : ""}" data-act="fav" aria-pressed="${fav}" title="${fav ? "즐겨찾기 해제" : "즐겨찾기 추가"}">${fav ? "⭐" : "☆"}</button>
          <button type="button" class="ab" data-act="info" title="평점 · 제보">💬</button>
          ${open ? "" : `<span class="ab" style="width:auto;padding:0 8px;cursor:default;font-size:.75rem">${st === "maintenance" ? "점검중" : "준비중"}</span>`}
        </span>
      </div>
    </article>`;
}
function skeletonHTML(n = 6) {
  const one = `<div class="sc sk"><div class="sk-row"><i class="sk-ic"></i><i class="sk-pill"></i></div><i class="sk-l w60"></i><i class="sk-l w90"></i><i class="sk-l w70"></i><i class="sk-foot"></i></div>`;
  return one.repeat(n);
}
function emptyHTML(icon, text, extra = "") {
  return `<div class="empty"><b>${icon}</b>${text}${extra}</div>`;
}

function renderGrid(name, list, opts = {}) {
  const grid = $(`[data-grid="${name}"]`);
  if (!grid) return;
  if (!state.loaded) {
    grid.setAttribute("aria-busy", "true");
    grid.innerHTML = state.loadError ? emptyHTML("⚠️", "서비스를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.") : skeletonHTML(opts.skeleton || 6);
    return;
  }
  grid.removeAttribute("aria-busy");
  grid.innerHTML = list.length ? list.map(s => cardHTML(s, opts.q)).join("") : opts.empty;
}

function renderHome() {
  const list = visibleServices().filter(s => state.category === "all" || s.category === state.category);
  renderGrid("home", list, { empty: emptyHTML("🗂️", "이 카테고리에는 아직 서비스가 없어요.") });
}
function renderFavorites() {
  const list = visibleServices().filter(s => state.favorites.has(s.id));
  renderGrid("favorites", list, {
    skeleton: 3,
    empty: emptyHTML("☆", "아직 즐겨찾기한 서비스가 없어요.<br>카드의 ☆ 버튼을 눌러 추가해 보세요.",
      `<div style="margin-top:14px"><a class="btn pri" href="#">서비스 둘러보기</a></div>`)
  });
}
function renderSearch() {
  const q = state.query.trim();
  const ql = q.toLowerCase();
  const list = visibleServices().filter(s => {
    if (!ql) return true;
    const cat = CATEGORIES[s.category]?.label || "";
    return [s.name, s.description, s.subdomain, cat].some(v => String(v || "").toLowerCase().includes(ql));
  });
  renderGrid("search", list, { q, empty: emptyHTML("🔎", `‘${esc(q)}’에 대한 검색 결과가 없어요.`) });
}
function renderAll() {
  renderHome();
  renderFavorites();
  renderSearch();
  if (state.view === "me") renderMe();
}

// =========================================================
// 화면 전환 (홈 / 즐겨찾기 / 검색 / 내 정보)
// =========================================================
const VIEWS = ["home", "favorites", "search", "me"];
function viewFromHash() {
  const h = location.hash.replace("#", "");
  return VIEWS.includes(h) ? h : "home";
}
function showView(view) {
  state.view = view;
  $$(".view").forEach(v => { v.hidden = v.dataset.view !== view; });
  $$("[data-nav]").forEach(a => {
    if (a.classList.contains("br")) return;
    if (a.dataset.nav === view) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  window.scrollTo({ top: 0 });
  if (view === "search") {
    renderSearch();
    // 모바일 키보드가 바로 올라오도록
    setTimeout(() => $("#searchInput").focus(), 50);
  }
  if (view === "favorites") renderFavorites();
  if (view === "me") {
    if (state.user && myCache.feedback !== null) {
      fetchMyFeedback(state.user).then(list => {
        myCache.feedback = list;
        if (state.view === "me") renderMe();
      });
    }
    renderMe();
  }
}
window.addEventListener("hashchange", () => showView(viewFromHash()));

$("#catBar").addEventListener("click", e => {
  const btn = e.target.closest("[data-cat]");
  if (!btn) return;
  state.category = btn.dataset.cat;
  $$("#catBar .fbtn").forEach(b => b.classList.toggle("on", b === btn));
  renderHome();
});
$("#searchInput").addEventListener("input", e => {
  state.query = e.target.value;
  renderSearch();
});

// 카드 클릭: 이벤트 위임 (인라인 onclick 없음)
function onGridClick(e) {
  const card = e.target.closest(".sc[data-id]");
  if (!card) return;
  const s = serviceById(card.dataset.id);
  if (!s) return;
  const act = e.target.closest("[data-act]")?.dataset.act;
  if (act === "fav") return toggleFavorite(s);
  if (act === "info") return openDetail(s.id);
  if (isOpen(s)) openService(s);
  else toast(statusOf(s) === "maintenance" ? "점검 중인 서비스예요." : "아직 준비 중인 서비스예요.");
}
function onGridKey(e) {
  if (e.key !== "Enter" && e.key !== " ") return;
  if (!e.target.matches(".sc[data-id]")) return;
  e.preventDefault();
  onGridClick(e);
}
$$("[data-grid]").forEach(g => {
  g.addEventListener("click", onGridClick);
  g.addEventListener("keydown", onGridKey);
});

function toggleFavorite(s) {
  if (state.favorites.has(s.id)) {
    state.favorites.delete(s.id);
    toast(`‘${s.name}’ 즐겨찾기 해제`);
  } else {
    state.favorites.add(s.id);
    toast(`‘${s.name}’ 즐겨찾기에 추가했어요 ⭐`);
  }
  saveFavorites();
  renderAll();
}

// =========================================================
// 서비스 열기 · 방문 기록
// =========================================================
let visitorDocId = null;
let isBlocked = false;
const pageEnter = Date.now();

function openService(s) {
  if (isBlocked) return;
  const url = safeUrl(s.url);
  if (!url) return toast("서비스 주소가 올바르지 않아요.");
  updateDoc(doc(db, "services", s.id), { clicks: increment(1) }).catch(() => {});
  if (visitorDocId) {
    updateDoc(doc(db, "visitors", visitorDocId), { clickedServices: arrayUnion(s.name) }).catch(() => {});
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

function parseUA(ua) {
  let browser = "Unknown";
  if (ua.includes("Edg/")) browser = "Microsoft Edge";
  else if (ua.includes("Whale/")) browser = "Naver Whale";
  else if (ua.includes("SamsungBrowser/")) browser = "Samsung Internet";
  else if (ua.includes("OPR/") || ua.includes("Opera")) browser = "Opera";
  else if (ua.includes("Chrome/")) browser = "Google Chrome";
  else if (ua.includes("Safari/")) browser = "Apple Safari";
  else if (ua.includes("Firefox/")) browser = "Mozilla Firefox";
  let os = "Unknown";
  if (ua.includes("Windows NT 10.0")) os = "Windows 10/11";
  else if (ua.includes("Windows")) os = "Windows";
  else if (ua.includes("iPhone")) os = "iOS (iPhone)";
  else if (ua.includes("iPad")) os = "iPadOS";
  else if (ua.includes("Android")) os = "Android";
  else if (ua.includes("Mac OS X")) os = "macOS";
  else if (ua.includes("Linux")) os = "Linux";
  const isTablet = /iPad|Tablet/i.test(ua);
  const isMobile = /Mobi|Android|iPhone|iPod/i.test(ua);
  return { browser, os, deviceType: isTablet ? "Tablet" : isMobile ? "Mobile" : "Desktop" };
}
async function getIPInfo() {
  const info = { ip: "unknown", country: "-", countryCode: "-", region: "-", city: "-", isp: "-", org: "-", asn: "-", timezone: "-" };
  try {
    const r = await fetch("https://ipapi.co/json/");
    const j = await r.json();
    if (j && j.ip) {
      return {
        ip: j.ip, country: j.country_name || "-", countryCode: j.country_code || "-",
        region: j.region || "-", city: j.city || "-", isp: j.org || "-", org: j.org || "-",
        asn: j.asn || "-", timezone: j.timezone || "-"
      };
    }
  } catch {}
  try {
    const r = await fetch("https://api.ipify.org?format=json");
    const j = await r.json();
    if (j?.ip) info.ip = j.ip;
  } catch {}
  return info;
}
function showBlocked() {
  isBlocked = true;
  $("#hubWrap").remove();
  $(".tabbar")?.remove();
  $("#blkOv").hidden = false;
}
async function initVisitor() {
  const ipInfo = await getIPInfo();
  if (ipInfo.ip && ipInfo.ip !== "unknown") {
    try {
      const snap = await getDoc(doc(db, "blocked_ips", ipInfo.ip.replace(/[^a-zA-Z0-9._-]/g, "_")));
      if (snap.exists() && snap.data().blocked !== false) return showBlocked();
    } catch {}
  }
  try {
    let vid = store.get("zinfty_vid");
    if (!vid) {
      vid = crypto.randomUUID ? crypto.randomUUID() : "v_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
      store.set("zinfty_vid", vid);
    }
    const visitCount = (Number(store.get("zinfty_vcnt")) || 0) + 1;
    store.set("zinfty_vcnt", String(visitCount));
    const ua = navigator.userAgent || "";
    const { browser, os, deviceType } = parseUA(ua);
    const ref = await addDoc(collection(db, "visitors"), {
      visitorUuid: vid, visitCount,
      ip: ipInfo.ip, country: ipInfo.country, countryCode: ipInfo.countryCode, region: ipInfo.region,
      city: ipInfo.city, isp: ipInfo.isp, org: ipInfo.org, asn: ipInfo.asn,
      deviceType, os, browser,
      screenResolution: `${screen.width}x${screen.height}`,
      viewportSize: `${innerWidth}x${innerHeight}`,
      pixelRatio: devicePixelRatio || 1,
      colorDepth: screen.colorDepth || 24,
      cpuCores: navigator.hardwareConcurrency || null,
      deviceMemoryGB: navigator.deviceMemory || null,
      maxTouchPoints: navigator.maxTouchPoints || 0,
      language: navigator.language || "-",
      languages: [...(navigator.languages || [])],
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || ipInfo.timezone,
      referrer: document.referrer || "직접 접속 (Direct)",
      entryUrl: location.href,
      userAgent: ua,
      clickedServices: [],
      durationSec: 0,
      visitedAt: serverTimestamp()
    });
    visitorDocId = ref.id;
  } catch (err) {
    console.warn("방문자 로그 기록 건너뜀:", err?.message);
  }
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden" && visitorDocId) {
    const sec = Math.max(1, Math.round((Date.now() - pageEnter) / 1000));
    updateDoc(doc(db, "visitors", visitorDocId), { durationSec: sec }).catch(() => {});
  }
});

// =========================================================
// 로그인 (Google)
// =========================================================
async function login() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    if (isStandalone) return await signInWithRedirect(auth, provider);
    await signInWithPopup(auth, provider);
  } catch (err) {
    const code = err?.code || "";
    if (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment") {
      return signInWithRedirect(auth, provider).catch(() => toast("로그인에 실패했어요."));
    }
    if (code !== "auth/popup-closed-by-user" && code !== "auth/cancelled-popup-request") {
      console.warn(err);
      toast("로그인에 실패했어요. 잠시 후 다시 시도해 주세요.");
    }
  }
}
getRedirectResult(auth).catch(() => {});
onAuthStateChanged(auth, user => {
  state.user = user;
  myCache.ratings = null;
  myCache.feedback = null;
  $$(".nav-avatar").forEach(el => {
    el.innerHTML = user?.photoURL ? `<img src="${esc(user.photoURL)}" alt="" referrerpolicy="no-referrer" />` : "👤";
  });
  updateReplyDot();
  if (user) {
    fetchMyFeedback(user).then(list => {
      if (state.user?.uid !== user.uid) return;
      myCache.feedback = list;
      updateReplyDot();
      if (state.view === "me") renderMe();
    });
  }
  if (state.view === "me") renderMe();
  if ($("#detailDlg").open && detailState.id) loadMyRating(detailState.id);
});

// =========================================================
// 내 정보
// =========================================================
const myCache = { ratings: null, feedback: null };

async function fetchMyFeedback(u) {
  try {
    const snap = await getDocs(query(collection(db, "feedback"), where("uid", "==", u.uid), limit(30)));
    return snap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt));
  } catch { return []; }
}

// 운영진 답변 "안 읽음" 표시 — 마지막으로 본 답변 시각을 기기에 저장
function replySeenKey() { return "zinfty_reply_seen_" + (state.user?.uid || ""); }
function replySeenMs() { return Number(store.get(replySeenKey())) || 0; }
function latestReplyMs(list) {
  return Math.max(0, ...(list || []).filter(f => f.reply).map(f => toMs(f.repliedAt)));
}
function updateReplyDot() {
  const unseen = !!state.user && latestReplyMs(myCache.feedback) > replySeenMs();
  $$('[data-nav="me"]').forEach(a => {
    let d = $(".nav-dot", a);
    if (unseen && !d) {
      d = document.createElement("span");
      d.className = "nav-dot";
      d.setAttribute("aria-label", "새 답변");
      a.append(d);
    } else if (!unseen && d) d.remove();
  });
}
function markRepliesSeen() {
  const ms = latestReplyMs(myCache.feedback);
  if (ms > replySeenMs()) store.set(replySeenKey(), String(ms));
  updateReplyDot();
}

function renderMe() {
  const box = $("#meBox");
  const u = state.user;
  const visits = Number(store.get("zinfty_vcnt")) || 0;
  const favCount = visibleServices().filter(s => state.favorites.has(s.id)).length;

  const profile = u
    ? `<div class="box prof">
         ${u.photoURL ? `<img src="${esc(u.photoURL)}" alt="" referrerpolicy="no-referrer" />` : `<div class="ph">👤</div>`}
         <div class="grow"><div class="nm">${esc(u.displayName || "Zinfty 사용자")}</div><div class="em">${esc(u.email || "")}</div></div>
         <button class="btn" type="button" data-me="logout">로그아웃</button>
       </div>`
    : `<div class="box">
         <div class="prof" style="margin-bottom:14px"><div class="ph">👤</div>
           <div class="grow"><div class="nm">로그인이 필요해요</div><div class="em">로그인하면 서비스에 평점과 후기를 남기고, 내가 보낸 제보의 처리 상태를 확인할 수 있어요.</div></div>
         </div>
         <button class="btn google full" type="button" data-me="login">
           <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
           Google 계정으로 로그인
         </button>
       </div>`;

  const statsBox = `
    <div class="box">
      <h2>📊 나의 이용 현황</h2>
      <div class="stats">
        <div class="stat"><b>${visits.toLocaleString()}</b><span>방문 횟수</span></div>
        <div class="stat"><b>${favCount}</b><span>즐겨찾기</span></div>
        <div class="stat"><b id="myRatingCount">${u ? (myCache.ratings ? myCache.ratings.length : "…") : "-"}</b><span>남긴 평점</span></div>
      </div>
    </div>`;

  const pref = themePref();
  const settingsBox = `
    <div class="box">
      <h2>🎨 화면 테마</h2>
      <div class="seg">
        ${Object.entries(THEMES).map(([k, v]) =>
          `<label><input type="radio" name="theme" value="${k}" ${k === pref ? "checked" : ""} /><span>${v}</span></label>`).join("")}
      </div>
      ${installAvailable() ? `
        <h2 style="margin-top:20px">📲 앱으로 설치</h2>
        <p class="muted" style="margin-bottom:10px">홈 화면에 추가하면 앱처럼 바로 열 수 있어요.</p>
        <button class="btn pri" type="button" data-me="install">앱 설치하기</button>` : ""}
    </div>`;

  let ratingsBox = "", feedbackBox = "";
  const seenBefore = replySeenMs();
  if (u) {
    ratingsBox = `<div class="box"><h2>⭐ 내가 남긴 평점</h2>${
      myCache.ratings === null ? `<p class="muted">불러오는 중…</p>`
      : myCache.ratings.length === 0 ? `<p class="muted">아직 남긴 평점이 없어요. 카드의 💬 버튼으로 평가해 보세요.</p>`
      : `<ul class="list">${myCache.ratings.map(r => `
          <li><span class="t">${esc(r.name)} <span style="color:var(--star)">${"★".repeat(r.score)}</span></span>
          <button class="btn" type="button" data-me="rate" data-id="${esc(r.id)}" style="padding:6px 10px">수정</button></li>`).join("")}</ul>`
    }</div>`;
    feedbackBox = `<div class="box"><h2>📮 내가 보낸 제보</h2>${
      myCache.feedback === null ? `<p class="muted">불러오는 중…</p>`
      : myCache.feedback.length === 0 ? `<p class="muted">보낸 제보가 없어요.</p>`
      : `<ul class="fbl">${myCache.feedback.map(f => {
          const st = f.status in FEEDBACK_STATUS ? f.status : "new";
          const isNew = f.reply && toMs(f.repliedAt) > seenBefore;
          return `
          <li>
            <div class="h">
              <span>${esc(FEEDBACK_TYPES[f.type] || "")} · ${esc(f.serviceName || "허브 전체")} · ${esc(timeAgo(toMs(f.createdAt)))}</span>
              <span class="fst fst-${st}">${esc(FEEDBACK_STATUS[st])}</span>
            </div>
            <div class="m">${esc(f.message)}</div>
            ${f.reply ? `<div class="reply"><b>💬 운영진 답변${isNew ? `<span class="dot" aria-label="새 답변"></span>` : ""}</b><p>${esc(f.reply)}</p></div>` : ""}
          </li>`;
        }).join("")}</ul>`
    }</div>`;
  }

  const supportBox = `
    <div class="box">
      <h2>🛠️ 고객 지원</h2>
      <p class="muted" style="margin-bottom:12px">버그를 발견했거나 바라는 기능이 있다면 알려주세요. 운영진이 직접 확인합니다.</p>
      <div class="row">
        <button class="btn pri" type="button" data-me="feedback" data-type="bug">🐞 버그 제보</button>
        <button class="btn" type="button" data-me="feedback" data-type="idea">💡 기능 제안</button>
      </div>
    </div>`;

  box.innerHTML = profile + statsBox + ratingsBox + feedbackBox + supportBox + settingsBox;
  if (u && myCache.feedback) markRepliesSeen();
  if (u && (myCache.ratings === null || myCache.feedback === null)) loadMyData(u);
}

let loadingMy = false;
async function loadMyData(u) {
  if (loadingMy || !state.loaded) return;
  loadingMy = true;
  try {
    if (myCache.ratings === null) {
      const list = visibleServices();
      const snaps = await Promise.all(list.map(s =>
        getDoc(doc(db, "services", s.id, "ratings", u.uid)).catch(() => null)));
      myCache.ratings = snaps
        .map((snap, i) => snap?.exists() ? { id: list[i].id, name: list[i].name, score: Number(snap.data().score) || 0 } : null)
        .filter(Boolean);
    }
    if (myCache.feedback === null) myCache.feedback = await fetchMyFeedback(u);
  } finally {
    loadingMy = false;
  }
  if (state.user?.uid === u.uid && state.view === "me") renderMe();
}

$("#meBox").addEventListener("click", e => {
  const btn = e.target.closest("[data-me]");
  if (!btn) return;
  const act = btn.dataset.me;
  if (act === "login") login();
  if (act === "logout") signOut(auth).then(() => toast("로그아웃했어요."));
  if (act === "feedback") openFeedback({ type: btn.dataset.type });
  if (act === "rate") openDetail(btn.dataset.id);
  if (act === "install") installApp();
});
$("#meBox").addEventListener("change", e => {
  if (e.target.name === "theme") setTheme(e.target.value);
});

// =========================================================
// 서비스 상세 — 평점 · 후기 · 제보
// =========================================================
const detailDlg = $("#detailDlg");
const detailState = { id: null, myScore: 0, myComment: "", hadRating: false, saving: false };

function openDetail(id) {
  const s = serviceById(id);
  if (!s) return;
  Object.assign(detailState, { id, myScore: 0, myComment: "", hadRating: false, saving: false });
  renderDetail();
  if (!detailDlg.open) detailDlg.showModal();
  loadMyRating(id);
  loadReviews(id);
}
function renderDetail() {
  const s = serviceById(detailState.id);
  if (!s) { detailDlg.close(); return; }
  const r = ratingOf(s);
  const cat = CATEGORIES[s.category];
  const canRate = isOpen(s);
  const u = state.user;

  let rateSection;
  if (!canRate) {
    rateSection = `<p class="muted">서비스가 오픈되면 평가할 수 있어요.</p>`;
  } else if (!u) {
    rateSection = `<p class="muted" style="margin-bottom:10px">평점을 남기려면 로그인이 필요해요.</p>
      <button class="btn google" type="button" data-d="login">Google 계정으로 로그인</button>`;
  } else {
    rateSection = `
      <div class="pick" role="radiogroup" aria-label="별점 선택">
        ${[1, 2, 3, 4, 5].map(n => `<button type="button" role="radio" aria-checked="${detailState.myScore === n}" aria-label="${n}점" data-score="${n}" class="${n <= detailState.myScore ? "on" : ""}">★</button>`).join("")}
      </div>
      <label class="fld">한줄평 (선택)
        <textarea id="rvText" rows="2" maxlength="200" placeholder="이 서비스는 어땠나요?">${esc(detailState.myComment)}</textarea>
        <span class="cnt"><span id="rvCnt">${detailState.myComment.length}</span>/200</span>
      </label>
      <div class="row">
        <button class="btn pri" type="button" data-d="save" ${detailState.myScore ? "" : "disabled"}>${detailState.hadRating ? "평점 수정" : "평점 등록"}</button>
        ${detailState.hadRating ? `<button class="btn warn" type="button" data-d="delete">삭제</button>` : ""}
      </div>`;
  }

  detailDlg.innerHTML = `
    <div class="dlg-in">
      <div class="dlg-h">
        <div class="sib">${logoHTML(s)}</div>
        <div style="min-width:0">
          <h2 id="detailTitle">${esc(s.name)}</h2>
          <div class="bgs" style="justify-content:flex-start;margin-top:4px">${badgesHTML(s)}
            ${cat ? `<span class="bg bg-cat cat-${esc(s.category)}">${cat.icon} ${esc(cat.label)}</span>` : ""}
          </div>
        </div>
        <button class="x" type="button" data-d="close" aria-label="닫기">✕</button>
      </div>
      <p class="sd" style="margin-bottom:8px">${esc(s.description)}</p>
      <p class="muted" style="font-family:monospace">${esc(s.subdomain)}</p>
      <div class="row" style="margin-top:14px">
        ${isOpen(s) ? `<button class="btn pri" type="button" data-d="open" style="flex:1">바로가기 ↗</button>` : ""}
        <button class="btn" type="button" data-d="share" ${isOpen(s) ? "" : `style="flex:1"`}>🔗 공유</button>
      </div>

      <div class="sec">
        <h3>평점</h3>
        ${r.count
          ? `<div class="big-rt"><b>${r.avg.toFixed(1)}</b><span class="stars">${stars(r.avg)}</span><span class="muted">${r.count.toLocaleString()}명 참여</span></div>`
          : `<p class="muted">아직 평가가 없어요. 첫 번째 평가를 남겨주세요!</p>`}
      </div>
      <div class="sec">
        <h3>${u && detailState.hadRating ? "내 평점" : "평가하기"}</h3>
        ${rateSection}
      </div>
      <div class="sec">
        <h3>최근 후기</h3>
        <ul class="rv" id="rvList"><li class="muted">불러오는 중…</li></ul>
      </div>
      <div class="sec">
        <button class="btn full" type="button" data-d="report">🐞 이 서비스 문제 신고 / 의견 보내기</button>
      </div>
    </div>`;
  if (reviewCache.id === detailState.id && reviewCache.html) $("#rvList", detailDlg).innerHTML = reviewCache.html;
}

const reviewCache = { id: null, html: "" };
async function loadReviews(id) {
  try {
    const snap = await getDocs(query(collection(db, "services", id, "ratings"), orderBy("updatedAt", "desc"), limit(10)));
    const items = snap.docs.map(d => d.data()).filter(r => String(r.comment || "").trim());
    reviewCache.id = id;
    reviewCache.html = items.length
      ? items.map(r => `<li><div class="who"><span>${esc(r.displayName || "익명")} <span class="stars">${"★".repeat(Math.max(0, Math.min(5, Number(r.score) || 0)))}</span></span><span>${esc(timeAgo(toMs(r.updatedAt)))}</span></div><p>${esc(r.comment)}</p></li>`).join("")
      : `<li class="muted">아직 작성된 후기가 없어요.</li>`;
  } catch {
    reviewCache.id = id;
    reviewCache.html = `<li class="muted">후기를 불러오지 못했어요.</li>`;
  }
  if (detailDlg.open && detailState.id === id) {
    const el = $("#rvList", detailDlg);
    if (el) el.innerHTML = reviewCache.html;
  }
}
async function loadMyRating(id) {
  const u = state.user;
  if (!u) { renderDetail(); return; }
  try {
    const snap = await getDoc(doc(db, "services", id, "ratings", u.uid));
    if (detailState.id !== id || state.user?.uid !== u.uid) return;
    if (snap.exists()) {
      const d = snap.data();
      Object.assign(detailState, { myScore: Number(d.score) || 0, myComment: d.comment || "", hadRating: true });
    } else {
      Object.assign(detailState, { myScore: 0, myComment: "", hadRating: false });
    }
  } catch {}
  if (detailDlg.open) renderDetail();
}

async function saveRating() {
  const u = state.user;
  const id = detailState.id;
  const score = detailState.myScore;
  if (!u || !id || !score || detailState.saving) return;
  const comment = ($("#rvText", detailDlg)?.value || "").trim().slice(0, 200);
  detailState.saving = true;
  const saveBtn = $('[data-d="save"]', detailDlg);
  if (saveBtn) saveBtn.disabled = true;
  try {
    const ratingRef = doc(db, "services", id, "ratings", u.uid);
    const serviceRef = doc(db, "services", id);
    await runTransaction(db, async tx => {
      const prev = await tx.get(ratingRef);
      const oldScore = prev.exists() ? Number(prev.data().score) || 0 : 0;
      const data = { score, comment, displayName: maskName(u.displayName), updatedAt: serverTimestamp() };
      if (prev.exists()) tx.update(ratingRef, data);
      else tx.set(ratingRef, { ...data, uid: u.uid, createdAt: serverTimestamp() });
      tx.update(serviceRef, {
        ratingSum: increment(score - oldScore),
        ratingCount: increment(prev.exists() ? 0 : 1)
      });
    });
    Object.assign(detailState, { myComment: comment, hadRating: true });
    myCache.ratings = null;
    toast("평점을 저장했어요. 고마워요! ⭐");
    loadReviews(id);
  } catch (err) {
    console.warn(err);
    toast("평점 저장에 실패했어요.");
  } finally {
    detailState.saving = false;
    if (detailDlg.open && detailState.id === id) renderDetail();
  }
}
async function deleteRating() {
  const u = state.user;
  const id = detailState.id;
  if (!u || !id || detailState.saving) return;
  if (!confirm("내 평점과 후기를 삭제할까요?")) return;
  detailState.saving = true;
  try {
    const ratingRef = doc(db, "services", id, "ratings", u.uid);
    await runTransaction(db, async tx => {
      const prev = await tx.get(ratingRef);
      if (!prev.exists()) return;
      const oldScore = Number(prev.data().score) || 0;
      tx.delete(ratingRef);
      tx.update(doc(db, "services", id), { ratingSum: increment(-oldScore), ratingCount: increment(-1) });
    });
    Object.assign(detailState, { myScore: 0, myComment: "", hadRating: false });
    myCache.ratings = null;
    toast("평점을 삭제했어요.");
    loadReviews(id);
  } catch (err) {
    console.warn(err);
    toast("삭제에 실패했어요.");
  } finally {
    detailState.saving = false;
    if (detailDlg.open && detailState.id === id) renderDetail();
  }
}

detailDlg.addEventListener("click", e => {
  if (e.target === detailDlg) return detailDlg.close(); // 바깥(배경) 클릭
  const star = e.target.closest("[data-score]");
  if (star) {
    detailState.myComment = $("#rvText", detailDlg)?.value ?? detailState.myComment;
    detailState.myScore = Number(star.dataset.score);
    renderDetail();
    $(`[data-score="${detailState.myScore}"]`, detailDlg)?.focus();
    return;
  }
  const act = e.target.closest("[data-d]")?.dataset.d;
  const s = serviceById(detailState.id);
  if (act === "close") detailDlg.close();
  if (act === "login") login();
  if (act === "save") saveRating();
  if (act === "delete") deleteRating();
  if (act === "open" && s) openService(s);
  if (act === "share" && s) shareService(s);
  if (act === "report" && s) { detailDlg.close(); openFeedback({ serviceId: s.id, type: "bug" }); }
});
detailDlg.addEventListener("input", e => {
  if (e.target.id === "rvText") {
    detailState.myComment = e.target.value;
    const c = $("#rvCnt", detailDlg);
    if (c) c.textContent = e.target.value.length;
  }
});
detailDlg.addEventListener("close", () => { detailState.id = null; });

// 공유 링크: 허브 주소 + ?s=서비스ID → 열면 그 서비스 상세창이 바로 뜸
function shareUrl(s) {
  const u = new URL(location.href);
  u.hash = "";
  u.search = "";
  u.searchParams.set("s", s.id);
  return u.toString();
}
async function shareService(s) {
  const url = shareUrl(s);
  if (navigator.share) {
    try {
      await navigator.share({ title: `${s.name} — Zinfty`, text: s.description ? `${s.name} · ${s.description}` : s.name, url });
      return;
    } catch (err) {
      if (err?.name === "AbortError") return; // 사용자가 공유 창을 닫음
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast("링크를 복사했어요. 원하는 곳에 붙여넣어 주세요.");
  } catch {
    window.prompt("아래 링크를 복사해 주세요.", url);
  }
}
let pendingSharedId = new URLSearchParams(location.search).get("s");

// =========================================================
// 피드백 / 버그 제보
// =========================================================
const fbDlg = $("#fbDlg");

function openFeedback({ serviceId = "", type = "bug" } = {}) {
  const services = visibleServices();
  fbDlg.innerHTML = `
    <form class="dlg-in" id="fbForm" novalidate>
      <div class="dlg-h">
        <h2 id="fbTitle">📮 피드백 · 버그 제보</h2>
        <button class="x" type="button" data-f="close" aria-label="닫기">✕</button>
      </div>
      <div class="fld">종류
        <div class="seg">
          ${Object.entries(FEEDBACK_TYPES).map(([k, v]) =>
            `<label><input type="radio" name="type" value="${k}" ${k === type ? "checked" : ""} /><span>${v}</span></label>`).join("")}
        </div>
      </div>
      <label class="fld">대상 서비스
        <select name="service">
          <option value="">허브 전체 (이 페이지)</option>
          ${services.map(s => `<option value="${esc(s.id)}" ${s.id === serviceId ? "selected" : ""}>${esc(s.name)}</option>`).join("")}
        </select>
      </label>
      <label class="fld">내용
        <textarea name="message" rows="5" maxlength="1000" required placeholder="어떤 문제가 있었나요? 언제, 어떤 화면에서, 무엇을 눌렀을 때 생겼는지 적어주시면 큰 도움이 돼요."></textarea>
        <span class="cnt"><span data-f="cnt">0</span>/1000</span>
      </label>
      <label class="fld">답변 받을 연락처 (선택)
        <input name="contact" maxlength="100" placeholder="이메일 등" value="${esc(state.user?.email || "")}" />
      </label>
      <p class="muted" style="margin-bottom:14px">브라우저·OS 정보가 함께 전송돼 문제 해결에 쓰여요.${state.user ? "" : " 로그인하면 ‘내 정보’에서 처리 상태를 볼 수 있어요."}</p>
      <button class="btn pri full" type="submit">보내기</button>
    </form>`;
  if (!fbDlg.open) fbDlg.showModal();
  setTimeout(() => $("textarea", fbDlg)?.focus(), 50);
}

fbDlg.addEventListener("click", e => {
  if (e.target === fbDlg || e.target.closest('[data-f="close"]')) fbDlg.close();
});
fbDlg.addEventListener("input", e => {
  if (e.target.name === "message") $('[data-f="cnt"]', fbDlg).textContent = e.target.value.length;
});
fbDlg.addEventListener("submit", async e => {
  e.preventDefault();
  const form = e.target;
  const btn = $('button[type="submit"]', form);
  const fd = new FormData(form);
  const message = String(fd.get("message") || "").trim();
  if (message.length < 5) { toast("내용을 5자 이상 적어주세요."); return; }

  const last = Number(store.get("zinfty_fb_last")) || 0;
  if (Date.now() - last < FEEDBACK_COOLDOWN_MS) {
    toast(`잠시 후 다시 보내주세요. (${Math.ceil((FEEDBACK_COOLDOWN_MS - (Date.now() - last)) / 1000)}초)`);
    return;
  }
  const type = FEEDBACK_TYPES[fd.get("type")] ? String(fd.get("type")) : "other";
  const svc = serviceById(String(fd.get("service") || ""));
  const ua = navigator.userAgent || "";
  const { browser, os, deviceType } = parseUA(ua);

  btn.disabled = true;
  btn.textContent = "보내는 중…";
  try {
    await addDoc(collection(db, "feedback"), {
      type,
      message: message.slice(0, 1000),
      contact: String(fd.get("contact") || "").trim().slice(0, 100),
      serviceId: svc ? svc.id : "",
      serviceName: svc ? String(svc.name || "").slice(0, 50) : "",
      uid: state.user?.uid || null,
      visitorUuid: store.get("zinfty_vid") || "",
      browser, os, deviceType,
      viewport: `${innerWidth}x${innerHeight}`,
      pageUrl: location.href.slice(0, 300),
      status: "new",
      createdAt: serverTimestamp()
    });
    store.set("zinfty_fb_last", String(Date.now()));
    myCache.feedback = null;
    fbDlg.close();
    toast("소중한 의견 고마워요! 확인 후 반영할게요 🙏");
    if (state.view === "me") renderMe();
  } catch (err) {
    console.warn(err);
    toast("전송에 실패했어요. 잠시 후 다시 시도해 주세요.");
    btn.disabled = false;
    btn.textContent = "보내기";
  }
});

// =========================================================
// 실시간 데이터
// =========================================================
onSnapshot(collection(db, "services"), snap => {
  state.services = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  state.loaded = true;
  state.loadError = null;
  renderAll();
  if (pendingSharedId) {
    const id = pendingSharedId;
    pendingSharedId = null;
    history.replaceState(null, "", location.pathname + location.hash);
    if (serviceById(id)) openDetail(id);
  }
  if (detailDlg.open && detailState.id) {
    // 평점 집계가 바뀌면 상세창도 갱신 (입력 중인 한줄평은 유지)
    detailState.myComment = $("#rvText", detailDlg)?.value ?? detailState.myComment;
    renderDetail();
  }
}, err => {
  console.error("서비스 데이터 로드 실패:", err);
  state.loadError = err;
  renderAll();
});

onSnapshot(doc(db, "settings", "hub"), snap => {
  const bar = $("#ntcBar");
  if (!bar) return;
  const d = snap.exists() ? snap.data() : null;
  if (d?.noticeActive && d.noticeText) {
    bar.textContent = "📢 " + d.noticeText;
    bar.hidden = false;
  } else {
    bar.hidden = true;
  }
}, () => {});

showView(viewFromHash());
initVisitor();
