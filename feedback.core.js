// Zinfty Admin — 피드백 · 평점 관리
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, doc, getDoc, getDocs, updateDoc, deleteDoc, onSnapshot,
  query, orderBy, limit, increment, runTransaction, serverTimestamp, deleteField
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const app = initializeApp({
  apiKey: "AIzaSyACPThFj93lZ__x6OjIsNQaifL9LAEleGw",
  authDomain: "zinfty.firebaseapp.com",
  projectId: "zinfty",
  storageBucket: "zinfty.firebasestorage.app",
  messagingSenderId: "858644844927",
  appId: "1:858644844927:web:43427e13c7c01a8f288a4a"
});
const auth = getAuth(app);
const db = getFirestore(app);

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
const toMs = t => (t && typeof t.toMillis === "function") ? t.toMillis() : 0;
const fmt = t => { const ms = toMs(t); return ms ? new Date(ms).toLocaleString("ko-KR") : "-"; };

const TYPES = { bug: "🐞 버그", idea: "💡 개선 제안", other: "💬 기타" };
const STATUS = { new: "접수됨", progress: "처리 중", done: "완료" };

let feedback = [];
let services = [];
let unsubs = [];

// ---------- 로그인 / 권한 ----------
$("#loginBtn").addEventListener("click", () => {
  const p = new GoogleAuthProvider();
  p.setCustomParameters({ prompt: "select_account" });
  signInWithPopup(auth, p).catch(err => {
    if (err?.code !== "auth/popup-closed-by-user") $("#gateMsg").innerHTML = `<span class="err">로그인 실패: ${esc(err?.code || err?.message)}</span>`;
  });
});
$("#logoutBtn").addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, async user => {
  unsubs.forEach(u => u()); unsubs = [];
  $("#panel").hidden = true;
  $("#gate").hidden = false;
  $("#logoutBtn").hidden = !user;
  $("#who").textContent = user?.email || "";
  if (!user) return;
  let ok = false;
  try {
    const snap = await getDoc(doc(db, "admins", String(user.email || "").toLowerCase()));
    ok = snap.exists() && snap.data().active !== false && snap.data().enabled !== false;
  } catch {}
  if (!ok) {
    $("#gateMsg").innerHTML = `<span class="err">${esc(user.email)} 계정은 관리자 화이트리스트에 없습니다.</span>`;
    return;
  }
  $("#gate").hidden = true;
  $("#panel").hidden = false;
  start();
});

function start() {
  unsubs.push(onSnapshot(query(collection(db, "feedback"), orderBy("createdAt", "desc"), limit(500)), snap => {
    feedback = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderFeedback();
  }, err => { $("#fbList").innerHTML = `<div class="empty err">불러오기 실패: ${esc(err.code)} — 보안 규칙을 확인하세요.</div>`; }));

  unsubs.push(onSnapshot(collection(db, "services"), snap => {
    services = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (Number(a.order) || 999) - (Number(b.order) || 999));
    const sel = $("#fService"), cur = sel.value;
    sel.innerHTML = `<option value="">전체 서비스</option><option value="__hub">허브 전체</option>` +
      services.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("");
    sel.value = cur;
    renderRatings();
  }));
}

// ---------- 탭 ----------
$$(".tab").forEach(t => t.addEventListener("click", () => {
  $$(".tab").forEach(x => x.classList.toggle("on", x === t));
  $$("[data-pane]").forEach(p => { p.hidden = p.dataset.pane !== t.dataset.tab; });
}));

// ---------- 피드백 ----------
["#fStatus", "#fType", "#fService", "#fSearch"].forEach(s => $(s).addEventListener("input", renderFeedback));

function renderFeedback() {
  const st = $("#fStatus").value, ty = $("#fType").value, sv = $("#fService").value;
  const q = $("#fSearch").value.trim().toLowerCase();
  const count = k => feedback.filter(f => (f.status || "new") === k).length;
  $("#fbStats").innerHTML =
    `<div class="stat"><b>${feedback.length}</b>전체</div>` +
    Object.entries(STATUS).map(([k, v]) => `<div class="stat"><b>${count(k)}</b>${v}</div>`).join("");

  const list = feedback.filter(f =>
    (!st || (f.status || "new") === st) &&
    (!ty || f.type === ty) &&
    (!sv || (sv === "__hub" ? !f.serviceId : f.serviceId === sv)) &&
    (!q || `${f.message} ${f.contact}`.toLowerCase().includes(q)));

  // 실시간 갱신으로 다시 그려도 작성 중인 답변과 펼친 상태는 유지
  const drafts = new Map($$("[data-rtext]").map(t => [t.dataset.rtext, t.value]));
  const opened = new Set($$("details.rpl[open]").map(d => d.dataset.for));

  $("#fbList").innerHTML = list.length ? list.map(f => {
    const status = STATUS[f.status] ? f.status : "new";
    return `
    <div class="fb t-${esc(f.type)} s-${status}">
      <div class="top">
        <span>${esc(TYPES[f.type] || f.type)}</span>
        <span class="pill p-${status}">${STATUS[status]}</span>
        <span>· ${esc(f.serviceName || "허브 전체")}</span>
        <span style="margin-left:auto">${fmt(f.createdAt)}</span>
      </div>
      <div class="msg">${esc(f.message)}</div>
      <div class="meta">
        ${f.contact ? `연락처: ${esc(f.contact)} · ` : ""}${f.uid ? "로그인 사용자 · " : "비로그인 · "}${esc(f.os)} / ${esc(f.browser)} / ${esc(f.deviceType)} ${esc(f.viewport)}<br>${esc(f.pageUrl)}
      </div>
      ${f.reply ? `
      <div class="rep">
        <div class="rh">💬 운영진 답변 <span>${esc(f.repliedBy || "")} · ${fmt(f.repliedAt)}</span></div>
        <div class="rb">${esc(f.reply)}</div>
      </div>` : ""}
      <details class="rpl" data-for="${esc(f.id)}">
        <summary>${f.reply ? "✏️ 답변 수정" : "💬 답변 달기"}</summary>
        ${f.uid ? "" : `<p class="hint">비로그인 제보라 사용자가 사이트에서 답변을 볼 수 없어요.${f.contact ? " 연락처로 직접 답해 주세요." : ""}</p>`}
        <textarea data-rtext="${esc(f.id)}" maxlength="1000" rows="3" placeholder="사용자의 ‘내 정보’에 표시돼요.">${esc(f.reply || "")}</textarea>
        <div class="acts">
          <button class="btn sm pri" data-fid="${esc(f.id)}" data-reply="save">답변 저장</button>
          ${status !== "done" ? `<button class="btn sm" data-fid="${esc(f.id)}" data-reply="done">저장 + 완료 처리</button>` : ""}
          ${f.reply ? `<button class="btn sm del" data-fid="${esc(f.id)}" data-reply="clear">답변 삭제</button>` : ""}
        </div>
      </details>
      <div class="acts">
        ${Object.entries(STATUS).filter(([k]) => k !== status).map(([k, v]) =>
          `<button class="btn sm" data-fid="${esc(f.id)}" data-set="${k}">${v}(으)로</button>`).join("")}
        <button class="btn sm del" data-fid="${esc(f.id)}" data-del="1">삭제</button>
      </div>
    </div>`;
  }).join("") : `<div class="empty">해당하는 제보가 없습니다.</div>`;

  $$("[data-rtext]").forEach(t => { if (drafts.has(t.dataset.rtext)) t.value = drafts.get(t.dataset.rtext); });
  $$("details.rpl").forEach(d => { if (opened.has(d.dataset.for)) d.open = true; });
}

$("#fbList").addEventListener("click", async e => {
  const b = e.target.closest("[data-fid]");
  if (!b) return;
  const ref = doc(db, "feedback", b.dataset.fid);
  try {
    if (b.dataset.reply) {
      const who = auth.currentUser?.email || "";
      const fid = CSS.escape(b.dataset.fid);
      if (b.dataset.reply === "clear") {
        if (!confirm("답변을 삭제할까요?")) return;
        await updateDoc(ref, { reply: deleteField(), repliedBy: deleteField(), repliedAt: deleteField() });
        return;
      }
      const text = ($(`[data-rtext="${fid}"]`)?.value || "").trim();
      if (!text) { alert("답변 내용을 입력하세요."); return; }
      const data = { reply: text.slice(0, 1000), repliedBy: who, repliedAt: serverTimestamp() };
      if (b.dataset.reply === "done") Object.assign(data, { status: "done", handledBy: who, handledAt: serverTimestamp() });
      b.disabled = true;
      const box = $(`details.rpl[data-for="${fid}"]`);
      if (box) box.open = false;
      await updateDoc(ref, data);
      return;
    }
    if (b.dataset.del) {
      if (!confirm("이 제보를 삭제할까요?")) return;
      await deleteDoc(ref);
    } else {
      await updateDoc(ref, { status: b.dataset.set, handledBy: auth.currentUser?.email || "", handledAt: serverTimestamp() });
    }
  } catch (err) { alert("실패: " + (err.code || err.message)); }
});

// ---------- 평점 ----------
function renderRatings() {
  $("#rtTable").innerHTML = services.map(s => {
    const n = Number(s.ratingCount) || 0;
    const avg = n ? (Number(s.ratingSum) || 0) / n : 0;
    return `<tr>
      <td><b>${esc(s.name)}</b><br><span style="color:var(--mut);font-size:.78rem">${esc(s.subdomain)}</span></td>
      <td>${n ? `<span class="stars">★</span> ${avg.toFixed(2)}` : "-"}</td>
      <td>${n}</td>
      <td>${(Number(s.clicks) || 0).toLocaleString()}</td>
      <td>${n ? `<button class="btn sm" data-rv="${esc(s.id)}">후기 보기</button>` : ""}</td>
    </tr>`;
  }).join("") || `<tr><td colspan="5" class="empty">서비스가 없습니다.</td></tr>`;
}

let openRv = null;
$("#rtTable").addEventListener("click", e => {
  const b = e.target.closest("[data-rv]");
  if (b) loadReviews(b.dataset.rv);
});

async function loadReviews(sid) {
  openRv = sid;
  const s = services.find(x => x.id === sid);
  $("#rvCard").hidden = false;
  $("#rvTitle").textContent = `${s?.name || sid} — 후기`;
  $("#rvList").innerHTML = `<div class="empty">불러오는 중…</div>`;
  try {
    const snap = await getDocs(query(collection(db, "services", sid, "ratings"), orderBy("updatedAt", "desc"), limit(200)));
    if (openRv !== sid) return;
    $("#rvList").innerHTML = snap.empty ? `<div class="empty">후기가 없습니다.</div>` : `<table><tbody>${snap.docs.map(d => {
      const r = d.data();
      return `<tr>
        <td class="stars">${"★".repeat(Math.max(0, Math.min(5, Number(r.score) || 0)))}</td>
        <td style="width:100%;white-space:pre-wrap;overflow-wrap:anywhere">${esc(r.comment) || `<span style="color:var(--mut)">(내용 없음)</span>`}<br><span style="color:var(--mut);font-size:.76rem">${esc(r.displayName)} · ${fmt(r.updatedAt)}</span></td>
        <td><button class="btn sm del" data-rdel="${esc(d.id)}">삭제</button></td>
      </tr>`;
    }).join("")}</tbody></table>`;
  } catch (err) {
    $("#rvList").innerHTML = `<div class="empty err">불러오기 실패: ${esc(err.code)}</div>`;
  }
}

$("#rvList").addEventListener("click", async e => {
  const b = e.target.closest("[data-rdel]");
  if (!b || !openRv) return;
  if (!confirm("이 후기를 삭제할까요? (평균 점수도 함께 재계산됩니다)")) return;
  const sid = openRv;
  const ratingRef = doc(db, "services", sid, "ratings", b.dataset.rdel);
  try {
    await runTransaction(db, async tx => {
      const r = await tx.get(ratingRef);
      if (!r.exists()) return;
      tx.delete(ratingRef);
      tx.update(doc(db, "services", sid), { ratingSum: increment(-(Number(r.data().score) || 0)), ratingCount: increment(-1) });
    });
    loadReviews(sid);
  } catch (err) { alert("실패: " + (err.code || err.message)); }
});
