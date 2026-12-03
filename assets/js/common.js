/* ===== VoteHub 공통 모듈: API · UI 헬퍼 ===== */
(function () {
  const CFG = window.APP_CONFIG || {};

  function gasUrl() {
    const local = localStorage.getItem('vh_gas_url');
    const url = (CFG.GAS_URL && CFG.GAS_URL.startsWith('https://')) ? CFG.GAS_URL : local;
    return url || '';
  }

  async function api(action, data = {}, opts = {}) {
    const url = gasUrl();
    if (!url) { showSetup(); throw new Error('서버 URL이 설정되지 않았습니다.'); }
    const payload = Object.assign({ action }, data);
    let res;
    try {
      res = await fetch(url, {
        method: 'POST', redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // CORS preflight 회피
        body: JSON.stringify(payload)
      });
    } catch (e) {
      showDiagnose(url);
      throw new Error('서버에 연결할 수 없습니다. 네트워크를 확인해 주세요.');
    }
    let json;
    try { json = await res.json(); } catch (e) { throw new Error('서버 응답을 해석할 수 없습니다. (배포 설정: 액세스 권한 "모든 사용자" 확인)'); }
    if (!json.ok) {
      const err = new Error(String(json.error || '오류').replace(/^(AUTH|PWCHANGE): /, ''));
      err.code = /^AUTH:/.test(json.error) ? 'AUTH' : /^PWCHANGE:/.test(json.error) ? 'PWCHANGE' : '';
      throw err;
    }
    return json.data;
  }

  /** 연결 실패 시 원인 진단 안내 (CORS 실패는 브라우저가 원인을 숨기므로 직접 열어보게 함) */
  let diagShown = false;
  function showDiagnose(url) {
    if (diagShown || !navigator.onLine) return;
    diagShown = true;
    modal({
      title: '⚠️ 서버 연결 진단', wide: true,
      html: `<p>투표 서버(Google Apps Script)의 응답을 읽지 못했습니다. 아래 버튼으로 서버 주소를 <b>직접 열어</b> 화면을 확인하세요.</p>
        <p><a class="btn primary" href="${esc(url)}" target="_blank" rel="noopener">🔗 서버 주소 새 탭에서 열기</a></p>
        <div class="table-wrap" style="max-height:none"><table>
          <tr><th>새 탭에 보이는 화면</th><th>원인 · 해결</th></tr>
          <tr><td><code>{"ok":true,"data":{"service":"VoteHub"…</code></td><td>서버 정상. 이 페이지를 <b>새로고침(Ctrl+Shift+R)</b> 해 보세요.</td></tr>
          <tr><td>Google 로그인 / 계정 선택 화면</td><td>배포 → 배포 관리 → ✏️ → <b>액세스 권한: 모든 사용자</b>, <b>실행 사용자: 나</b> → 새 버전으로 배포</td></tr>
          <tr><td>"승인 필요" / Authorization is required</td><td>Apps Script 편집기에서 <b>setup 함수를 실행</b>하고 권한을 승인</td></tr>
          <tr><td>"Script function not found: doGet"</td><td>Code.gs 저장 후 <b>새 버전</b>으로 다시 배포</td></tr>
          <tr><td>"파일을 열 수 없습니다" / 404</td><td>URL이 잘못됨. 배포 관리에서 <b>…/exec</b> 로 끝나는 웹 앱 URL 재확인</td></tr>
        </table></div>`
    });
  }

  function showSetup() {
    if (document.getElementById('setup-banner')) return;
    const div = document.createElement('div');
    div.id = 'setup-banner';
    div.className = 'setup-banner';
    div.innerHTML = `<b>⚙️ 서버 미연결</b> assets/js/config.js 의 GAS_URL 을 설정하거나, 테스트용 URL을 입력하세요.
      <input id="setup-url" placeholder="https://script.google.com/macros/s/.../exec">
      <button class="btn sm" id="setup-save">저장</button>`;
    document.body.prepend(div);
    div.querySelector('#setup-save').onclick = () => {
      const v = div.querySelector('#setup-url').value.trim();
      if (!/^https:\/\/script\.google(usercontent)?\.com\//.test(v)) return toast('올바른 GAS URL이 아닙니다.', 'error');
      localStorage.setItem('vh_gas_url', v); location.reload();
    };
  }

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function toast(msg, type = 'info', ms = 3000) {
    let wrap = $('#toast-wrap');
    if (!wrap) { wrap = document.createElement('div'); wrap.id = 'toast-wrap'; document.body.appendChild(wrap); }
    const t = document.createElement('div');
    t.className = 'toast ' + type;
    t.textContent = msg;
    wrap.appendChild(t);
    requestAnimationFrame(() => t.classList.add('show'));
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, ms);
  }

  /** 모달: html 내용 + 버튼 배열 [{label, cls, value}] → Promise(value) */
  function modal({ title = '', html = '', buttons = [{ label: '확인', cls: 'primary', value: true }], wide = false, onOpen } = {}) {
    return new Promise((resolve) => {
      const bg = document.createElement('div');
      bg.className = 'modal-bg';
      bg.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
        ${title ? `<div class="modal-head"><h3>${esc(title)}</h3><button class="icon-btn" data-x>✕</button></div>` : ''}
        <div class="modal-body">${html}</div>
        <div class="modal-foot">${buttons.map((b, i) => `<button class="btn ${b.cls || ''}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div>
      </div>`;
      document.body.appendChild(bg);
      requestAnimationFrame(() => bg.classList.add('show'));
      const close = (v) => { bg.classList.remove('show'); setTimeout(() => bg.remove(), 200); resolve(v); };
      bg.addEventListener('click', async (e) => {
        if (e.target === bg || e.target.hasAttribute('data-x')) return close(null);
        const i = e.target.getAttribute('data-i');
        if (i === null) return;
        const b = buttons[Number(i)];
        if (b.validate) { const ok = await b.validate(bg); if (!ok) return; }
        close(typeof b.value === 'function' ? b.value(bg) : b.value);
      });
      if (onOpen) onOpen(bg);
    });
  }

  const confirmBox = (msg, { title = '확인', ok = '확인', danger = false } = {}) =>
    modal({ title, html: `<p class="pre">${esc(msg)}</p>`, buttons: [{ label: '취소', value: false }, { label: ok, cls: danger ? 'danger' : 'primary', value: true }] });

  async function withBusy(btn, fn) {
    if (btn && btn.disabled) return;
    const label = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>' + label; }
    try { return await fn(); }
    catch (e) { toast(e.message, 'error', 4500); throw e; }
    finally { if (btn) { btn.disabled = false; btn.innerHTML = label; } }
  }

  const pad = (n) => String(n).padStart(2, '0');
  function fmtDate(ms) {
    if (!ms) return '-';
    const d = new Date(Number(ms));
    return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function toLocalInput(ms) {
    if (!ms) return '';
    const d = new Date(Number(ms));
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  const fromLocalInput = (v) => (v ? new Date(v).getTime() : 0);

  function remain(ms) {
    let s = Math.max(0, Math.floor((ms - Date.now()) / 1000));
    const d = Math.floor(s / 86400); s %= 86400;
    const h = Math.floor(s / 3600); s %= 3600;
    const m = Math.floor(s / 60); s %= 60;
    return (d ? d + '일 ' : '') + `${pad(h)}:${pad(m)}:${pad(s)}`;
  }

  const STATUS = {
    draft: { label: '준비중', cls: 'gray' }, upcoming: { label: '시작 전', cls: 'blue' },
    open: { label: '투표 진행중', cls: 'green' }, closed: { label: '투표 종료', cls: 'red' }
  };
  const TYPE = { single: '단일 선택', multi: '복수 선택', approval: '찬반 투표' };
  const statusBadge = (s) => `<span class="badge ${STATUS[s]?.cls || 'gray'}">${STATUS[s]?.label || s}</span>`;
  const modeBadge = (e) => e.ballotMode === 'named'
    ? `<span class="badge amber" title="유권자의 이름과 선택이 함께 기록됩니다">🪪 기명${e.namedVisibility === 'public' ? '·공개' : ''}</span>`
    : `<span class="badge purple" title="누가 누구에게 투표했는지 기록하지 않습니다">🔒 비밀투표</span>`;

  function avatar(c, size = 56) {
    const colors = ['#6366f1', '#ec4899', '#f59e0b', '#10b981', '#06b6d4', '#8b5cf6', '#ef4444', '#84cc16'];
    const ch = String(c.name || '?').trim().charAt(0) || '?';
    const col = colors[(String(c.number || c.name).charCodeAt(0) || 0) % colors.length];
    if (c.photo) {
      // 사진 주소가 깨졌을 때 이니셜 원형으로 대체
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="${col}"/><text x="50" y="50" dy=".36em" text-anchor="middle" font-size="44" font-weight="800" fill="white" font-family="sans-serif">${esc(ch)}</text></svg>`;
      const fb = 'data:image/svg+xml,' + encodeURIComponent(svg);
      return `<img class="avatar" style="width:${size}px;height:${size}px" src="${esc(c.photo)}" alt="" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='${fb}'">`;
    }
    return `<div class="avatar ph" style="width:${size}px;height:${size}px;background:${col};font-size:${size * 0.42}px">${esc(ch)}</div>`;
  }

  /* ---------- CSV ---------- */
  function parseCSV(text) {
    text = text.replace(/^﻿/, '');
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(cur); cur = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cur); rows.push(row); row = []; cur = '';
      } else cur += c;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows.filter((r) => r.some((x) => String(x).trim() !== ''));
  }

  /** 엑셀에서 저장한 CSV(CP949/EUC-KR)도 자동 인식 */
  async function readTextAuto(file) {
    const buf = await file.arrayBuffer();
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
    catch (e) { return new TextDecoder('euc-kr').decode(buf); }
  }

  function downloadCSV(filename, rows) {
    const csv = rows.map((r) => r.map((v) => {
      const s = String(v ?? '');
      return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }).join(',')).join('\r\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }); // BOM: 엑셀 한글 깨짐 방지
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename; a.style.display = 'none';
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  /** 이미지 → 정사각 리사이즈 JPEG dataURL (시트 셀 용량 제한 대응) */
  function resizeImage(file, size = 240, quality = 0.78) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const cv = document.createElement('canvas'); cv.width = cv.height = size;
        const ctx = cv.getContext('2d');
        const s = Math.min(img.width, img.height);
        ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
        let q = quality, out = cv.toDataURL('image/jpeg', q);
        while (out.length > 45000 && q > 0.3) { q -= 0.1; out = cv.toDataURL('image/jpeg', q); }
        resolve(out);
      };
      img.onerror = () => reject(new Error('이미지를 불러올 수 없습니다.'));
      img.src = URL.createObjectURL(file);
    });
  }

  function brand() {
    $$('[data-app-name]').forEach((el) => (el.textContent = CFG.APP_NAME || 'VoteHub'));
    $$('[data-app-tagline]').forEach((el) => (el.textContent = CFG.APP_TAGLINE || ''));
  }
  document.addEventListener('DOMContentLoaded', () => { brand(); if (!gasUrl()) showSetup(); });

  window.VH = { api, esc, $, $$, toast, modal, confirmBox, withBusy, fmtDate, toLocalInput, fromLocalInput, remain,
    STATUS, TYPE, statusBadge, modeBadge, avatar, parseCSV, readTextAuto, downloadCSV, resizeImage, gasUrl };
})();
