/* ===== VoteHub 유권자 화면 ===== */
(function () {
  const { api, esc, $, $$, toast, modal, confirmBox, withBusy, fmtDate, remain, statusBadge, modeBadge, avatar, TYPE } = VH;
  const app = $('#app');
  const S = {
    get token() { return sessionStorage.getItem('vh_voter_token'); },
    set token(v) { v ? sessionStorage.setItem('vh_voter_token', v) : sessionStorage.removeItem('vh_voter_token'); },
    voter: null, election: null, timer: null, gen: 0
  };
  const stale = (g) => g !== S.gen;

  window.addEventListener('hashchange', route);
  document.addEventListener('DOMContentLoaded', route);

  function route() {
    S.gen++;
    clearInterval(S.timer);
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
    window.scrollTo(0, 0);
    if (parts[0] === 'org' && parts[1]) return viewOrg(parts[1]);
    if (parts[0] === 'e' && parts[1] && parts[2]) return viewElection(parts[1], parts[2]);
    return viewHome();
  }

  const loading = (n = 3) => `<div class="grid c3">${'<div class="skeleton"></div>'.repeat(n)}</div>`;

  /* ---------------- 1. 기관 선택 ---------------- */
  async function viewHome() {
    app.innerHTML = `
      <section class="hero">
        <h1>🗳️ 온라인 투표</h1>
        <p data-app-tagline>안전하고 투명한 온라인 투표</p>
        <p class="small" style="opacity:.8">소속 기관을 선택하고, 명부에 등록된 정보로 본인 확인 후 투표하세요.</p>
      </section>
      <div class="row between mt2 mb">
        <h2 style="margin:0">기관 선택</h2>
        <input id="q" placeholder="🔍 기관명 검색" style="max-width:280px">
      </div>
      <div id="orgs">${loading()}</div>`;
    try {
      const g = S.gen;
      const orgs = await api('listOrgs');
      if (stale(g)) return;
      const render = (q = '') => {
        const list = orgs.filter((o) => o.orgName.toLowerCase().includes(q.toLowerCase()));
        $('#orgs').innerHTML = list.length ? `<div class="grid c3">${list.map((o) => `
          <a class="card click" href="#/org/${esc(o.orgId)}">
            <div class="row between"><h3 style="margin:0">${esc(o.orgName)}</h3>
              ${o.openCount ? `<span class="badge green"><span class="dot-live"></span> ${o.openCount}건 진행중</span>` : ''}</div>
            <p class="muted small" style="margin:8px 0 0">공개된 선거 ${o.electionCount}건</p>
          </a>`).join('')}</div>`
          : `<div class="empty"><div class="ico">🏫</div>${q ? '검색 결과가 없습니다.' : '등록된 기관이 없습니다.'}</div>`;
      };
      render();
      $('#q').addEventListener('input', (e) => render(e.target.value));
    } catch (e) { if ($('#orgs')) $('#orgs').innerHTML = `<div class="notice err">⚠️ ${esc(e.message)}</div>`; }
  }

  /* ---------------- 2. 선거 목록 ---------------- */
  async function viewOrg(orgId) {
    app.innerHTML = `<a href="#/" class="muted small">← 기관 선택</a><h2 class="mt" id="org-name">선거 목록</h2><div id="list">${loading()}</div>`;
    try {
      const g = S.gen;
      const [orgs, list] = await Promise.all([api('listOrgs'), api('listElections', { orgId })]);
      if (stale(g)) return;
      const org = orgs.find((o) => o.orgId === orgId);
      $('#org-name').textContent = (org ? org.orgName + ' · ' : '') + '선거 목록';
      $('#list').innerHTML = list.length ? `<div class="grid c2">${list.map((e) => `
        <a class="card click" href="#/e/${esc(orgId)}/${esc(e.electionId)}">
          <div class="row" style="gap:6px">${statusBadge(e.status)} ${modeBadge(e)} <span class="badge gray">${TYPE[e.type]}</span></div>
          <h3 class="mt" style="margin-bottom:6px">${esc(e.title)}</h3>
          <p class="muted small" style="margin:0">🕒 ${fmtDate(e.startAt)} ~ ${fmtDate(e.endAt)}</p>
          ${e.turnout ? turnoutBar(e.turnout) : ''}
        </a>`).join('')}</div>`
        : `<div class="empty"><div class="ico">📭</div>현재 공개된 선거가 없습니다.</div>`;
    } catch (e) { if ($('#list')) $('#list').innerHTML = `<div class="notice err">⚠️ ${esc(e.message)}</div>`; }
  }

  function turnoutBar(t) {
    const p = t.total ? Math.round((t.voted / t.total) * 1000) / 10 : 0;
    return `<div class="mt"><div class="row between small"><span class="muted">투표율</span><b>${p}% <span class="muted">(${t.voted}/${t.total})</span></b></div>
      <div class="progress mt" style="margin-top:6px"><i style="width:${p}%"></i></div></div>`;
  }

  /* ---------------- 3. 선거 상세 / 로그인 ---------------- */
  async function viewElection(orgId, electionId) {
    app.innerHTML = `<a href="#/org/${esc(orgId)}" class="muted small">← 선거 목록</a><div id="ebox" class="mt">${loading(1)}</div>`;
    let e;
    const g = S.gen;
    try {
      const list = await api('listElections', { orgId });
      if (stale(g)) return;
      e = list.find((x) => x.electionId === electionId);
      if (!e) throw new Error('선거를 찾을 수 없거나 아직 공개되지 않은 선거입니다. (관리자: 선거 개요에서 [지금 공개하기] 또는 [지금 시작])');
    } catch (err) { if (!stale(g)) $('#ebox').innerHTML = `<div class="notice err">⚠️ ${esc(err.message)}</div>`; return; }
    S.election = e;

    const authLabel = e.authType === 'phone' ? '휴대폰 번호' : '생년월일 (6자리)';
    const authPh = e.authType === 'phone' ? '01012345678' : '예) 050315';
    $('#ebox').innerHTML = `
      <div class="narrow">
        <div class="card">
          <div class="row" style="gap:6px">${statusBadge(e.status)} ${modeBadge(e)} <span class="badge gray">${TYPE[e.type]}${e.type === 'multi' ? ` · 최대 ${e.maxChoices}명` : ''}</span></div>
          <h2 class="mt">${esc(e.title)}</h2>
          ${e.description ? `<p class="muted pre">${esc(e.description)}</p>` : ''}
          <p class="small muted" style="margin:0">🕒 ${fmtDate(e.startAt)} ~ ${fmtDate(e.endAt)}</p>
          ${e.status === 'open' ? `<p class="small" style="margin:6px 0 0">⏳ 마감까지 <b id="cd">${remain(e.endAt)}</b></p>` : ''}
          ${e.status === 'upcoming' ? `<p class="small" style="margin:6px 0 0">⏳ 시작까지 <b id="cd">${remain(e.startAt)}</b></p>` : ''}
          ${e.turnout ? turnoutBar(e.turnout) : ''}
        </div>
        <div id="ebody" class="mt"></div>
      </div>`;
    if (e.status === 'open' || e.status === 'upcoming') {
      const target = e.status === 'open' ? e.endAt : e.startAt;
      S.timer = setInterval(() => {
        const el = $('#cd'); if (!el) return clearInterval(S.timer);
        el.textContent = remain(target);
        if (target - Date.now() <= 0) { clearInterval(S.timer); route(); }
      }, 1000);
    }

    const body = $('#ebody');
    if (e.status === 'open') {
      body.innerHTML = `
        <div class="card">
          <h3>🔐 본인 확인</h3>
          <p class="muted small">관리자가 등록한 유권자 명부의 정보와 일치해야 투표할 수 있습니다.</p>
          <form id="login">
            <label class="f"><span>고유번호 (학번·사번 등)</span><input name="uniqueNo" required autocomplete="off"></label>
            <label class="f"><span>이름</span><input name="name" required autocomplete="off"></label>
            <label class="f"><span>${authLabel}</span><input name="authValue" inputmode="numeric" placeholder="${authPh}" required autocomplete="off"></label>
            <label class="f"><span>비밀번호</span><input name="password" type="password" required placeholder="처음이면 안내받은 임시 비밀번호"></label>
            ${e.ballotMode === 'named' ? namedNotice(e) : `<div class="notice info mb">🔒 <div><b>비밀투표</b><br><span class="small">누가 어느 후보에게 투표했는지는 저장되지 않습니다. 관리자도 확인할 수 없습니다.</span></div></div>`}
            <button class="btn primary lg block">본인 확인 후 투표하기</button>
          </form>
        </div>
        ${receiptCard(e)}`;
      $('#login').addEventListener('submit', (ev) => { ev.preventDefault(); doLogin(ev.target, e); });
    } else if (e.status === 'closed') {
      body.innerHTML = `<div id="pubres"></div>${receiptCard(e)}`;
      if (e.resultsPublic) loadPublicResults(e);
      else $('#pubres').innerHTML = `<div class="card"><div class="empty" style="padding:24px"><div class="ico">🔏</div>투표가 종료되었습니다.<br>결과는 관리자 발표를 기다려 주세요.</div></div>`;
    } else {
      body.innerHTML = `<div class="card"><div class="empty" style="padding:24px"><div class="ico">⏰</div>아직 투표 시작 전입니다.</div></div>`;
    }
    bindReceipt(e);
  }

  function namedNotice(e) {
    return `<div class="notice warn mb">🪪 <div><b>기명 투표입니다</b><br><span class="small">이 선거는 투표자의 이름과 선택 내용이 함께 기록되며,
      ${e.namedVisibility === 'public' ? '<b>결과 공개 시 다른 유권자에게도 공개</b>됩니다.' : '<b>관리자</b>가 확인할 수 있습니다.'}</span></div></div>`;
  }

  function receiptCard(e) {
    return `<div class="card mt flat">
      <h3 style="font-size:15px">🧾 내 표 확인</h3>
      <p class="muted small">투표 완료 시 받은 영수증 번호로 내 표가 집계함에 정상 저장되었는지 확인할 수 있습니다.</p>
      <div class="row"><input id="rc" class="grow mono" placeholder="영수증 번호 12자리" style="flex:1;min-width:160px"><button class="btn" id="rc-btn">확인</button></div>
    </div>`;
  }
  function bindReceipt(e) {
    const b = $('#rc-btn'); if (!b) return;
    b.onclick = () => withBusy(b, async () => {
      const r = await api('verifyReceipt', { electionId: e.electionId, receipt: $('#rc').value });
      r.found ? toast('✅ 투표지가 정상적으로 저장되어 있습니다.', 'success', 4000) : toast('해당 영수증 번호를 찾을 수 없습니다.', 'error');
    });
  }

  async function doLogin(form, e) {
    const fd = Object.fromEntries(new FormData(form));
    const btn = form.querySelector('button');
    try {
      const r = await withBusy(btn, () => api('voterLogin', Object.assign({ electionId: e.electionId }, fd)));
      if (r.hasVoted) {
        await modal({ title: '이미 투표하셨습니다', html: `<p><b>${esc(r.name)}</b>님은 이 선거에 이미 참여하셨습니다.<br>참여해 주셔서 감사합니다.</p>` });
        return;
      }
      S.token = r.token; S.voter = r;
      r.needPwChange ? viewChangePw(e) : viewBallot();
    } catch (_) { }
  }

  /* ---------------- 4. 비밀번호 변경 ---------------- */
  function viewChangePw(e) {
    app.innerHTML = `<div class="narrow">
      <div class="steps"><div class="on"></div><div class="on"></div><div></div><div></div></div>
      <div class="card">
        <h2>🔑 비밀번호 변경</h2>
        <p class="muted">${esc(S.voter.name)}님, 처음 접속하셨습니다. 안전한 투표를 위해 임시 비밀번호를 새 비밀번호로 변경해 주세요.</p>
        <form id="pw">
          <label class="f"><span>새 비밀번호</span><input type="password" name="p1" required minlength="6" autocomplete="new-password"></label>
          <label class="f"><span>새 비밀번호 확인</span><input type="password" name="p2" required autocomplete="new-password"></label>
          <p class="hint">• 6자 이상, 영문과 숫자를 모두 포함 • 임시 비밀번호와 달라야 합니다</p>
          <button class="btn primary lg block mt">변경하고 투표하러 가기</button>
        </form>
      </div></div>`;
    $('#pw').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const { p1, p2 } = Object.fromEntries(new FormData(ev.target));
      if (p1 !== p2) return toast('새 비밀번호가 일치하지 않습니다.', 'error');
      try {
        await withBusy(ev.target.querySelector('button'), () => api('voterChangePassword', { token: S.token, newPassword: p1 }));
        toast('비밀번호가 변경되었습니다.', 'success');
        viewBallot();
      } catch (err) { if (err.code === 'AUTH') sessionExpired(); }
    });
  }

  function sessionExpired() {
    S.token = null;
    modal({ title: '세션 만료', html: '<p>보안을 위해 세션이 만료되었습니다. 다시 로그인해 주세요.</p>' }).then(route);
  }

  /* ---------------- 5. 투표지 ---------------- */
  async function viewBallot() {
    app.innerHTML = `<div class="narrow">${loading(1)}</div>`;
    let b;
    try { b = await api('getBallot', { token: S.token }); }
    catch (err) {
      if (err.code === 'AUTH') return sessionExpired();
      if (err.code === 'PWCHANGE') return viewChangePw(S.election);
      app.innerHTML = `<div class="narrow notice err">⚠️ ${esc(err.message)}</div>`; return;
    }
    const sel = { picks: [], marks: {} };
    const multi = b.type === 'multi', approval = b.type === 'approval';
    const max = multi ? b.maxChoices : 1;
    const guide = approval ? '각 안건에 대해 찬성 또는 반대를 선택하세요.' : multi ? `최대 <b>${max}명</b>까지 선택할 수 있습니다.` : '<b>1명</b>을 선택하세요.';

    app.innerHTML = `<div class="narrow">
      <div class="steps"><div class="on"></div><div class="on"></div><div class="on"></div><div></div></div>
      <div class="card">
        <div class="row between"><span class="badge gray">${esc(b.voter.affiliation || '')} ${esc(b.voter.name)}님</span>${modeBadge(b)}</div>
        <h2 class="mt">${esc(b.title)}</h2>
        <p class="muted">${guide}</p>
        <div id="cands" class="grid" style="gap:10px"></div>
        ${b.allowAbstain && !approval ? `<label class="check mt"><input type="checkbox" id="abstain"><div><b>기권</b><small>어느 후보도 선택하지 않고 투표에 참여합니다.</small></div></label>` : ''}
        ${b.ballotMode === 'named' ? `<div class="mt">${namedNotice(b)}</div>` : ''}
        <button class="btn primary lg block mt" id="submit" disabled>선택 완료</button>
        <p class="hint" style="text-align:center">제출 후에는 변경할 수 없습니다.</p>
      </div></div>`;

    const box = $('#cands');
    box.innerHTML = b.candidates.map((c) => `
      <div class="cand" data-id="${esc(c.candidateId)}" ${approval ? 'style="cursor:default;flex-direction:column;align-items:stretch"' : ''}>
        <div class="row" style="gap:14px;flex-wrap:nowrap">
          ${avatar(c, 64)}
          <div style="min-width:0;flex:1;padding-right:36px">
            <div class="num">${approval ? '안건' : '기호'} ${esc(c.number)}</div>
            <div class="nm">${esc(c.name)}</div>
            ${c.subtitle ? `<div class="sub">${esc(c.subtitle)}</div>` : ''}
            ${c.description ? `<a href="#" class="more" data-more>공약·설명 보기 ›</a>` : ''}
          </div>
          ${approval ? '' : '<div class="chk">✓</div>'}
        </div>
        ${approval ? `<div class="yn"><button class="Y" data-m="Y">👍 찬성</button><button class="N" data-m="N">👎 반대</button>${b.allowAbstain ? '<button class="A" data-m="A">기권</button>' : ''}</div>` : ''}
      </div>`).join('');

    const abst = $('#abstain');
    const refresh = () => {
      $$('.cand', box).forEach((el) => {
        const id = el.dataset.id;
        if (approval) $$('.yn button', el).forEach((x) => x.classList.toggle('on', sel.marks[id] === x.dataset.m));
        else el.classList.toggle('on', sel.picks.includes(id));
      });
      const ok = approval ? b.candidates.every((c) => sel.marks[c.candidateId]) : (sel.picks.length > 0 || (abst && abst.checked));
      $('#submit').disabled = !ok;
      $('#submit').textContent = approval ? `선택 완료 (${Object.keys(sel.marks).length}/${b.candidates.length})`
        : abst && abst.checked ? '기권으로 제출' : multi ? `선택 완료 (${sel.picks.length}/${max})` : '선택 완료';
    };

    box.addEventListener('click', (ev) => {
      const card = ev.target.closest('.cand'); if (!card) return;
      const id = card.dataset.id;
      const c = b.candidates.find((x) => x.candidateId === id);
      if (ev.target.closest('[data-more]')) {
        ev.preventDefault();
        modal({ title: `${approval ? '안건' : '기호'} ${c.number} ${c.name}`, html: `<div class="row" style="flex-wrap:nowrap">${avatar(c, 72)}<div>${c.subtitle ? `<b>${esc(c.subtitle)}</b>` : ''}</div></div><p class="pre mt">${esc(c.description)}</p>` });
        return;
      }
      if (approval) {
        const m = ev.target.closest('[data-m]'); if (!m) return;
        sel.marks[id] = m.dataset.m;
      } else {
        if (abst) abst.checked = false;
        if (sel.picks.includes(id)) sel.picks = sel.picks.filter((x) => x !== id);
        else if (!multi) sel.picks = [id];
        else if (sel.picks.length < max) sel.picks.push(id);
        else toast(`최대 ${max}명까지 선택할 수 있습니다.`, 'error');
      }
      refresh();
    });
    if (abst) abst.addEventListener('change', () => { if (abst.checked) sel.picks = []; refresh(); });
    refresh();

    $('#submit').onclick = async () => {
      const summary = approval
        ? b.candidates.map((c) => `<div class="row between" style="padding:6px 0;border-bottom:1px solid #f1f2f6"><span>${esc(c.name)}</span><b>${{ Y: '👍 찬성', N: '👎 반대', A: '기권' }[sel.marks[c.candidateId]]}</b></div>`).join('')
        : sel.picks.length ? sel.picks.map((id) => { const c = b.candidates.find((x) => x.candidateId === id); return `<div class="row" style="padding:6px 0">${avatar(c, 40)}<b>기호 ${esc(c.number)} ${esc(c.name)}</b></div>`; }).join('')
        : '<p><b>기권</b></p>';
      const ok = await modal({ title: '투표 내용 확인', html: `<p class="muted small">아래 내용으로 투표합니다. 제출 후에는 변경할 수 없습니다.</p>${summary}`,
        buttons: [{ label: '다시 선택', value: false }, { label: '🗳️ 최종 제출', cls: 'primary', value: true }] });
      if (!ok) return;
      try {
        const r = await withBusy($('#submit'), () => api('castVote', { token: S.token, choice: approval ? { marks: sel.marks } : { picks: sel.picks } }));
        S.token = null;
        viewDone(r, b);
      } catch (err) { if (err.code === 'AUTH') sessionExpired(); }
    };
  }

  /* ---------------- 6. 완료 ---------------- */
  function viewDone(r, b) {
    app.innerHTML = `<div class="narrow">
      <div class="steps"><div class="on"></div><div class="on"></div><div class="on"></div><div class="on"></div></div>
      <div class="card" style="text-align:center">
        <div class="big-check">✓</div>
        <h2>투표가 완료되었습니다</h2>
        <p class="muted">${esc(b.title)}에 참여해 주셔서 감사합니다.</p>
        <p class="small muted mt">투표 영수증 번호</p>
        <div class="receipt mono" id="rcpt">${esc(r.receipt)}</div>
        <p class="hint">이 번호로 내 표가 정상 저장되었는지 확인할 수 있습니다. ${r.ballotMode === 'named' ? '' : '영수증에는 선택 내용이 포함되지 않습니다.'}</p>
        <div class="row mt" style="justify-content:center">
          <button class="btn" id="copy">📋 복사</button>
          <a class="btn primary" href="#/org/${esc(b.orgId)}">선거 목록으로</a>
        </div>
      </div></div>`;
    $('#copy').onclick = () => navigator.clipboard.writeText(r.receipt).then(() => toast('복사되었습니다.', 'success'));
  }

  /* ---------------- 공개 결과 ---------------- */
  async function loadPublicResults(e) {
    const box = $('#pubres'), g = S.gen;
    box.innerHTML = '<div class="skeleton"></div>';
    try {
      const r = await api('getPublicResults', { electionId: e.electionId });
      if (stale(g)) return;
      box.innerHTML = `<div class="card">${window.renderResultSummary ? window.renderResultSummary(r) : simpleResult(r)}
        <a class="btn block mt" target="_blank" href="present.html?id=${encodeURIComponent(e.electionId)}&public=1">📺 개표 결과 애니메이션 보기</a></div>`;
    } catch (err) { if (!stale(g)) box.innerHTML = `<div class="notice err">⚠️ ${esc(err.message)}</div>`; }
  }

  function simpleResult(r) {
    const pct = (x) => (Math.round(x * 1000) / 10) + '%';
    let html = `<h3>📊 개표 결과</h3><p class="muted small">투표율 ${pct(r.turnout)} (${r.totalBallots}/${r.totalVoters})</p>`;
    if (r.type === 'approval') {
      html += r.candidates.map((c) => `<div class="mt"><div class="row between"><b>${esc(c.name)}</b><span class="badge ${c.passed ? 'green' : 'red'}">${c.passed ? '가결' : '부결'}</span></div>
        <div class="small muted">찬성 ${c.yes} · 반대 ${c.no}${c.abstain ? ' · 기권 ' + c.abstain : ''}</div>
        <div class="progress" style="margin-top:6px"><i style="width:${c.yesRate * 100}%;background:var(--green)"></i></div></div>`).join('');
    } else {
      const sorted = r.candidates.slice().sort((a, b) => b.votes - a.votes);
      html += sorted.map((c) => `<div class="mt"><div class="row between"><span class="row" style="gap:8px">${avatar(c, 32)}<b>${esc(c.number)}. ${esc(c.name)}</b>${c.winner ? '<span class="badge green">🏆 당선</span>' : ''}</span><b>${c.votes}표 <span class="muted small">${pct(c.rate)}</span></b></div>
        <div class="progress" style="margin-top:6px"><i style="width:${c.rate * 100}%"></i></div></div>`).join('');
      if (r.abstain) html += `<p class="small muted mt">기권 ${r.abstain}표</p>`;
    }
    if (r.namedBallots) {
      html += `<details class="mt"><summary><b>🪪 기명 투표 내역 (${r.namedBallots.length})</b></summary><div class="table-wrap mt" style="max-height:300px"><table><tr><th>소속</th><th>이름</th><th>선택</th></tr>
        ${r.namedBallots.map((n) => `<tr><td>${esc(n.affiliation)}</td><td>${esc(n.name)}</td><td>${esc(n.choices)}</td></tr>`).join('')}</table></div></details>`;
    }
    return html;
  }
})();
