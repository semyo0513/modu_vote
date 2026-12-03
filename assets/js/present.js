/* ===== VoteHub 개표 방송 ===== */
(function () {
  const { api, esc, $, $$, avatar, TYPE } = VH;
  const qs = new URLSearchParams(location.search);
  const ID = qs.get('id'), PUBLIC = qs.get('public') === '1';
  const stage = $('#stage');
  const COLORS = ['#818cf8', '#f472b6', '#fbbf24', '#34d399', '#22d3ee', '#a78bfa', '#fb7185', '#a3e635', '#60a5fa', '#f97316'];
  const P = { data: null, election: null, scenes: [], idx: 0, timers: [], raf: 0, mode: 'race', showNames: true, liveTimer: 0 };
  const pct = (x) => (Math.round((x || 0) * 1000) / 10).toFixed(1) + '%';
  const sleep = (ms) => new Promise((r) => P.timers.push(setTimeout(r, ms)));
  const ease = (t) => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);

  init();

  async function init() {
    if (!ID) return fail('선거 ID가 없습니다.');
    try {
      if (PUBLIC) {
        P.data = await api('getPublicResults', { electionId: ID });
        P.election = P.data.election;
      } else {
        const token = localStorage.getItem('vh_admin_token');
        if (!token) return fail('관리자 로그인이 필요합니다.', true);
        P.election = await api('getElection', { token, electionId: ID });
        if (P.election.status === 'closed') P.data = await api('getResults', { token, electionId: ID });
      }
    } catch (e) { return fail(e.message, e.code === 'AUTH'); }
    document.title = P.election.title + ' · 개표 방송';
    const st = P.election.status;
    if (st === 'closed') {
      P.scenes = ['intro', 'turnout', 'countdown', 'bars', 'final'];
      if (P.data.ballotMode === 'named' && P.data.candidates.some((c) => c.voters)) $('#c-names').classList.remove('hidden');
    } else if (st === 'open') P.scenes = ['live'];
    else P.scenes = ['waiting'];
    if (P.data && P.data.type === 'approval') $('#c-mode').classList.add('hidden');
    setupControls();
    go(0);
  }

  function fail(msg, login) {
    stage.innerHTML = `<div class="scene"><div class="err-box"><h2>⚠️ ${esc(msg)}</h2>${login ? '<p><a href="admin.html">관리자 로그인 →</a></p>' : ''}</div></div>`;
  }

  /* ---------------- 컨트롤 ---------------- */
  function setupControls() {
    const ctrl = $('#ctrl');
    ctrl.classList.remove('hidden');
    $('#c-prev').onclick = () => go(P.idx - 1);
    $('#c-next').onclick = () => go(P.idx + 1);
    $('#c-restart').onclick = () => go(0);
    $('#c-fs').onclick = fullscreen;
    $('#c-mode').onchange = (e) => { P.mode = e.target.value; if (P.scenes[P.idx] === 'bars') go(P.idx); };
    $('#c-names').onclick = () => { P.showNames = !P.showNames; $('#c-names').style.opacity = P.showNames ? 1 : .5; if (P.scenes[P.idx] === 'bars') go(P.idx); };
    document.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'SELECT') return;
      if (e.key === ' ' || e.key === 'ArrowRight' || e.key === 'Enter' || e.key === 'PageDown') { e.preventDefault(); go(P.idx + 1); }
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(P.idx - 1);
      if (e.key === 'f' || e.key === 'F') fullscreen();
    });
    let idle;
    const wake = () => { ctrl.classList.remove('idle'); clearTimeout(idle); idle = setTimeout(() => ctrl.classList.add('idle'), 2500); };
    document.addEventListener('mousemove', wake); wake();
  }
  function fullscreen() { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => { }); }

  function go(i) {
    if (i < 0 || i >= P.scenes.length) return;
    P.timers.forEach(clearTimeout); P.timers = [];
    cancelAnimationFrame(P.raf); clearInterval(P.liveTimer);
    confetti.stop();
    P.idx = i;
    $('#c-dots').innerHTML = P.scenes.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('');
    ({ intro, turnout, countdown, bars, final, live, waiting })[P.scenes[i]]();
  }
  const next = () => go(P.idx + 1);
  const scene = (html) => { stage.innerHTML = `<div class="scene">${html}</div>`; return stage.firstElementChild; };

  /* ---------------- 장면들 ---------------- */
  function intro() {
    const e = P.election;
    scene(`<div class="kicker">${P.data.ballotMode === 'named' ? '🪪 기명 투표' : '🔒 비밀 투표'} · ${TYPE[e.type] || ''}</div>
      <div class="title">${esc(e.title)}</div>
      <div class="sub">개표 결과 발표</div>
      <button class="press" id="go">개표 시작 <kbd>Space</kbd></button>`);
    $('#go').onclick = next;
  }

  function turnout() {
    const d = P.data, R = 45, C = 2 * Math.PI * R;
    scene(`<div class="kicker">TURNOUT</div><div class="title" style="font-size:clamp(28px,4vw,56px)">최종 투표율</div>
      <div class="gauge"><svg viewBox="0 0 100 100"><defs><linearGradient id="gg" x1="0" x2="1"><stop offset="0" stop-color="#818cf8"/><stop offset="1" stop-color="#f472b6"/></linearGradient></defs>
        <circle cx="50" cy="50" r="${R}" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="7"/>
        <circle id="arc" cx="50" cy="50" r="${R}" fill="none" stroke="url(#gg)" stroke-width="7" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C}"/></svg>
        <div class="num"><b id="tp">0.0%</b><span id="tc">0 / ${d.totalVoters}명</span></div></div>
      ${d.abstain ? `<div class="sub" style="margin-top:2vh">기권 ${d.abstain}표</div>` : ''}`);
    animate(2600, (t) => {
      const k = easeOut(t);
      $('#arc').setAttribute('stroke-dashoffset', C * (1 - d.turnout * k));
      $('#tp').textContent = pct(d.turnout * k);
      $('#tc').textContent = `${Math.round(d.totalBallots * k).toLocaleString()} / ${d.totalVoters.toLocaleString()}명`;
    });
  }

  function countdown() {
    let n = 3;
    const tick = () => {
      if (n === 0) return next();
      scene(`<div class="kicker">개표를 시작합니다</div><div class="count" key="${n}">${n}</div>`);
      n--; P.timers.push(setTimeout(tick, 1000));
    };
    tick();
  }

  function bars() {
    const d = P.data;
    if (d.type === 'approval') return approvalBars();
    const cands = d.candidates.map((c, i) => Object.assign({}, c, { color: COLORS[i % COLORS.length], cur: 0 }));
    const n = cands.length;
    const named = P.showNames && cands.some((c) => c.voters && c.voters.length);
    const avail = window.innerHeight * 0.62;
    const gap = named ? 46 : 16;
    const rowH = Math.max(40, Math.min(92, avail / n - gap));
    const maxV = Math.max(1, ...cands.map((c) => c.votes));
    const el = scene(`<div class="kicker">LIVE COUNTING</div><div class="title" style="font-size:clamp(24px,3.2vw,46px);margin:1vh 0">${esc(P.election.title)}</div>
      <div class="bars" id="bars" style="height:${n * (rowH + gap)}px">${cands.map((c, i) => `
        <div class="bar-row" id="r${i}" style="height:${rowH}px;top:${i * (rowH + gap)}px">
          <div class="who">${avatar(c, Math.min(rowH, 64))}<div style="min-width:0"><div class="no">기호 ${esc(c.number)}</div><div class="nm">${esc(c.name)}<span class="crown-slot"></span></div></div></div>
          <div class="track"><div class="fill" style="background:linear-gradient(90deg, ${c.color}cc, ${c.color})"></div><div class="val">0<small>0.0%</small></div>${named ? '<div class="chips"></div>' : ''}</div>
        </div>`).join('')}</div>`);
    const rows = cands.map((_, i) => $('#r' + i, el));
    const setBar = (i, v) => {
      const c = cands[i]; c.cur = v;
      const row = rows[i];
      row.querySelector('.fill').style.width = (v / maxV) * 82 + '%';
      const val = row.querySelector('.val');
      val.style.left = (v / maxV) * 82 + '%';
      val.innerHTML = `${Math.round(v).toLocaleString()}<small>${pct(d.totalBallots ? v / d.totalBallots : 0)}</small>`;
    };
    const reorder = (by) => {
      const order = cands.map((c, i) => i).sort((a, b) => by(b) - by(a));
      order.forEach((ci, pos) => (rows[ci].style.top = pos * (rowH + gap) + 'px'));
    };
    const finish = () => {
      cands.forEach((c, i) => setBar(i, c.votes));
      reorder((i) => cands[i].votes + (cands[i].winner ? 0.5 : 0));
      P.timers.push(setTimeout(() => {
        cands.forEach((c, i) => {
          if (c.winner && c.votes > 0) { rows[i].classList.add('win'); rows[i].querySelector('.crown-slot').innerHTML = '<span class="crown">👑</span>'; }
          if (named) rows[i].querySelector('.chips').innerHTML = (c.voters || []).map((v, k) => `<span style="animation-delay:${k * 25}ms">${esc(v.name)}</span>`).join('');
        });
        confetti.burst(160);
      }, 1000));
    };

    if (P.mode === 'race') {
      // 레이스: 후보마다 다른 속도 곡선 → 중간에 순위가 뒤바뀌는 긴장감, 마지막엔 실제 득표로 수렴
      const k = cands.map(() => 0.55 + Math.random() * 1.1);
      let lastSort = 0;
      animate(6500, (t, now) => {
        cands.forEach((c, i) => setBar(i, c.votes * Math.pow(ease(t), k[i])));
        if (now - lastSort > 450) { lastSort = now; reorder((i) => cands[i].cur); }
      }, finish);
    } else {
      // 하위부터 한 명씩 공개, 1위는 드럼롤 후 공개
      const order = cands.map((c, i) => i).sort((a, b) => cands[a].votes - cands[b].votes);
      rows.forEach((r) => (r.style.opacity = .35));
      (async () => {
        for (let s = 0; s < order.length; s++) {
          const i = order[s], last = s === order.length - 1;
          await sleep(last ? 2200 : 900);
          rows[i].style.opacity = 1;
          await new Promise((res) => animate(last ? 2200 : 1300, (t) => setBar(i, cands[i].votes * easeOut(t)), res));
        }
        finish();
      })();
    }
  }

  function approvalBars() {
    const d = P.data;
    const n = d.candidates.length;
    const rowH = Math.max(56, Math.min(100, (window.innerHeight * 0.6) / n - 22));
    const el = scene(`<div class="kicker">찬반 개표</div><div class="title" style="font-size:clamp(24px,3.2vw,46px);margin:1vh 0">${esc(P.election.title)}</div>
      <div style="margin-top:3vh;display:grid;gap:22px;text-align:left">${d.candidates.map((c, i) => {
        const tot = c.yes + c.no + c.abstain || 1;
        return `<div class="bar-row" style="position:relative;height:${rowH}px" data-i="${i}">
          <div class="who">${avatar(c, Math.min(rowH, 64))}<div style="min-width:0"><div class="no">안건 ${esc(c.number)}</div><div class="nm">${esc(c.name)}</div></div></div>
          <div class="track" style="overflow:hidden;display:flex;align-items:center">
            <div class="yn-fill" data-w="${(c.yes / tot) * 100}" style="left:0;width:0;background:linear-gradient(90deg,#059669,#34d399)">👍 ${c.yes}</div>
            <div class="yn-fill" data-w="${(c.no / tot) * 100}" style="right:0;width:0;justify-content:flex-end;background:linear-gradient(90deg,#f87171,#dc2626)">${c.no} 👎</div>
            <div class="stamp-slot" style="position:absolute;left:50%;transform:translateX(-50%)"></div>
          </div></div>`;
      }).join('')}</div>`);
    const rows = $$('.bar-row', el);
    (async () => {
      for (let i = 0; i < rows.length; i++) {
        await sleep(i ? 900 : 300);
        $$('.yn-fill', rows[i]).forEach((f) => (f.style.width = f.dataset.w + '%'));
      }
      await sleep(2800);
      rows.forEach((r, i) => {
        const c = d.candidates[i];
        r.querySelector('.stamp-slot').innerHTML = `<span class="stamp" style="color:${c.passed ? '#fde047' : '#fecaca'};border-color:currentColor;background:rgba(0,0,0,.45);animation-delay:${i * 250}ms">${c.passed ? '가결' : '부결'} ${pct(c.yesRate)}</span>`;
      });
      if (d.candidates.some((c) => c.passed)) confetti.burst(120);
    })();
  }

  function final() {
    const d = P.data;
    if (d.type === 'approval') {
      scene(`<div class="kicker">FINAL RESULT</div><div class="title" style="font-size:clamp(28px,4vw,60px)">최종 결과</div>
        <div class="winners">${d.candidates.map((c, i) => `<div class="wcard" style="animation-delay:${i * 200}ms">${avatar(c, Math.min(220, window.innerHeight * 0.22))}
          <div class="nm" style="font-size:clamp(22px,3.4vh,44px)">${esc(c.name)}</div>
          <div class="ribbon" style="${c.passed ? '' : 'background:linear-gradient(135deg,#9ca3af,#4b5563);color:#fff'}">${c.passed ? '✅ 가결' : '❌ 부결'}</div>
          <div class="meta" style="margin-top:1vh">찬성 ${c.yes} · 반대 ${c.no}${c.abstain ? ' · 기권 ' + c.abstain : ''}</div></div>`).join('')}</div>`);
      if (d.candidates.some((c) => c.passed)) confetti.start();
      return;
    }
    const winners = d.candidates.filter((c) => c.winner && c.votes > 0).sort((a, b) => b.votes - a.votes);
    if (!winners.length) { scene(`<div class="title">당선자 없음</div><div class="sub">유효 득표가 없습니다.</div>`); return; }
    const size = winners.length > 3 ? Math.min(160, window.innerHeight * 0.18) : Math.min(280, window.innerHeight * 0.3);
    const label = d.tie && d.type === 'single' ? '⚖️ 동률' : '🏆 당선';
    scene(`<div class="kicker">${d.tie ? 'TIE' : 'WINNER'}</div>
      <div class="title" style="font-size:clamp(26px,3.6vw,52px);margin:1vh 0">${d.tie ? '최다 득표 동률' : esc(P.election.title)}</div>
      <div class="winners">${winners.map((c, i) => `<div class="wcard" style="animation-delay:${400 + i * 250}ms">${avatar(c, size)}
        <div class="nm">${esc(c.name)}</div><div class="ribbon">${label}</div>
        <div class="meta" style="margin-top:1.5vh">기호 ${esc(c.number)} · ${c.votes.toLocaleString()}표 (${pct(c.rate)})</div></div>`).join('')}</div>
      <div class="sub" style="margin-top:4vh">투표율 ${pct(d.turnout)} · 총 ${d.totalBallots.toLocaleString()}표</div>`);
    P.timers.push(setTimeout(() => confetti.start(), 600));
  }

  async function live() {
    const e = P.election, token = localStorage.getItem('vh_admin_token');
    scene(`<div class="kicker"><span class="dot-live"></span> LIVE · 투표 진행중</div><div class="title" style="font-size:clamp(28px,4.4vw,64px)">${esc(e.title)}</div>
      <div class="sub">마감까지 <b id="lv-cd">-</b></div>
      <div class="gauge" style="width:min(36vh,70vw)"><svg viewBox="0 0 100 100"><defs><linearGradient id="gg" x1="0" x2="1"><stop offset="0" stop-color="#34d399"/><stop offset="1" stop-color="#818cf8"/></linearGradient></defs>
        <circle cx="50" cy="50" r="45" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="7"/>
        <circle id="arc" cx="50" cy="50" r="45" fill="none" stroke="url(#gg)" stroke-width="7" stroke-linecap="round" stroke-dasharray="${2 * Math.PI * 45}" stroke-dashoffset="${2 * Math.PI * 45}" style="transition:stroke-dashoffset 1.2s cubic-bezier(.2,.8,.2,1)"/></svg>
        <div class="num"><b id="tp">-</b><span id="tc"></span></div></div>
      <div class="live-grid" id="aff"></div>
      <div class="sub small" style="margin-top:2vh;opacity:.7">투표 종료 후 이 화면을 새로고침하면 개표 방송이 시작됩니다. 득표 현황은 종료 전까지 봉인됩니다.</div>`);
    const C = 2 * Math.PI * 45;
    const draw = async () => {
      let s; try { s = await api('getStats', { token, electionId: ID }); } catch (err) { return; }
      if (s.election.status === 'closed') { location.reload(); return; }
      const r = s.total ? s.voted / s.total : 0;
      $('#arc').setAttribute('stroke-dashoffset', C * (1 - r));
      $('#tp').textContent = pct(r);
      $('#tc').textContent = `${s.voted.toLocaleString()} / ${s.total.toLocaleString()}명`;
      $('#aff').innerHTML = s.byAffiliation.slice(0, 12).map((a) => { const x = a.total ? a.voted / a.total : 0; return `<div class="it"><div class="row between small"><b>${esc(a.affiliation)}</b><span>${pct(x)}</span></div><div class="progress" style="margin-top:6px"><i style="width:${x * 100}%"></i></div></div>`; }).join('');
      P.election.endAt = s.election.endAt;
    };
    await draw();
    P.liveTimer = setInterval(draw, 5000);
    const cd = () => { const el = $('#lv-cd'); if (el) el.textContent = VH.remain(P.election.endAt); if (P.election.endAt <= Date.now()) P.timers.push(setTimeout(() => location.reload(), 2500)); else P.timers.push(setTimeout(cd, 1000)); };
    cd();
  }

  function waiting() {
    scene(`<div class="kicker">STAND BY</div><div class="title">${esc(P.election.title)}</div><div class="sub">아직 투표가 시작되지 않았습니다.</div>`);
  }

  /* ---------------- 유틸: 애니메이션 / 컨페티 ---------------- */
  function animate(duration, step, done) {
    const t0 = performance.now();
    const frame = (now) => {
      const t = Math.min(1, (now - t0) / duration);
      step(t, now);
      if (t < 1) P.raf = requestAnimationFrame(frame); else if (done) done();
    };
    P.raf = requestAnimationFrame(frame);
  }

  const confetti = (() => {
    const cv = $('#confetti'), ctx = cv.getContext('2d');
    let parts = [], running = false, stream = false, raf;
    const resize = () => { cv.width = innerWidth * devicePixelRatio; cv.height = innerHeight * devicePixelRatio; };
    addEventListener('resize', resize); resize();
    const spawn = (n, burst) => {
      for (let i = 0; i < n; i++) parts.push({
        x: burst ? cv.width / 2 + (Math.random() - .5) * cv.width * .3 : Math.random() * cv.width,
        y: burst ? cv.height * .55 : -20, vx: (Math.random() - .5) * (burst ? 26 : 4) * devicePixelRatio,
        vy: (burst ? -Math.random() * 26 - 8 : Math.random() * 3 + 2) * devicePixelRatio,
        s: (Math.random() * 8 + 6) * devicePixelRatio, r: Math.random() * 6, vr: (Math.random() - .5) * .3,
        c: COLORS[Math.floor(Math.random() * COLORS.length)], life: 0
      });
    };
    const loop = () => {
      ctx.clearRect(0, 0, cv.width, cv.height);
      if (stream && Math.random() < .6) spawn(3, false);
      parts.forEach((p) => {
        p.vy += .35 * devicePixelRatio * .5; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.r += p.vr; p.life++;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c;
        ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
      });
      parts = parts.filter((p) => p.y < cv.height + 40);
      if (parts.length || stream) raf = requestAnimationFrame(loop); else { running = false; ctx.clearRect(0, 0, cv.width, cv.height); }
    };
    const run = () => { if (!running) { running = true; raf = requestAnimationFrame(loop); } };
    return {
      burst(n) { spawn(n, true); run(); },
      start() { stream = true; spawn(140, true); run(); P.timers.push(setTimeout(() => (stream = false), 7000)); },
      stop() { stream = false; parts = []; }
    };
  })();
})();
