/* ===== VoteHub 관리자 콘솔 ===== */
(function () {
  const { api, esc, $, $$, toast, modal, confirmBox, withBusy, fmtDate, toLocalInput, fromLocalInput, remain,
    statusBadge, modeBadge, avatar, TYPE, parseCSV, readTextAuto, downloadCSV, resizeImage } = VH;
  const app = $('#app');
  const A = {
    get token() { return localStorage.getItem('vh_admin_token'); },
    set token(v) { v ? localStorage.setItem('vh_admin_token', v) : localStorage.removeItem('vh_admin_token'); },
    me: null, timer: null, election: null, voters: [], gen: 0
  };
  const call = async (action, data = {}) => {
    try { return await api(action, Object.assign({ token: A.token }, data)); }
    catch (e) { if (e.code === 'AUTH') { A.token = null; A.me = null; location.hash = '#/login'; } throw e; }
  };
  const pct = (x) => (Math.round((x || 0) * 1000) / 10) + '%';
  const voterUrl = (e) => new URL(`index.html#/e/${e.orgId}/${e.electionId}`, location.href.split('#')[0].replace(/[^/]*$/, '')).href;

  window.addEventListener('hashchange', route);
  document.addEventListener('DOMContentLoaded', route);

  async function route() {
    A.gen++;
    clearInterval(A.timer);
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
    if (!A.token) { renderWho(); return viewAuth(parts[0] === 'signup' ? 'signup' : 'login'); }
    if (!A.me) {
      try { A.me = await call('adminMe'); } catch (e) { return; }
    }
    renderWho();
    window.scrollTo(0, 0);
    if (parts[0] === 'new') return viewSettings(null);
    if (parts[0] === 'e' && parts[1]) return viewElection(parts[1], parts[2] || 'overview');
    if (parts[0] === 'account') return viewAccount();
    return viewDashboard();
  }

  function renderWho() {
    const w = $('#who');
    if (!A.me) { w.innerHTML = `<a class="btn sm ghost" href="index.html">투표 페이지</a>`; return; }
    w.innerHTML = `<span class="muted">${esc(A.me.orgName)} · <b>${esc(A.me.name)}</b></span>
      <a class="btn sm ghost" href="#/account">계정</a><button class="btn sm" id="logout">로그아웃</button>`;
    $('#logout').onclick = async () => { try { await call('adminLogout'); } catch (e) { } A.token = null; A.me = null; location.hash = '#/login'; route(); };
  }

  /* ============================ 인증 ============================ */
  function viewAuth(mode) {
    app.innerHTML = `<div class="narrow" style="max-width:440px;margin-top:30px">
      <div style="text-align:center" class="mb"><div class="logo" style="justify-content:center;font-size:24px"><span class="mark">🗳</span>관리자 콘솔</div>
      <p class="muted small mt">선거를 만들고, 유권자 명부를 관리하고, 개표 결과를 발표하세요.</p></div>
      <div class="card">
        <div class="seg" style="width:100%;display:flex"><button class="grow ${mode === 'login' ? 'on' : ''}" data-m="login">로그인</button><button class="grow ${mode === 'signup' ? 'on' : ''}" data-m="signup">관리자 가입</button></div>
        <form id="af" class="mt">
          ${mode === 'signup' ? `
            <label class="f"><span>기관명</span><input name="orgName" required placeholder="예) 한빛고등학교 학생회"></label>
            <label class="f"><span>관리자 이름</span><input name="name" required></label>` : ''}
          <label class="f"><span>이메일</span><input name="email" type="email" required autocomplete="username"></label>
          <label class="f"><span>비밀번호</span><input name="password" type="password" required minlength="${mode === 'signup' ? 8 : 1}" autocomplete="${mode === 'signup' ? 'new-password' : 'current-password'}"></label>
          ${mode === 'signup' ? `
            <label class="f"><span>비밀번호 확인</span><input name="password2" type="password" required autocomplete="new-password"></label>
            <label class="f"><span>가입 코드 <span class="muted">(서버에 설정된 경우)</span></span><input name="signupCode" autocomplete="off"></label>` : ''}
          <button class="btn primary lg block">${mode === 'signup' ? '가입하고 시작하기' : '로그인'}</button>
        </form>
      </div></div>`;
    $$('.seg button').forEach((b) => (b.onclick = () => viewAuth(b.dataset.m)));
    $('#af').onsubmit = async (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(ev.target));
      if (mode === 'signup' && d.password !== d.password2) return toast('비밀번호가 일치하지 않습니다.', 'error');
      try {
        const r = await withBusy(ev.target.querySelector('button'), () => api(mode === 'signup' ? 'adminSignup' : 'adminLogin', d));
        A.token = r.token; A.me = r.admin;
        toast(mode === 'signup' ? '가입을 환영합니다!' : '로그인되었습니다.', 'success');
        location.hash = '#/'; route();
      } catch (e) { }
    };
  }

  function viewAccount() {
    app.innerHTML = `<div class="narrow"><a href="#/" class="muted small">← 대시보드</a>
      <div class="card mt"><h2>계정 정보</h2>
        <p><span class="muted">기관</span> <b>${esc(A.me.orgName)}</b><br><span class="muted">이메일</span> ${esc(A.me.email)}</p>
        <h3 class="mt2">비밀번호 변경</h3>
        <form id="cp">
          <label class="f"><span>현재 비밀번호</span><input type="password" name="oldPassword" required></label>
          <label class="f"><span>새 비밀번호 (8자 이상)</span><input type="password" name="newPassword" required minlength="8"></label>
          <button class="btn primary">변경</button>
        </form></div></div>`;
    $('#cp').onsubmit = async (ev) => {
      ev.preventDefault();
      try { await withBusy(ev.target.querySelector('button'), () => call('adminChangePassword', Object.fromEntries(new FormData(ev.target)))); toast('변경되었습니다.', 'success'); ev.target.reset(); } catch (e) { }
    };
  }

  /* ============================ 대시보드 ============================ */
  async function viewDashboard() {
    app.innerHTML = `<div class="row between mb"><div><h1 style="margin:0">선거 관리</h1><p class="muted" style="margin:0">${esc(A.me.orgName)}</p></div>
      <a class="btn primary lg" href="#/new">＋ 새 선거 만들기</a></div>
      <div id="dstats" class="grid c4 mb"></div><div id="dlist"><div class="grid c2"><div class="skeleton"></div><div class="skeleton"></div></div></div>`;
    let list; const g = A.gen;
    try { list = await call('listMyElections'); if (g !== A.gen) return; } catch (e) { if (g !== A.gen) return; $('#dlist').innerHTML = `<div class="notice err">${esc(e.message)}</div>`; return; }
    const open = list.filter((e) => e.status === 'open');
    const totalVoters = list.reduce((s, e) => s + e.turnout.total, 0);
    const totalVoted = list.reduce((s, e) => s + e.turnout.voted, 0);
    $('#dstats').innerHTML = [
      ['전체 선거', list.length + '<small> 건</small>'], ['진행 중', open.length + '<small> 건</small>'],
      ['등록 유권자', totalVoters.toLocaleString() + '<small> 명</small>'], ['누적 투표', totalVoted.toLocaleString() + '<small> 표</small>']
    ].map(([k, v]) => `<div class="card stat"><div class="k">${k}</div><div class="v">${v}</div></div>`).join('');
    if (!list.length) {
      $('#dlist').innerHTML = `<div class="card"><div class="empty"><div class="ico">🗳️</div><h3>첫 선거를 만들어 보세요</h3>
        <p>① 선거 설정 → ② 후보 등록 → ③ 유권자 명부 등록 → ④ 투표 시작 → ⑤ 개표 방송</p>
        <a class="btn primary mt" href="#/new">＋ 새 선거 만들기</a></div></div>`;
      return;
    }
    $('#dlist').innerHTML = `<div class="grid c2">${list.map((e) => {
      const p = e.turnout.total ? e.turnout.voted / e.turnout.total : 0;
      return `<a class="card click" href="#/e/${esc(e.electionId)}">
        <div class="row" style="gap:6px">${statusBadge(e.status)} ${modeBadge(e)} <span class="badge gray">${TYPE[e.type]}</span>${e.visible ? '' : '<span class="badge gray">🙈 비공개</span>'}</div>
        <h3 class="mt" style="margin-bottom:4px">${esc(e.title)}</h3>
        <p class="muted small" style="margin:0">🕒 ${fmtDate(e.startAt)} ~ ${fmtDate(e.endAt)}</p>
        <div class="mt"><div class="row between small"><span class="muted">투표율</span><b>${pct(p)} <span class="muted">(${e.turnout.voted}/${e.turnout.total})</span></b></div>
        <div class="progress" style="margin-top:6px"><i style="width:${p * 100}%"></i></div></div></a>`;
    }).join('')}</div>`;
  }

  /* ============================ 선거 상세 ============================ */
  const TABS = [['overview', '📋 개요'], ['settings', '⚙️ 설정'], ['candidates', '👤 후보/안건'], ['voters', '📇 유권자 명부'], ['monitor', '📈 투표 현황'], ['results', '🏆 개표 결과']];

  async function viewElection(id, tab) {
    app.innerHTML = `<a href="#/" class="muted small">← 대시보드</a><div id="ehead" class="mt"><div class="skeleton"></div></div>
      <div class="tabs mt">${TABS.map(([k, l]) => `<button data-t="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div><div id="tab"></div>`;
    $$('.tabs button').forEach((b) => (b.onclick = () => (location.hash = `#/e/${id}/${b.dataset.t}`)));
    const g = A.gen;
    try { const el = await call('getElection', { electionId: id }); if (g !== A.gen) return; A.election = el; }
    catch (e) { if (g !== A.gen) return; $('#ehead').innerHTML = `<div class="notice err">${esc(e.message)}</div>`; return; }
    renderHead();
    const fn = { overview: tabOverview, settings: () => viewSettings(A.election, $('#tab')), candidates: tabCandidates, voters: tabVoters, monitor: tabMonitor, results: tabResults }[tab] || tabOverview;
    fn();
  }

  function renderHead() {
    const e = A.election;
    $('#ehead').innerHTML = `<div class="card">
      <div class="row between">
        <div style="min-width:0">
          <div class="row" style="gap:6px">${statusBadge(e.status)} ${modeBadge(e)} <span class="badge gray">${TYPE[e.type]}${e.type === 'multi' ? ` · ${e.maxChoices}명` : ''}</span>${e.visible ? '<span class="badge blue">👁 공개</span>' : '<span class="badge gray">🙈 비공개</span>'}</div>
          <h2 class="mt" style="margin-bottom:2px">${esc(e.title)}</h2>
          <p class="muted small" style="margin:0">🕒 ${fmtDate(e.startAt)} ~ ${fmtDate(e.endAt)}
            ${e.status === 'open' ? ` · 마감까지 <b id="hcd">${remain(e.endAt)}</b>` : ''}${e.status === 'upcoming' ? ` · 시작까지 <b id="hcd">${remain(e.startAt)}</b>` : ''}</p>
        </div>
        <div class="row">
          ${e.status !== 'open' && e.status !== 'closed' ? `<button class="btn success" id="b-start">▶ 지금 시작</button>` : ''}
          ${e.status === 'open' ? `<button class="btn" id="b-extend">⏱ 연장</button><button class="btn danger" id="b-end">■ 지금 종료</button>` : ''}
          ${e.status === 'closed' ? `<button class="btn" id="b-extend">↺ 재개(연장)</button>` : ''}
          <a class="btn primary" target="_blank" href="present.html?id=${encodeURIComponent(e.electionId)}">📺 개표 방송</a>
        </div>
      </div></div>`;
    const target = e.status === 'open' ? e.endAt : e.startAt;
    if (e.status === 'open' || e.status === 'upcoming') {
      const t = setInterval(() => {
        const el = $('#hcd'); if (!el) return clearInterval(t);
        el.textContent = remain(target);
        if (target <= Date.now()) { clearInterval(t); route(); }
      }, 1000);
    }
    const timeOp = async (btn, op, minutes) => {
      await withBusy(btn, () => call('setElectionTime', { electionId: e.electionId, op, minutes }));
      toast('반영되었습니다.', 'success'); route();
    };
    const bs = $('#b-start');
    if (bs) bs.onclick = async () => {
      const m = await modal({ title: '투표 시작', html: `<p>지금 즉시 투표를 시작합니다. 선거가 <b>공개</b> 상태로 전환됩니다.</p>
        ${e.endAt > Date.now() ? `<p class="muted small">설정된 종료 시각: ${fmtDate(e.endAt)}</p>` : `<label class="f"><span>투표 진행 시간</span><select id="dur"><option value="10">10분</option><option value="30">30분</option><option value="60" selected>1시간</option><option value="180">3시간</option><option value="1440">24시간</option></select></label>`}`,
        buttons: [{ label: '취소', value: null }, { label: '▶ 시작', cls: 'success', value: (bg) => (bg.querySelector('#dur') ? Number(bg.querySelector('#dur').value) : 60) }] });
      if (m) timeOp(bs, 'start', m);
    };
    const be = $('#b-end');
    if (be) be.onclick = async () => { if (await confirmBox('지금 투표를 종료합니다. 종료 후 개표가 가능합니다.', { ok: '종료', danger: true })) timeOp(be, 'end'); };
    const bx = $('#b-extend');
    if (bx) bx.onclick = async () => {
      const m = await modal({ title: e.status === 'closed' ? '투표 재개' : '투표 연장', html: `<label class="f"><span>연장 시간</span><select id="ext"><option>5</option><option selected>10</option><option>30</option><option>60</option></select></label><p class="hint">분 단위</p>`,
        buttons: [{ label: '취소', value: null }, { label: '적용', cls: 'primary', value: (bg) => Number(bg.querySelector('#ext').value) }] });
      if (m) timeOp(bx, 'extend', m);
    };
  }

  async function tabOverview() {
    const e = A.election, box = $('#tab');
    box.innerHTML = '<div class="skeleton"></div>';
    let s; try { s = await call('getStats', { electionId: e.electionId }); } catch (err) { box.innerHTML = `<div class="notice err">${esc(err.message)}</div>`; return; }
    const steps = [
      ['선거 설정', true, 'settings'],
      ['후보/안건 등록', e.candidates.length > 0, 'candidates', `${e.candidates.length}건`],
      ['유권자 명부 등록', s.total > 0, 'voters', `${s.total}명`],
      ['투표 진행', e.status === 'open' || e.status === 'closed', 'monitor', e.status === 'open' ? '진행중' : e.status === 'closed' ? '완료' : ''],
      ['개표 발표', e.status === 'closed', 'results', '']
    ];
    box.innerHTML = `<div class="grid c2">
      <div class="card"><h3>✅ 진행 체크리스트</h3>
        ${steps.map(([l, ok, t, info], i) => `<a href="#/e/${e.electionId}/${t}" class="row between" style="padding:11px 0;border-bottom:1px solid #f1f2f6;color:inherit">
          <span class="row" style="gap:10px"><span class="badge ${ok ? 'green' : 'gray'}">${ok ? '✓' : i + 1}</span>${l}</span><span class="muted small">${info || ''} ›</span></a>`).join('')}
      </div>
      <div class="card"><h3>🔗 유권자 접속 링크</h3>
        <p class="muted small">유권자에게 아래 링크를 공유하거나, 메인 페이지에서 기관 → 선거를 선택하게 하세요.</p>
        <div class="row"><input readonly value="${esc(voterUrl(e))}" id="vurl" class="mono small" style="flex:1"><button class="btn" id="cpurl">복사</button></div>
        ${e.visible ? '' : '<div class="notice warn mt" style="align-items:center">🙈 <div class="grow">현재 <b>비공개</b> 상태라 유권자가 링크로 들어와도 선거가 보이지 않습니다.</div><button class="btn sm primary" id="pub-now">지금 공개하기</button></div>'}
        <h3 class="mt2">🔐 투표 방식</h3>
        ${e.ballotMode === 'named'
          ? `<div class="notice warn">🪪 <div><b>기명 투표</b> — 투표자 이름과 선택이 함께 기록됩니다.<br><span class="small">${e.namedVisibility === 'public' ? '결과 공개 시 유권자에게도 명단이 공개됩니다.' : '관리자만 명단을 볼 수 있습니다.'}</span></div></div>`
          : `<div class="notice info">🔒 <div><b>비밀 투표</b> — 투표지와 유권자의 연결 정보가 저장되지 않아 관리자도 누가 누구를 찍었는지 알 수 없습니다.</div></div>`}
        <div class="grid c3 mt">
          <div><div class="muted small">투표율</div><b style="font-size:22px">${pct(s.total ? s.voted / s.total : 0)}</b></div>
          <div><div class="muted small">투표/명부</div><b style="font-size:22px">${s.voted}/${s.total}</b></div>
          <div><div class="muted small">비번 변경</div><b style="font-size:22px">${s.pwChanged}</b></div>
        </div>
      </div></div>
      <div class="card mt flat"><div class="row between"><div><b>선거 삭제</b><p class="muted small" style="margin:0">후보·명부·투표지가 모두 영구 삭제됩니다.</p></div><button class="btn danger sm" id="del">삭제</button></div></div>`;
    $('#cpurl').onclick = () => navigator.clipboard.writeText($('#vurl').value).then(() => toast('복사되었습니다.', 'success'));
    const pub = $('#pub-now');
    if (pub) pub.onclick = async () => {
      try {
        await withBusy(pub, () => call('saveElection', { election: Object.assign({}, e, { visible: true }) }));
        toast('유권자 화면에 공개되었습니다.', 'success'); route();
      } catch (err) { }
    };
    $('#del').onclick = async () => {
      const v = await modal({ title: '선거 삭제', html: `<p>되돌릴 수 없습니다. 확인을 위해 선거명 <b>${esc(e.title)}</b> 을(를) 입력하세요.</p><input id="ct">`,
        buttons: [{ label: '취소', value: null }, { label: '영구 삭제', cls: 'danger', value: (bg) => bg.querySelector('#ct').value }] });
      if (v === null) return;
      if (v.trim() !== e.title) return toast('선거명이 일치하지 않습니다.', 'error');
      await withBusy($('#del'), () => call('deleteElection', { electionId: e.electionId, confirmTitle: v }));
      toast('삭제되었습니다.', 'success'); location.hash = '#/';
    };
  }

  /* ============================ 설정 (생성/수정) ============================ */
  function viewSettings(e, container) {
    const isNew = !e;
    const locked = e && e.ballotCount > 0;
    e = e || { title: '', description: '', type: 'single', maxChoices: 1, allowAbstain: false, authType: 'birth', ballotMode: 'secret',
      namedVisibility: 'admin', startAt: 0, endAt: 0, visible: true, resultsPublic: false, showTurnout: true };
    const box = container || app;
    const st = Object.assign({}, e);
    const optCard = (name, val, title, desc, dis) => `<div class="opt-card ${st[name] === val ? 'on' : ''} ${dis ? 'dis' : ''}" data-n="${name}" data-v="${val}" ${dis ? 'style="opacity:.55;cursor:not-allowed"' : ''}><div class="t">${title}</div><div class="d">${desc}</div></div>`;

    box.innerHTML = `${isNew ? '<a href="#/" class="muted small">← 대시보드</a><h1 class="mt">새 선거 만들기</h1>' : ''}
      ${locked ? '<div class="notice warn mb">🔒 이미 투표가 진행되어 <b>투표 유형 · 인증 방식 · 비밀/기명 방식 · 기권 허용</b>은 변경할 수 없습니다.</div>' : ''}
      <form id="sf" class="grid c2" style="align-items:start">
        <div class="card">
          <h3>기본 정보</h3>
          <label class="f"><span>선거명 *</span><input name="title" required value="${esc(st.title)}" placeholder="예) 제12대 학생회장 선거"></label>
          <label class="f"><span>설명 / 안내문</span><textarea name="description" placeholder="투표 안내, 유의사항 등">${esc(st.description)}</textarea></label>
          <div class="grid c2" style="gap:12px">
            <label class="f"><span>시작 일시</span><input type="datetime-local" name="startAt" value="${toLocalInput(st.startAt)}"></label>
            <label class="f"><span>종료 일시</span><input type="datetime-local" name="endAt" value="${toLocalInput(st.endAt)}"></label>
          </div>
          <p class="hint" style="margin-top:-8px">비워두고 상단의 [지금 시작] 버튼으로 즉시 시작할 수도 있습니다.</p>

          <h3 class="mt2">투표 유형</h3>
          <div class="opt-cards">
            ${optCard('type', 'single', '☝️ 단일 선택', '후보 중 1명 선택 (회장 선거 등)', locked)}
            ${optCard('type', 'multi', '✌️ 복수 선택', '최대 N명 선택 (대의원 선출 등)', locked)}
            ${optCard('type', 'approval', '👍 찬반 투표', '안건별 찬성/반대 (단일후보 신임 등)', locked)}
          </div>
          <label class="f mt ${st.type === 'multi' ? '' : 'hidden'}" id="mc-wrap"><span>최대 선택 수 (= 선출 인원)</span><input type="number" min="1" name="maxChoices" value="${st.maxChoices}" ${locked ? 'disabled' : ''}></label>
          <label class="check"><input type="checkbox" name="allowAbstain" ${st.allowAbstain ? 'checked' : ''} ${locked ? 'disabled' : ''}><div><b>기권 허용</b><small>후보를 선택하지 않고도 투표 참여(투표율 반영) 가능</small></div></label>
        </div>

        <div>
          <div class="card">
            <h3>🔐 투표 공개 방식</h3>
            <p class="muted small">투표자의 신원과 선택 내용을 연결해 기록할지 결정합니다.</p>
            <div class="opt-cards">
              ${optCard('ballotMode', 'secret', '🔒 비밀 투표 (익명)', '누가 누구에게 투표했는지 저장하지 않습니다. 관리자도 알 수 없습니다. 일반 선거에 권장.', locked)}
              ${optCard('ballotMode', 'named', '🪪 기명 투표 (이름 공개)', '투표자 이름·소속과 선택 내용을 함께 기록합니다. 의결·출석 확인형 투표에 적합.', locked)}
            </div>
            <div id="nv-wrap" class="mt ${st.ballotMode === 'named' ? '' : 'hidden'}">
              <b class="small">기명 내역 공개 범위</b>
              <div class="opt-cards mt" style="margin-top:8px">
                ${optCard('namedVisibility', 'admin', '👤 관리자만', '관리자 화면/개표 방송에서만 이름 표시')}
                ${optCard('namedVisibility', 'public', '🌐 유권자에게도 공개', '결과 공개 시 유권자 화면에도 투표자별 선택이 공개됩니다')}
              </div>
              <div class="notice warn mt small">⚠️ 기명 투표임은 투표 화면에 유권자에게 명확히 고지됩니다.</div>
            </div>
          </div>

          <div class="card mt">
            <h3>🪪 본인 확인 방식</h3>
            <p class="muted small">명부의 [고유번호 + 이름 + 아래 항목 + 비밀번호]로 본인을 확인합니다.</p>
            <div class="opt-cards">
              ${optCard('authType', 'birth', '🎂 생년월일', 'YYMMDD 6자리 (8자리 입력도 자동 변환)', locked)}
              ${optCard('authType', 'phone', '📱 휴대폰 번호', '숫자만 비교 (하이픈 무시)', locked)}
            </div>
          </div>

          <div class="card mt">
            <h3>👁 공개 설정</h3>
            <label class="check"><input type="checkbox" name="visible" ${st.visible ? 'checked' : ''}><div><b>유권자 화면에 선거 공개</b><small>끄면 투표 페이지 목록에 표시되지 않습니다.</small></div></label>
            <label class="check"><input type="checkbox" name="showTurnout" ${st.showTurnout ? 'checked' : ''}><div><b>실시간 투표율 공개</b><small>유권자 화면에 투표율 막대를 표시합니다.</small></div></label>
            <label class="check"><input type="checkbox" name="resultsPublic" ${st.resultsPublic ? 'checked' : ''}><div><b>종료 후 결과 공개</b><small>투표 종료 후 유권자도 결과를 볼 수 있습니다.</small></div></label>
          </div>
          <button class="btn primary lg block mt">${isNew ? '선거 만들고 후보 등록하기 →' : '💾 설정 저장'}</button>
        </div>
      </form>`;

    $$('.opt-card', box).forEach((c) => (c.onclick = () => {
      if (c.classList.contains('dis')) return;
      st[c.dataset.n] = c.dataset.v;
      $$(`.opt-card[data-n="${c.dataset.n}"]`, box).forEach((x) => x.classList.toggle('on', x === c));
      $('#mc-wrap', box).classList.toggle('hidden', st.type !== 'multi');
      $('#nv-wrap', box).classList.toggle('hidden', st.ballotMode !== 'named');
    }));

    $('#sf', box).onsubmit = async (ev) => {
      ev.preventDefault();
      const form = ev.target, f = form.elements;
      const data = {
        electionId: isNew ? undefined : e.electionId,
        title: f.title.value, description: f.description.value,
        type: st.type, maxChoices: Number(f.maxChoices.value) || 1, allowAbstain: f.allowAbstain.checked,
        authType: st.authType, ballotMode: st.ballotMode, namedVisibility: st.namedVisibility,
        startAt: fromLocalInput(f.startAt.value), endAt: fromLocalInput(f.endAt.value),
        visible: f.visible.checked, showTurnout: f.showTurnout.checked, resultsPublic: f.resultsPublic.checked
      };
      if (data.startAt && data.endAt && data.endAt <= data.startAt) return toast('종료 일시는 시작 일시 이후여야 합니다.', 'error');
      if (!isNew && data.ballotMode !== e.ballotMode && !locked) {
        if (!(await confirmBox(`투표 방식을 '${data.ballotMode === 'named' ? '기명' : '비밀'}' 투표로 변경합니다.`))) return;
      }
      try {
        const r = await withBusy(form.querySelector('button.primary'), () => call('saveElection', { election: data }));
        toast('저장되었습니다.', 'success');
        location.hash = isNew ? `#/e/${r.electionId}/candidates` : `#/e/${r.electionId}/settings`;
        if (!isNew) route();
      } catch (err) { }
    };
  }

  /* ============================ 후보/안건 ============================ */
  function tabCandidates() {
    const e = A.election, box = $('#tab');
    const locked = e.ballotCount > 0;
    let list = e.candidates.map((c) => Object.assign({}, c));
    const label = e.type === 'approval' ? '안건' : '후보';

    const render = () => {
      box.innerHTML = `
        ${locked ? `<div class="notice warn mb">🔒 투표가 진행되어 ${label} 추가/삭제는 불가합니다. (오탈자 수정만 가능)</div>` : ''}
        <div class="row between mb"><p class="muted" style="margin:0">${e.type === 'approval' ? '찬반을 물을 안건(또는 신임 대상 후보)을 등록하세요.' : '기호 순서대로 후보를 등록하세요. 사진을 클릭하면 업로드할 수 있습니다.'}</p>
          <div class="row">${locked ? '' : `<button class="btn" id="c-tpl">⬇ CSV 양식</button><label class="btn" style="margin:0">⬆ CSV 일괄 등록<input type="file" accept=".csv,text/csv" id="c-file" hidden></label><button class="btn" id="add">＋ ${label} 추가</button>`}<button class="btn primary" id="save">💾 저장</button></div></div>
        <div id="clist">${list.length ? '' : `<div class="card"><div class="empty"><div class="ico">👤</div>${label}를 추가하세요.</div></div>`}</div>`;
      $('#clist').innerHTML += list.map((c, i) => `
        <div class="cand-edit" data-i="${i}">
          <label class="photo-pick" title="사진 업로드">${avatar(c, 56)}<input type="file" accept="image/*" hidden data-f="photo"></label>
          <input data-f="number" value="${esc(c.number)}" placeholder="기호">
          <input data-f="name" value="${esc(c.name)}" placeholder="${label}명 *">
          <input data-f="subtitle" value="${esc(c.subtitle)}" placeholder="${e.type === 'approval' ? '부제' : '소속/슬로건'}">
          <div class="row" style="gap:2px;flex-wrap:nowrap">
            <button type="button" class="icon-btn" data-a="up" title="위로">↑</button><button type="button" class="icon-btn" data-a="down" title="아래로">↓</button>
            ${c.photo ? '<button type="button" class="icon-btn" data-a="nophoto" title="사진 삭제">🖼✕</button>' : ''}
            ${locked ? '' : '<button type="button" class="icon-btn" data-a="del" title="삭제">🗑</button>'}
          </div>
          <textarea data-f="description" placeholder="공약 / 상세 설명 (유권자가 [공약 보기]로 확인)">${esc(c.description)}</textarea>
        </div>`).join('');
      bind();
    };
    const sync = () => $$('.cand-edit', box).forEach((row) => {
      const c = list[Number(row.dataset.i)];
      $$('[data-f]', row).forEach((inp) => { if (inp.type !== 'file') c[inp.dataset.f] = inp.value; });
    });
    const bind = () => {
      const add = $('#add');
      if (add) add.onclick = () => { sync(); list.push({ number: String(list.length + 1), name: '', subtitle: '', description: '', photo: '' }); render(); $$('.cand-edit [data-f=name]', box).pop().focus(); };
      $$('.cand-edit', box).forEach((row) => {
        const i = Number(row.dataset.i);
        row.querySelector('input[type=file]').onchange = async (ev) => {
          const file = ev.target.files[0]; if (!file) return;
          try { sync(); list[i].photo = await resizeImage(file); render(); } catch (err) { toast(err.message, 'error'); }
        };
        $$('[data-a]', row).forEach((b) => (b.onclick = () => {
          sync();
          const a = b.dataset.a;
          if (a === 'del') list.splice(i, 1);
          if (a === 'nophoto') list[i].photo = '';
          if (a === 'up' && i > 0) [list[i - 1], list[i]] = [list[i], list[i - 1]];
          if (a === 'down' && i < list.length - 1) [list[i + 1], list[i]] = [list[i], list[i + 1]];
          render();
        }));
      });
      $('#save').onclick = () => saveList();
      const tpl = $('#c-tpl');
      if (tpl) tpl.onclick = () => downloadCSV(`${label}_일괄등록_양식.csv`, e.type === 'approval'
        ? [['번호', '안건명', '부제', '설명', '사진URL'],
          ['1', '학생회 예산안 승인의 건', '2027학년도 예산', '총 예산 1,200만원\n- 행사비 600만원\n- 동아리 지원 400만원', ''],
          ['2', '회칙 개정의 건', '제5조 임원 임기', '임원 임기를 1년에서 2년으로 변경', '']]
        : [['기호', '이름', '소속/슬로건', '공약', '사진URL'],
          ['1', '김민준', '함께 만드는 학교', '1. 급식 메뉴 투표제 도입\n2. 동아리 지원 확대', ''],
          ['2', '박서연', '소통하는 학생회', '1. 건의함 온라인화\n2. 매월 학생 간담회', 'https://example.com/photo.jpg']]);
      const cf = $('#c-file');
      if (cf) cf.onchange = async (ev) => {
        const file = ev.target.files[0]; ev.target.value = '';
        if (file) importCSV(await readTextAuto(file), file.name);
      };
    };

    const saveList = async () => {
      sync();
      if (list.some((c) => !String(c.name || '').trim())) return toast(`${label}명을 모두 입력하세요.`, 'error');
      if (e.type !== 'approval' && list.length < 1) return toast('후보를 1명 이상 등록하세요.', 'error');
      try {
        A.election = await withBusy($('#save'), () => call('saveElection', { election: e, candidates: list }));
        list = A.election.candidates.map((c) => Object.assign({}, c));
        toast('저장되었습니다.', 'success'); render();
      } catch (err) { }
    };

    // 구글 드라이브 공유 링크 → 이미지로 바로 표시되는 주소로 변환
    const photoUrl = (u) => {
      u = String(u || '').trim();
      if (!u) return '';
      const m = u.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=)([\w-]{20,})/);
      if (m) return `https://lh3.googleusercontent.com/d/${m[1]}`;
      return /^https?:\/\//i.test(u) ? u : '';
    };

    const importCSV = async (text, fname) => {
      const rows = parseCSV(text);
      if (!rows.length) return toast('비어 있는 파일입니다.', 'error');
      const head = rows[0].map((h) => String(h).trim());
      const hasHeader = head.some((h) => /이름|후보|안건|기호|번호|공약|name/i.test(h));
      const find = (re, d) => { if (!hasHeader) return d; const i = head.findIndex((x) => re.test(x)); return i >= 0 ? i : d; };
      const idx = { no: find(/기호|번호|no/i, 0), name: find(/이름|후보명|안건명|성명|name/i, 1), sub: find(/소속|슬로건|부제|정당/, 2),
        desc: find(/공약|설명|내용|소개/, 3), photo: find(/사진|이미지|photo|image/i, 4) };
      const items = (hasHeader ? rows.slice(1) : rows).map((r, i) => {
        const raw = (r[idx.photo] || '').trim();
        const c = { number: (r[idx.no] || '').trim() || String(i + 1), name: (r[idx.name] || '').trim(), subtitle: (r[idx.sub] || '').trim(),
          description: (r[idx.desc] || '').trim().replace(/\\n/g, '\n'), photo: photoUrl(raw) };
        c.err = !c.name ? `${label}명 누락` : '';
        c.warn = raw && !c.photo ? '사진 주소 무시(http/https 아님)' : '';
        return c;
      });
      const bad = items.filter((c) => c.err).length;
      const mode = await modal({
        title: `${label} CSV 미리보기 · ${fname}`, wide: true,
        html: `<div class="row mb"><span class="badge blue">총 ${items.length}건</span>${bad ? `<span class="badge red">오류 ${bad}건 (제외됨)</span>` : '<span class="badge green">형식 오류 없음</span>'}</div>
          <div class="table-wrap" style="max-height:340px"><table><tr><th>사진</th><th>${e.type === 'approval' ? '번호' : '기호'}</th><th>${label}명</th><th>${e.type === 'approval' ? '부제' : '소속/슬로건'}</th><th>${e.type === 'approval' ? '설명' : '공약'}</th><th>검사</th></tr>
          ${items.map((c) => `<tr class="${c.err ? 'err' : ''}"><td>${avatar(c, 36)}</td><td>${esc(c.number)}</td><td><b>${esc(c.name)}</b></td><td>${esc(c.subtitle)}</td>
            <td style="white-space:pre-wrap;max-width:300px;min-width:180px">${esc(c.description.length > 80 ? c.description.slice(0, 80) + '…' : c.description)}</td>
            <td>${c.err ? `<span class="badge red">${esc(c.err)}</span>` : c.warn ? `<span class="badge amber">${esc(c.warn)}</span>` : '✓'}</td></tr>`).join('')}</table></div>
          <h4 class="mt">등록 방식</h4>
          <label class="check"><input type="radio" name="cm" value="replace" ${list.length ? '' : 'checked'}><div><b>전체 교체</b><small>현재 목록을 지우고 CSV 내용으로 바꿉니다.</small></div></label>
          <label class="check"><input type="radio" name="cm" value="append" ${list.length ? 'checked' : ''}><div><b>뒤에 추가</b><small>현재 목록(${list.length}건) 뒤에 이어서 추가합니다.</small></div></label>
          <p class="hint">사진은 CSV에 이미지 주소(URL)를 넣거나, 등록 후 각 ${label}의 사진을 클릭해 업로드할 수 있습니다. 구글 드라이브 공유 링크는 '링크가 있는 모든 사용자'로 공유해야 보입니다.</p>`,
        buttons: [{ label: '취소', value: null }, { label: `${items.length - bad}건 등록하고 저장`, cls: 'primary', value: (bg) => bg.querySelector('input[name=cm]:checked').value }]
      });
      if (!mode) return;
      const valid = items.filter((c) => !c.err).map(({ err, warn, ...c }) => c);
      if (!valid.length) return toast(`등록할 ${label}가 없습니다.`, 'error');
      sync();
      list = mode === 'replace' ? valid : list.concat(valid);
      render();
      await saveList();
    };
    render();
  }

  /* ============================ 유권자 명부 ============================ */
  async function tabVoters() {
    const e = A.election, box = $('#tab');
    const authLabel = e.authType === 'phone' ? '휴대폰번호' : '생년월일(YYMMDD)';
    box.innerHTML = `
      <div class="card mb">
        <div class="row between">
          <div class="row">
            <button class="btn primary" id="v-add">＋ 수동 추가</button>
            <button class="btn" id="v-tpl">⬇ CSV 양식</button>
            <label class="btn" style="margin:0">⬆ CSV 업로드<input type="file" accept=".csv,text/csv" id="v-file" hidden></label>
            <button class="btn" id="v-copy">📥 다른 선거에서 가져오기</button>
          </div>
          <div class="row">
            <button class="btn" id="v-export">⬇ 명부·임시비번 내보내기</button>
            <button class="btn" id="v-print">🖨 안내문 인쇄</button>
          </div>
        </div>
        <p class="hint mt">CSV 열 순서: <b>소속, 고유번호, 이름, ${authLabel}, 임시비밀번호</b> — 임시비밀번호를 비우면 6자리가 자동 생성됩니다. 엑셀에서 저장한 CSV(한글)도 인식됩니다.</p>
      </div>
      <div class="row between mb">
        <div class="row"><input id="v-q" placeholder="🔍 이름·고유번호·소속 검색" style="width:260px">
          <select id="v-f" style="width:auto"><option value="">전체</option><option value="voted">투표완료</option><option value="notvoted">미투표</option><option value="pw">비번 미변경</option></select></div>
        <div class="row"><span class="muted small" id="v-count"></span><button class="btn sm danger" id="v-del" disabled>선택 삭제</button></div>
      </div>
      <div id="v-table"><div class="skeleton"></div></div>`;

    const load = async () => {
      try { const vs = await call('listVoters', { electionId: e.electionId }); if (!document.body.contains(box)) return; A.voters = vs; renderTable(); }
      catch (err) { $('#v-table').innerHTML = `<div class="notice err">${esc(err.message)}</div>`; }
    };
    const selected = new Set();
    const renderTable = () => {
      const q = $('#v-q').value.trim().toLowerCase(), f = $('#v-f').value;
      const rows = A.voters.filter((v) => (!q || [v.name, v.uniqueNo, v.affiliation].join(' ').toLowerCase().includes(q))
        && (!f || (f === 'voted' && v.hasVoted) || (f === 'notvoted' && !v.hasVoted) || (f === 'pw' && !v.pwChanged)));
      const voted = A.voters.filter((v) => v.hasVoted).length;
      $('#v-count').textContent = `${rows.length}명 표시 · 전체 ${A.voters.length}명 · 투표 ${voted}명`;
      if (!A.voters.length) {
        $('#v-table').innerHTML = `<div class="card"><div class="empty"><div class="ico">📇</div><h3>유권자 명부가 비어 있습니다</h3><p>CSV 양식을 내려받아 작성 후 업로드하거나, 수동으로 추가하세요.</p></div></div>`;
        return;
      }
      $('#v-table').innerHTML = `<div class="table-wrap"><table>
        <thead><tr><th><input type="checkbox" id="v-all"></th><th>소속</th><th>고유번호</th><th>이름</th><th>${authLabel}</th><th>임시 비밀번호</th><th>상태</th><th></th></tr></thead>
        <tbody>${rows.slice(0, 2000).map((v) => `<tr data-id="${esc(v.voterId)}">
          <td><input type="checkbox" data-sel ${selected.has(v.voterId) ? 'checked' : ''} ${v.hasVoted ? 'disabled title="투표한 유권자는 삭제할 수 없습니다"' : ''}></td>
          <td>${esc(v.affiliation)}</td><td class="mono">${esc(v.uniqueNo)}</td><td><b>${esc(v.name)}</b></td><td class="mono">${esc(maskAuth(v.authValue))}</td>
          <td class="mono">${v.pwChanged ? '<span class="muted small">변경됨</span>' : esc(v.tempPw)}</td>
          <td>${v.hasVoted ? '<span class="badge green">투표완료</span>' : v.pwChanged ? '<span class="badge blue">로그인함</span>' : '<span class="badge gray">미접속</span>'}</td>
          <td><button class="btn sm ghost" data-a="edit">수정</button><button class="btn sm ghost" data-a="reset">비번초기화</button></td></tr>`).join('')}</tbody></table></div>
        ${rows.length > 2000 ? '<p class="hint">검색으로 범위를 좁혀주세요. (최대 2,000행 표시)</p>' : ''}`;
      const all = $('#v-all');
      all.onchange = () => { rows.filter((v) => !v.hasVoted).forEach((v) => (all.checked ? selected.add(v.voterId) : selected.delete(v.voterId))); renderTable(); };
      $$('[data-sel]').forEach((cb) => (cb.onchange = () => { const id = cb.closest('tr').dataset.id; cb.checked ? selected.add(id) : selected.delete(id); updDel(); }));
      $$('#v-table [data-a]').forEach((b) => (b.onclick = () => rowAction(b.dataset.a, A.voters.find((v) => v.voterId === b.closest('tr').dataset.id), b)));
      updDel();
    };
    const maskAuth = (s) => (s && s.length > 4 ? s.slice(0, s.length - 4).replace(/./g, (c, i) => (i < 3 ? c : '*')) + s.slice(-4) : s);
    const updDel = () => { $('#v-del').disabled = !selected.size; $('#v-del').textContent = selected.size ? `선택 삭제 (${selected.size})` : '선택 삭제'; };

    const rowAction = async (a, v, btn) => {
      if (a === 'reset') {
        if (!(await confirmBox(`${v.name}님의 비밀번호를 새 임시 비밀번호로 초기화합니다.`))) return;
        const r = await withBusy(btn, () => call('resetVoterPassword', { electionId: e.electionId, voterId: v.voterId }));
        await modal({ title: '비밀번호 초기화 완료', html: `<p>${esc(v.name)} (${esc(v.uniqueNo)})</p><div class="receipt mono">${esc(r.tempPw)}</div><p class="hint">유권자에게 전달해 주세요. 로그인 잠금도 해제되었습니다.</p>` });
        load();
      }
      if (a === 'edit') {
        const res = await voterForm('유권자 수정', v);
        if (!res) return;
        try { await call('updateVoter', { electionId: e.electionId, voterId: v.voterId, patch: res }); toast('수정되었습니다.', 'success'); load(); } catch (err) { }
      }
    };

    const voterForm = (title, v = {}) => modal({
      title, html: `<label class="f"><span>소속</span><input id="m-aff" value="${esc(v.affiliation || '')}" placeholder="예) 3학년 2반"></label>
        <label class="f"><span>고유번호 *</span><input id="m-no" value="${esc(v.uniqueNo || '')}" placeholder="학번/사번"></label>
        <label class="f"><span>이름 *</span><input id="m-name" value="${esc(v.name || '')}"></label>
        <label class="f"><span>${authLabel} *</span><input id="m-auth" value="${esc(v.authValue || '')}" inputmode="numeric"></label>
        ${v.voterId ? '' : '<label class="f"><span>임시 비밀번호</span><input id="m-pw" placeholder="비우면 자동 생성"></label>'}`,
      buttons: [{ label: '취소', value: null }, {
        label: '저장', cls: 'primary',
        validate: (bg) => { const ok = bg.querySelector('#m-no').value.trim() && bg.querySelector('#m-name').value.trim() && bg.querySelector('#m-auth').value.trim(); if (!ok) toast('필수 항목을 입력하세요.', 'error'); return ok; },
        value: (bg) => ({ affiliation: bg.querySelector('#m-aff').value, uniqueNo: bg.querySelector('#m-no').value, name: bg.querySelector('#m-name').value,
          authValue: bg.querySelector('#m-auth').value, tempPw: bg.querySelector('#m-pw') ? bg.querySelector('#m-pw').value : undefined })
      }]
    });

    $('#v-q').oninput = renderTable; $('#v-f').onchange = renderTable;
    $('#v-add').onclick = async () => {
      const res = await voterForm('유권자 추가');
      if (!res) return;
      try {
        const r = await call('addVoters', { electionId: e.electionId, voters: [res], mode: 'append' });
        if (r.errors.length) toast(r.errors[0], 'error', 5000); else toast('추가되었습니다.', 'success');
        load();
      } catch (err) { }
    };
    $('#v-tpl').onclick = () => downloadCSV('유권자명부_양식.csv', [
      ['소속', '고유번호', '이름', authLabel, '임시비밀번호'],
      ['3학년 1반', '30101', '홍길동', e.authType === 'phone' ? '010-1234-5678' : '070315', ''],
      ['3학년 2반', '30215', '김영희', e.authType === 'phone' ? '01098765432' : '20070921', 'ABC123']
    ]);
    $('#v-file').onchange = async (ev) => {
      const file = ev.target.files[0]; ev.target.value = '';
      if (!file) return;
      const text = await readTextAuto(file);
      const rows = parseCSV(text);
      if (rows.length < 1) return toast('비어 있는 파일입니다.', 'error');
      const header = rows[0].map((h) => String(h).trim());
      const hasHeader = header.some((h) => /이름|고유|학번|소속|name/i.test(h));
      const idx = detectColumns(hasHeader ? header : null);
      const data = (hasHeader ? rows.slice(1) : rows).map((r) => ({
        affiliation: (r[idx.aff] || '').trim(), uniqueNo: (r[idx.no] || '').trim(), name: (r[idx.name] || '').trim(),
        authValue: (r[idx.auth] || '').trim(), tempPw: (r[idx.pw] || '').trim()
      }));
      previewUpload(data, file.name);
    };
    const detectColumns = (h) => {
      const def = { aff: 0, no: 1, name: 2, auth: 3, pw: 4 };
      if (!h) return def;
      const find = (re, d) => { const i = h.findIndex((x) => re.test(x)); return i >= 0 ? i : d; };
      return { aff: find(/소속|학과|반|부서/, 0), no: find(/고유|학번|사번|번호(?!.*휴대)|id/i, 1), name: find(/이름|성명|name/i, 2),
        auth: find(/생년|생일|휴대|전화|연락|phone|birth/i, 3), pw: find(/비밀|임시|pw|password/i, 4) };
    };
    const previewUpload = async (data, fname) => {
      const local = data.map((d) => {
        const errs = [];
        if (!d.uniqueNo) errs.push('고유번호'); if (!d.name) errs.push('이름'); if (!d.authValue) errs.push(authLabel);
        return Object.assign(d, { err: errs.length ? errs.join(',') + ' 누락' : '' });
      });
      const bad = local.filter((d) => d.err).length;
      const hasVotes = e.ballotCount > 0;
      const mode = await modal({
        title: `CSV 미리보기 · ${fname}`, wide: true,
        html: `<div class="row mb"><span class="badge blue">총 ${local.length}명</span>${bad ? `<span class="badge red">오류 ${bad}건 (제외됨)</span>` : '<span class="badge green">형식 오류 없음</span>'}</div>
          <div class="table-wrap" style="max-height:320px"><table><tr><th>#</th><th>소속</th><th>고유번호</th><th>이름</th><th>${authLabel}</th><th>임시비번</th><th>검사</th></tr>
          ${local.slice(0, 500).map((d, i) => `<tr class="${d.err ? 'err' : ''}"><td>${i + 1}</td><td>${esc(d.affiliation)}</td><td class="mono">${esc(d.uniqueNo)}</td><td>${esc(d.name)}</td><td class="mono">${esc(d.authValue)}</td><td class="mono">${esc(d.tempPw) || '<span class="muted">자동</span>'}</td><td>${d.err ? `<span class="badge red">${esc(d.err)}</span>` : '✓'}</td></tr>`).join('')}</table></div>
          <h4 class="mt">등록 방식</h4>
          <label class="check"><input type="radio" name="um" value="append" checked><div><b>추가</b><small>기존 명부 유지, 새 고유번호만 추가 (중복은 오류 처리)</small></div></label>
          <label class="check"><input type="radio" name="um" value="upsert"><div><b>추가 + 갱신</b><small>같은 고유번호가 있으면 소속·이름·인증정보를 덮어씀</small></div></label>
          <label class="check" ${hasVotes ? 'style="opacity:.5"' : ''}><input type="radio" name="um" value="replace" ${hasVotes ? 'disabled' : ''}><div><b>전체 교체</b><small>기존 명부를 모두 삭제하고 새로 등록 ${hasVotes ? '(투표 진행 후 불가)' : ''}</small></div></label>`,
        buttons: [{ label: '취소', value: null }, { label: `${local.length - bad}명 등록`, cls: 'primary', value: (bg) => bg.querySelector('input[name=um]:checked').value }]
      });
      if (!mode) return;
      const valid = local.filter((d) => !d.err).map(({ err, ...rest }) => rest);
      if (!valid.length) return toast('등록할 유효한 행이 없습니다.', 'error');
      toast('업로드 중입니다…', 'info', 6000);
      try {
        let added = 0, updated = 0, errors = [];
        for (let i = 0; i < valid.length; i += 1000) { // 대량 업로드는 1,000명씩 분할 전송
          const r = await call('addVoters', { electionId: e.electionId, voters: valid.slice(i, i + 1000), mode: i === 0 ? mode : (mode === 'replace' ? 'append' : mode) });
          added += r.added; updated += r.updated; errors = errors.concat(r.errors);
        }
        await modal({ title: '업로드 완료', html: `<p>✅ 신규 <b>${added}</b>명${updated ? ` · 갱신 <b>${updated}</b>명` : ''}</p>
          ${errors.length ? `<div class="notice err"><div><b>제외 ${errors.length}건</b><div class="small pre" style="max-height:200px;overflow:auto">${esc(errors.join('\n'))}</div></div></div>` : ''}` });
        load();
      } catch (err) { }
    };
    $('#v-copy').onclick = async () => {
      const list = (await call('listMyElections')).filter((x) => x.electionId !== e.electionId && x.turnout.total > 0);
      if (!list.length) return toast('가져올 수 있는 다른 선거 명부가 없습니다.', 'error');
      const from = await modal({ title: '다른 선거 명부 가져오기', html: `<label class="f"><span>원본 선거</span><select id="src">${list.map((x) => `<option value="${esc(x.electionId)}">${esc(x.title)} (${x.turnout.total}명)</option>`).join('')}</select></label>
        <p class="hint">소속·고유번호·이름·인증정보를 복사하고, 임시 비밀번호는 새로 생성합니다. 이미 있는 고유번호는 건너뜁니다.</p>`,
        buttons: [{ label: '취소', value: null }, { label: '가져오기', cls: 'primary', value: (bg) => bg.querySelector('#src').value }] });
      if (!from) return;
      try { const r = await call('copyVoters', { electionId: e.electionId, fromElectionId: from }); toast(`${r.added}명을 가져왔습니다.`, 'success'); load(); } catch (err) { }
    };
    $('#v-export').onclick = () => {
      if (!A.voters.length) return toast('명부가 비어 있습니다.', 'error');
      downloadCSV(`${e.title}_유권자명부.csv`, [['소속', '고유번호', '이름', authLabel, '임시비밀번호', '비번변경', '투표여부'],
        ...A.voters.map((v) => [v.affiliation, v.uniqueNo, v.name, v.authValue, v.tempPw, v.pwChanged ? 'Y' : 'N', v.hasVoted ? 'Y' : 'N'])]);
    };
    $('#v-print').onclick = () => printSlips(e, A.voters.filter((v) => !v.pwChanged));
    $('#v-del').onclick = async () => {
      if (!(await confirmBox(`선택한 ${selected.size}명을 명부에서 삭제합니다.`, { danger: true, ok: '삭제' }))) return;
      const r = await withBusy($('#v-del'), () => call('deleteVoters', { electionId: e.electionId, voterIds: [...selected] }));
      selected.clear(); toast(`${r.deleted}명 삭제${r.skipped ? ` (투표완료 ${r.skipped}명 제외)` : ''}`, 'success'); load();
    };
    load();
  }

  function printSlips(e, voters) {
    if (!voters.length) return toast('임시 비밀번호를 배부할 유권자가 없습니다. (모두 변경 완료)', 'error');
    const url = voterUrl(e);
    const w = window.open('', '_blank');
    w.document.write(`<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>투표 안내문</title><style>
      body{font-family:'Malgun Gothic',sans-serif;margin:0;padding:10mm}.g{display:grid;grid-template-columns:1fr 1fr;gap:6mm}
      .s{border:1.5px dashed #999;border-radius:8px;padding:5mm;page-break-inside:avoid;font-size:12px}
      h3{margin:0 0 3mm;font-size:14px}.pw{font-size:20px;font-weight:800;letter-spacing:3px;font-family:monospace;background:#f3f3f3;padding:2mm 3mm;border-radius:4px;display:inline-block}
      .u{word-break:break-all;color:#444;font-size:10px}@media print{.np{display:none}}</style></head><body>
      <button class="np" onclick="print()" style="padding:8px 16px;margin-bottom:10px">🖨 인쇄</button>
      <div class="g">${voters.map((v) => `<div class="s"><h3>🗳 ${esc(e.title)}</h3>
        <div>${esc(v.affiliation)} · <b>${esc(v.name)}</b> (${esc(v.uniqueNo)})</div>
        <div style="margin:3mm 0">임시 비밀번호 <span class="pw">${esc(v.tempPw)}</span></div>
        <div>투표 기간: ${fmtDate(e.startAt)} ~ ${fmtDate(e.endAt)}</div>
        <div class="u">접속: ${esc(url)}</div><div style="color:#888;font-size:10px;margin-top:2mm">※ 최초 로그인 시 비밀번호를 변경해야 합니다. 타인에게 노출하지 마세요.</div></div>`).join('')}</div></body></html>`);
    w.document.close();
  }

  /* ============================ 투표 현황 ============================ */
  async function tabMonitor() {
    const e = A.election, box = $('#tab');
    box.innerHTML = '<div class="skeleton"></div>';
    const draw = async () => {
      let s; try { s = await call('getStats', { electionId: e.electionId }); } catch (err) { box.innerHTML = `<div class="notice err">${esc(err.message)}</div>`; return; }
      if (!document.body.contains(box)) return;
      const p = s.total ? s.voted / s.total : 0;
      box.innerHTML = `
        <div class="row between mb"><span class="muted small">${s.election.status === 'open' ? '<span class="dot-live"></span> 10초마다 자동 갱신' : '갱신 정지 (진행중 아님)'} · ${new Date(s.serverTime).toLocaleTimeString()}</span>
          <button class="btn sm" id="rf">↻ 새로고침</button></div>
        <div class="grid c4">
          <div class="card stat"><div class="k">투표율</div><div class="v">${pct(p)}</div><div class="progress mt"><i style="width:${p * 100}%"></i></div></div>
          <div class="card stat"><div class="k">투표 완료</div><div class="v">${s.voted.toLocaleString()}<small> / ${s.total.toLocaleString()}명</small></div></div>
          <div class="card stat"><div class="k">미투표</div><div class="v">${(s.total - s.voted).toLocaleString()}<small> 명</small></div></div>
          <div class="card stat"><div class="k">무결성 검증</div><div class="v" style="font-size:20px">${s.ballots === s.voted ? '✅ 일치' : '⚠️ 불일치'}</div><div class="muted small">투표지 ${s.ballots} = 투표자 ${s.voted}</div></div>
        </div>
        <div class="card mt"><h3>소속별 투표율</h3>
          ${s.byAffiliation.length ? s.byAffiliation.map((a) => { const r = a.total ? a.voted / a.total : 0; return `<div class="aff-bar"><span>${esc(a.affiliation)}</span><div class="progress"><i style="width:${r * 100}%"></i></div><b class="small">${pct(r)} <span class="muted">${a.voted}/${a.total}</span></b></div>`; }).join('') : '<p class="muted">명부가 비어 있습니다.</p>'}
        </div>
        <p class="hint mt">※ 진행 중에는 득표 현황이 봉인되어 있으며, 투표 종료 후 [개표 결과]에서 확인할 수 있습니다.</p>`;
      $('#rf').onclick = draw;
    };
    await draw();
    if (e.status === 'open') A.timer = setInterval(draw, 10000);
  }

  /* ============================ 개표 결과 ============================ */
  async function tabResults() {
    const e = A.election, box = $('#tab');
    if (e.status !== 'closed') {
      box.innerHTML = `<div class="card"><div class="empty"><div class="ico">🔏</div><h3>개표 봉인 중</h3><p>공정성을 위해 투표가 종료된 후에만 결과를 확인할 수 있습니다.</p>
        <a class="btn primary mt" target="_blank" href="present.html?id=${encodeURIComponent(e.electionId)}">📺 개표 방송 화면 열기 (실시간 투표율)</a></div></div>`;
      return;
    }
    box.innerHTML = '<div class="skeleton"></div>';
    let r; try { r = await call('getResults', { electionId: e.electionId }); } catch (err) { box.innerHTML = `<div class="notice err">${esc(err.message)}</div>`; return; }
    const approval = r.type === 'approval';
    const sorted = approval ? r.candidates : r.candidates.slice().sort((a, b) => b.votes - a.votes);
    box.innerHTML = `
      <div class="hero" style="padding:28px">
        <div class="row between"><div><h2 style="margin:0">🏆 개표 결과</h2><p style="margin:4px 0 0">투표율 ${pct(r.turnout)} · ${r.totalBallots}/${r.totalVoters}명${r.abstain ? ` · 기권 ${r.abstain}` : ''}</p></div>
        <div class="row"><a class="btn lg" target="_blank" href="present.html?id=${encodeURIComponent(e.electionId)}">📺 개표 방송 시작</a></div></div>
      </div>
      ${r.tie ? '<div class="notice warn mt">⚖️ 최다 득표 동률이 발생했습니다. 선거 규정에 따라 처리하세요.</div>' : ''}
      <div class="card mt">
        ${sorted.map((c, i) => approval ? `
          <div style="padding:12px 0;border-bottom:1px solid #f1f2f6"><div class="row between"><span class="row" style="gap:10px">${avatar(c, 44)}<b style="font-size:17px">${esc(c.name)}</b></span>
            <span class="badge ${c.passed ? 'green' : 'red'}" style="font-size:14px">${c.passed ? '가결' : '부결'}</span></div>
            <div class="row small mt" style="margin-top:8px"><span>👍 찬성 <b>${c.yes}</b></span><span>👎 반대 <b>${c.no}</b></span>${c.abstain ? `<span class="muted">기권 ${c.abstain}</span>` : ''}<span class="muted">찬성률 ${pct(c.yesRate)}</span></div>
            <div class="progress" style="margin-top:6px;background:#fee2e2"><i style="width:${c.yesRate * 100}%;background:var(--green)"></i></div>
            ${namedChips(c)}</div>` : `
          <div style="padding:12px 0;border-bottom:1px solid #f1f2f6"><div class="row between"><span class="row" style="gap:10px"><b class="muted">${i + 1}위</b>${avatar(c, 44)}<span><b style="font-size:17px">${esc(c.name)}</b> <span class="muted small">기호 ${esc(c.number)}</span></span>${c.winner ? '<span class="badge green">🏆 당선</span>' : ''}</span>
            <b style="font-size:18px">${c.votes}표 <span class="muted small">${pct(c.rate)}</span></b></div>
            <div class="progress" style="margin-top:8px"><i style="width:${c.rate * 100}%"></i></div>${namedChips(c)}</div>`).join('')}
      </div>
      ${r.namedBallots ? `<div class="card mt"><div class="row between"><h3 style="margin:0">🪪 기명 투표 내역 (${r.namedBallots.length})</h3><button class="btn sm" id="nb-csv">⬇ CSV</button></div>
        <p class="muted small">공개 범위: ${r.namedVisibility === 'public' ? '🌐 유권자에게도 공개' : '👤 관리자만'}</p>
        <div class="table-wrap"><table><tr><th>소속</th><th>이름</th><th>선택</th></tr>${r.namedBallots.map((n) => `<tr><td>${esc(n.affiliation)}</td><td>${esc(n.name)}</td><td>${esc(n.choices)}</td></tr>`).join('')}</table></div></div>`
        : `<div class="notice info mt">🔒 비밀 투표로 진행되어 투표자별 선택 내역은 존재하지 않습니다.</div>`}
      <div class="row mt"><button class="btn" id="r-csv">⬇ 결과 CSV</button><button class="btn" onclick="print()">🖨 인쇄</button></div>`;
    $('#r-csv').onclick = () => downloadCSV(`${e.title}_개표결과.csv`, approval
      ? [['안건', '찬성', '반대', '기권', '찬성률', '결과'], ...r.candidates.map((c) => [c.name, c.yes, c.no, c.abstain, pct(c.yesRate), c.passed ? '가결' : '부결'])]
      : [['기호', '후보', '득표', '득표율', '당선'], ...sorted.map((c) => [c.number, c.name, c.votes, pct(c.rate), c.winner ? '당선' : '']), [], ['기권', r.abstain], ['투표수', r.totalBallots], ['선거인수', r.totalVoters]]);
    const nb = $('#nb-csv');
    if (nb) nb.onclick = () => downloadCSV(`${e.title}_기명투표내역.csv`, [['소속', '이름', '선택'], ...r.namedBallots.map((n) => [n.affiliation, n.name, n.choices])]);
  }

  function namedChips(c) {
    if (!c.voters || !c.voters.length) return '';
    const mk = { Y: '👍', N: '👎', A: '·' };
    return `<details class="mt" style="margin-top:8px"><summary class="small muted">투표자 보기 (${c.voters.length})</summary><div style="margin-top:6px">${c.voters.map((v) => `<span class="chip">${v.mark ? mk[v.mark] + ' ' : ''}${esc(v.name)}</span>`).join('')}</div></details>`;
  }
})();
