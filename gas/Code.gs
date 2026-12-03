/**
 * ============================================================
 *  온라인 투표 시스템 (VoteHub) - Google Apps Script 백엔드
 * ============================================================
 *  설치 방법
 *   1) Google 스프레드시트를 새로 만든다.
 *   2) [확장 프로그램] → [Apps Script] 를 열고 이 파일 내용을 Code.gs 에 붙여넣는다.
 *   3) 상단 함수 선택에서 setup 을 선택하고 [실행] → 권한 승인.
 *   4) [배포] → [새 배포] → 유형: 웹 앱
 *        - 실행 사용자: 나
 *        - 액세스 권한: 모든 사용자
 *      → 배포 후 나오는 "웹 앱 URL" (…/exec) 을 복사해서 전달.
 *   5) (선택) 프로젝트 설정 → 스크립트 속성에 SIGNUP_CODE 를 추가하면
 *      관리자 가입 시 해당 코드를 알아야만 가입할 수 있다.
 *
 *  코드 수정 후에는 [배포] → [배포 관리] → 연필 → 버전: 새 버전 으로 재배포해야
 *  같은 URL 에 변경사항이 반영된다.
 * ============================================================
 */

var SCHEMA = {
  Admins: ['adminId', 'email', 'name', 'orgId', 'orgName', 'pwHash', 'salt', 'createdAt'],
  Elections: ['electionId', 'orgId', 'title', 'description', 'type', 'maxChoices', 'allowAbstain',
    'authType', 'ballotMode', 'namedVisibility', 'startAt', 'endAt', 'visible', 'resultsPublic',
    'showTurnout', 'createdAt', 'updatedAt'],
  Candidates: ['candidateId', 'electionId', 'number', 'name', 'subtitle', 'description', 'photo', 'sort'],
  Voters: ['voterId', 'electionId', 'affiliation', 'uniqueNo', 'name', 'authValue', 'tempPw',
    'pwHash', 'salt', 'pwChanged', 'hasVoted', 'createdAt'],
  // 비밀투표(secret) 에서는 voterId/voterName/affiliation 을 비워둔다 → 유권자와 표의 연결 불가
  Ballots: ['ballotId', 'electionId', 'choices', 'voterId', 'voterName', 'affiliation'],
  Logs: ['at', 'actor', 'action', 'detail']
};

var ADMIN_TTL = 6 * 60 * 60;   // 6시간 (CacheService 최대값)
var VOTER_TTL = 30 * 60;       // 30분
var MAX_LOGIN_FAIL = 5;
var LOCK_SECONDS = 10 * 60;

/* ============================== 엔트리 ============================== */

function doGet(e) {
  return json_({ ok: true, data: { service: 'VoteHub', time: Date.now() } });
}

function doPost(e) {
  var req;
  try {
    req = JSON.parse(e.postData.contents || '{}');
  } catch (err) {
    return json_({ ok: false, error: '잘못된 요청 형식입니다.' });
  }
  try {
    var fn = ACTIONS[req.action];
    if (!fn) throw new Error('알 수 없는 요청: ' + req.action);
    ensureSchema_();
    return json_({ ok: true, data: fn(req) });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** 최초 1회 실행: 시트 생성 + 비밀키(pepper) 생성 */
function setup() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('PEPPER')) props.setProperty('PEPPER', Utilities.getUuid() + Utilities.getUuid());
  PropertiesService.getScriptProperties().deleteProperty('SCHEMA_OK');
  ensureSchema_();
  Logger.log('설정 완료. 스프레드시트: ' + db_().getUrl());
}

/* ============================== 액션 라우팅 ============================== */

var ACTIONS = {
  ping: function () { return { pong: true, time: Date.now() }; },

  // ---- 공개 ----
  listOrgs: listOrgs_,
  listElections: listElections_,
  getPublicResults: getPublicResults_,
  verifyReceipt: verifyReceipt_,

  // ---- 관리자 ----
  adminSignup: adminSignup_,
  adminLogin: adminLogin_,
  adminMe: function (r) { var a = requireAdmin_(r); return publicAdmin_(a); },
  adminLogout: function (r) { CacheService.getScriptCache().remove('S_' + r.token); return true; },
  adminChangePassword: adminChangePassword_,
  listMyElections: listMyElections_,
  getElection: getElection_,
  saveElection: saveElection_,
  deleteElection: deleteElection_,
  setElectionTime: setElectionTime_,
  listVoters: listVoters_,
  addVoters: addVoters_,
  updateVoter: updateVoter_,
  deleteVoters: deleteVoters_,
  resetVoterPassword: resetVoterPassword_,
  copyVoters: copyVoters_,
  getStats: getStats_,
  getResults: getResults_,

  // ---- 유권자 ----
  voterLogin: voterLogin_,
  voterChangePassword: voterChangePassword_,
  getBallot: getBallot_,
  castVote: castVote_
};

/* ============================== DB 유틸 ============================== */

var _ss = null;
function db_() {
  if (_ss) return _ss;
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SPREADSHEET_ID');
  if (id) { _ss = SpreadsheetApp.openById(id); return _ss; }
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) { _ss = active; }
  else { _ss = SpreadsheetApp.create('VoteHub 투표 DB'); }
  props.setProperty('SPREADSHEET_ID', _ss.getId());
  return _ss;
}

function ensureSchema_() {
  var props = PropertiesService.getScriptProperties();
  var ver = JSON.stringify(SCHEMA).length + ':' + Object.keys(SCHEMA).join(',');
  if (props.getProperty('SCHEMA_OK') === ver) return;
  if (!props.getProperty('PEPPER')) props.setProperty('PEPPER', Utilities.getUuid() + Utilities.getUuid());
  var ss = db_();
  Object.keys(SCHEMA).forEach(function (name) {
    var sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    var headers = SCHEMA[name];
    var cur = sh.getLastColumn() > 0 ? sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0] : [];
    // 신규 컬럼만 뒤에 추가 (기존 데이터 보존)
    var missing = headers.filter(function (h) { return cur.indexOf(h) < 0; });
    if (cur.length === 0 || cur.join('') === '') {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    } else if (missing.length) {
      sh.getRange(1, cur.length + 1, 1, missing.length).setValues([missing]);
    }
    sh.setFrozenRows(1);
    sh.getRange(1, 1, sh.getMaxRows(), Math.max(headers.length, sh.getLastColumn())).setNumberFormat('@');
    sh.getRange(1, 1, 1, sh.getLastColumn()).setFontWeight('bold').setBackground('#eef2ff');
  });
  var def = ss.getSheetByName('Sheet1') || ss.getSheetByName('시트1');
  if (def && ss.getSheets().length > 1 && def.getLastRow() === 0) ss.deleteSheet(def);
  props.setProperty('SCHEMA_OK', ver);
}

function table_(name) {
  var sh = db_().getSheetByName(name);
  var values = sh.getDataRange().getValues();
  var headers = values[0].map(String);
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var o = { _row: i + 1 };
    for (var j = 0; j < headers.length; j++) o[headers[j]] = values[i][j] === null ? '' : String(values[i][j]);
    rows.push(o);
  }
  return { sh: sh, headers: headers, rows: rows };
}

function toRow_(headers, obj) {
  return headers.map(function (h) { var v = obj[h]; return v === undefined || v === null ? '' : String(v); });
}

function insertMany_(name, objs) {
  if (!objs.length) return;
  var t = table_(name);
  var data = objs.map(function (o) { return toRow_(t.headers, o); });
  var start = t.sh.getLastRow() + 1;
  var rng = t.sh.getRange(start, 1, data.length, t.headers.length);
  rng.setNumberFormat('@');
  rng.setValues(data);
}

function updateRow_(t, rowObj, patch) {
  Object.keys(patch).forEach(function (k) { rowObj[k] = patch[k]; });
  var rng = t.sh.getRange(rowObj._row, 1, 1, t.headers.length);
  rng.setNumberFormat('@');
  rng.setValues([toRow_(t.headers, rowObj)]);
}

/** 조건에 맞는 행을 제거하고 시트를 다시 쓴다 (대량 삭제용) */
function rewriteWithout_(name, removePred) {
  var t = table_(name);
  var keep = t.rows.filter(function (r) { return !removePred(r); });
  var removed = t.rows.length - keep.length;
  if (!removed) return 0;
  var last = t.sh.getLastRow();
  if (last > 1) t.sh.getRange(2, 1, last - 1, t.headers.length).clearContent();
  if (keep.length) {
    var rng = t.sh.getRange(2, 1, keep.length, t.headers.length);
    rng.setNumberFormat('@');
    rng.setValues(keep.map(function (r) { return toRow_(t.headers, r); }));
  }
  return removed;
}

function log_(actor, action, detail) {
  try { insertMany_('Logs', [{ at: new Date().toISOString(), actor: actor, action: action, detail: detail || '' }]); } catch (e) { }
}

/* ============================== 보안 유틸 ============================== */

function uid_(prefix) { return (prefix || '') + Utilities.getUuid().replace(/-/g, '').slice(0, 16); }

function salt_() { return Utilities.getUuid().replace(/-/g, ''); }

function hash_(pw, salt) {
  var pepper = PropertiesService.getScriptProperties().getProperty('PEPPER') || 'pepper';
  var bytes = Utilities.computeHmacSha256Signature(salt + ':' + String(pw), pepper);
  for (var i = 0; i < 25; i++) {
    bytes = Utilities.computeHmacSha256Signature(bytes, Utilities.newBlob(pepper + salt).getBytes());
  }
  return Utilities.base64Encode(bytes);
}

function tempPw_() {
  var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 혼동되는 문자(0,O,1,I) 제외
  var s = '';
  for (var i = 0; i < 6; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
  return s;
}

function newSession_(payload, ttl) {
  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('S_' + token, JSON.stringify(payload), ttl);
  return token;
}

function getSession_(token, ttl) {
  if (!token) return null;
  var c = CacheService.getScriptCache();
  var raw = c.get('S_' + token);
  if (!raw) return null;
  c.put('S_' + token, raw, ttl); // 슬라이딩 만료
  return JSON.parse(raw);
}

function requireAdmin_(r) {
  var s = getSession_(r.token, ADMIN_TTL);
  if (!s || s.t !== 'admin') throw new Error('AUTH: 관리자 로그인이 필요합니다.');
  var a = table_('Admins').rows.filter(function (x) { return x.adminId === s.id; })[0];
  if (!a) throw new Error('AUTH: 관리자 계정을 찾을 수 없습니다.');
  return a;
}

function requireVoter_(r) {
  var s = getSession_(r.token, VOTER_TTL);
  if (!s || s.t !== 'voter') throw new Error('AUTH: 세션이 만료되었습니다. 다시 로그인해 주세요.');
  return s;
}

function bool_(v) { return v === true || v === 'TRUE' || v === 'true' || v === '1' || v === 1; }
function b_(v) { return v ? '1' : '0'; }

function normAuth_(v, type) {
  var d = String(v || '').replace(/\D/g, '');
  if (type === 'birth' && d.length === 8) d = d.slice(2); // YYYYMMDD → YYMMDD
  return d;
}

function normText_(v) { return String(v || '').replace(/\s+/g, ' ').trim(); }

/* ============================== 도메인 유틸 ============================== */

function status_(e) {
  var now = Date.now(), s = Number(e.startAt), en = Number(e.endAt);
  if (!s || !en) return 'draft';
  if (now < s) return 'upcoming';
  if (now < en) return 'open';
  return 'closed';
}

function electionOut_(e) {
  return {
    electionId: e.electionId, orgId: e.orgId, title: e.title, description: e.description,
    type: e.type || 'single', maxChoices: Number(e.maxChoices) || 1, allowAbstain: bool_(e.allowAbstain),
    authType: e.authType || 'birth',
    ballotMode: e.ballotMode || 'secret',
    namedVisibility: e.namedVisibility || 'admin',
    startAt: Number(e.startAt) || 0, endAt: Number(e.endAt) || 0,
    visible: bool_(e.visible), resultsPublic: bool_(e.resultsPublic), showTurnout: bool_(e.showTurnout),
    status: status_(e), createdAt: Number(e.createdAt) || 0
  };
}

function candOut_(c, withPhoto) {
  return {
    candidateId: c.candidateId, number: c.number, name: c.name, subtitle: c.subtitle,
    description: c.description, photo: withPhoto === false ? '' : c.photo, sort: Number(c.sort) || 0
  };
}

function findElection_(id) {
  var t = table_('Elections');
  var e = t.rows.filter(function (x) { return x.electionId === id; })[0];
  if (!e) throw new Error('선거를 찾을 수 없습니다.');
  return { t: t, e: e };
}

function ownElection_(admin, id) {
  var f = findElection_(id);
  if (f.e.orgId !== admin.orgId) throw new Error('권한이 없는 선거입니다.');
  return f;
}

function candidatesOf_(electionId) {
  return table_('Candidates').rows
    .filter(function (c) { return c.electionId === electionId; })
    .sort(function (a, b) { return (Number(a.sort) || 0) - (Number(b.sort) || 0); });
}

function ballotsOf_(electionId) {
  return table_('Ballots').rows.filter(function (b) { return b.electionId === electionId; });
}

function votersOf_(electionId) {
  return table_('Voters').rows.filter(function (v) { return v.electionId === electionId; });
}

function publicAdmin_(a) { return { adminId: a.adminId, email: a.email, name: a.name, orgId: a.orgId, orgName: a.orgName }; }

/* ============================== 공개 API ============================== */

function listOrgs_() {
  var elections = table_('Elections').rows.filter(function (e) { return bool_(e.visible); });
  var seen = {};
  table_('Admins').rows.forEach(function (a) {
    if (!seen[a.orgId]) seen[a.orgId] = { orgId: a.orgId, orgName: a.orgName, electionCount: 0, openCount: 0 };
  });
  elections.forEach(function (e) {
    if (!seen[e.orgId]) return;
    seen[e.orgId].electionCount++;
    if (status_(e) === 'open') seen[e.orgId].openCount++;
  });
  return Object.keys(seen).map(function (k) { return seen[k]; })
    .sort(function (a, b) { return a.orgName.localeCompare(b.orgName, 'ko'); });
}

function listElections_(r) {
  var list = table_('Elections').rows.filter(function (e) { return e.orgId === r.orgId && bool_(e.visible); });
  var voters = table_('Voters').rows;
  var order = { open: 0, upcoming: 1, closed: 2, draft: 3 };
  return list.map(function (e) {
    var o = electionOut_(e);
    if (o.showTurnout) {
      var vs = voters.filter(function (v) { return v.electionId === e.electionId; });
      o.turnout = { total: vs.length, voted: vs.filter(function (v) { return bool_(v.hasVoted); }).length };
    }
    return o;
  }).sort(function (a, b) { return order[a.status] - order[b.status] || b.startAt - a.startAt; });
}

function getPublicResults_(r) {
  var e = findElection_(r.electionId).e;
  if (!bool_(e.visible) || !bool_(e.resultsPublic)) throw new Error('결과가 공개되지 않은 선거입니다.');
  if (status_(e) !== 'closed') throw new Error('투표가 종료된 후 결과가 공개됩니다.');
  var res = tally_(e);
  if (res.ballotMode === 'named' && res.namedVisibility !== 'public') {
    delete res.namedBallots;
    res.candidates.forEach(function (c) { delete c.voters; });
  }
  return res;
}

function verifyReceipt_(r) {
  var code = String(r.receipt || '').trim().toUpperCase();
  if (!code) throw new Error('영수증 번호를 입력하세요.');
  var hit = table_('Ballots').rows.some(function (b) { return b.electionId === r.electionId && b.ballotId === code; });
  return { found: hit };
}

/* ============================== 관리자 API ============================== */

function adminSignup_(r) {
  var email = normText_(r.email).toLowerCase();
  var name = normText_(r.name), orgName = normText_(r.orgName), pw = String(r.password || '');
  var code = PropertiesService.getScriptProperties().getProperty('SIGNUP_CODE');
  if (code && String(r.signupCode || '') !== code) throw new Error('가입 코드가 올바르지 않습니다.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('올바른 이메일을 입력하세요.');
  if (!name || !orgName) throw new Error('이름과 기관명을 입력하세요.');
  if (pw.length < 8) throw new Error('비밀번호는 8자 이상이어야 합니다.');
  var lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    var admins = table_('Admins').rows;
    if (admins.some(function (a) { return a.email === email; })) throw new Error('이미 가입된 이메일입니다.');
    if (admins.some(function (a) { return a.orgName === orgName; })) throw new Error('이미 등록된 기관명입니다. 다른 이름을 사용하세요.');
    var salt = salt_();
    var a = { adminId: uid_('A'), email: email, name: name, orgId: uid_('O'), orgName: orgName,
      pwHash: hash_(pw, salt), salt: salt, createdAt: Date.now() };
    insertMany_('Admins', [a]);
    log_(email, 'signup', orgName);
    var token = newSession_({ t: 'admin', id: a.adminId }, ADMIN_TTL);
    return { token: token, admin: publicAdmin_(a) };
  } finally { lock.releaseLock(); }
}

function adminLogin_(r) {
  var email = normText_(r.email).toLowerCase();
  var cache = CacheService.getScriptCache(), fk = 'AF_' + email;
  var fails = Number(cache.get(fk) || 0);
  if (fails >= MAX_LOGIN_FAIL) throw new Error('로그인 시도가 너무 많습니다. 10분 후 다시 시도하세요.');
  var a = table_('Admins').rows.filter(function (x) { return x.email === email; })[0];
  if (!a || hash_(String(r.password || ''), a.salt) !== a.pwHash) {
    cache.put(fk, String(fails + 1), LOCK_SECONDS);
    throw new Error('이메일 또는 비밀번호가 올바르지 않습니다.');
  }
  cache.remove(fk);
  var token = newSession_({ t: 'admin', id: a.adminId }, ADMIN_TTL);
  return { token: token, admin: publicAdmin_(a) };
}

function adminChangePassword_(r) {
  var a = requireAdmin_(r);
  if (hash_(String(r.oldPassword || ''), a.salt) !== a.pwHash) throw new Error('현재 비밀번호가 올바르지 않습니다.');
  if (String(r.newPassword || '').length < 8) throw new Error('새 비밀번호는 8자 이상이어야 합니다.');
  var t = table_('Admins');
  var row = t.rows.filter(function (x) { return x.adminId === a.adminId; })[0];
  var salt = salt_();
  updateRow_(t, row, { pwHash: hash_(r.newPassword, salt), salt: salt });
  return true;
}

function listMyElections_(r) {
  var a = requireAdmin_(r);
  var voters = table_('Voters').rows;
  return table_('Elections').rows.filter(function (e) { return e.orgId === a.orgId; }).map(function (e) {
    var o = electionOut_(e);
    var vs = voters.filter(function (v) { return v.electionId === e.electionId; });
    o.turnout = { total: vs.length, voted: vs.filter(function (v) { return bool_(v.hasVoted); }).length };
    return o;
  }).sort(function (a, b) { return b.createdAt - a.createdAt; });
}

function getElection_(r) {
  var a = requireAdmin_(r);
  var e = ownElection_(a, r.electionId).e;
  var o = electionOut_(e);
  o.candidates = candidatesOf_(e.electionId).map(function (c) { return candOut_(c); });
  o.ballotCount = ballotsOf_(e.electionId).length;
  return o;
}

function saveElection_(r) {
  var a = requireAdmin_(r);
  var d = r.election || {};
  var title = normText_(d.title);
  if (!title) throw new Error('선거명을 입력하세요.');
  var type = ['single', 'multi', 'approval'].indexOf(d.type) >= 0 ? d.type : 'single';
  var authType = d.authType === 'phone' ? 'phone' : 'birth';
  var ballotMode = d.ballotMode === 'named' ? 'named' : 'secret';
  var namedVisibility = d.namedVisibility === 'public' ? 'public' : 'admin';
  var startAt = Number(d.startAt) || 0, endAt = Number(d.endAt) || 0;
  if (startAt && endAt && endAt <= startAt) throw new Error('종료 시각은 시작 시각 이후여야 합니다.');
  // 이 선거에 이미 속한 후보 ID만 유지하고, 그 외(신규·타 선거 ID)는 서버가 새로 발급
  var ownCandIds = {};
  if (d.electionId) candidatesOf_(d.electionId).forEach(function (c) { ownCandIds[c.candidateId] = true; });
  var usedIds = {};
  var cands = (r.candidates || []).map(function (c, i) {
    var photo = String(c.photo || '');
    if (photo.length > 48000) throw new Error('후보 사진 용량이 너무 큽니다: ' + c.name);
    var cid = (c.candidateId && ownCandIds[c.candidateId] && !usedIds[c.candidateId]) ? c.candidateId : uid_('C');
    usedIds[cid] = true;
    return { candidateId: cid, number: normText_(c.number) || String(i + 1),
      name: normText_(c.name), subtitle: normText_(c.subtitle), description: String(c.description || '').slice(0, 2000),
      photo: photo, sort: i };
  }).filter(function (c) { return c.name; });
  var maxChoices = Math.max(1, Number(d.maxChoices) || 1);
  if (r.candidates && cands.length) maxChoices = Math.min(maxChoices, cands.length);
  if (type !== 'multi') maxChoices = 1;

  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var now = Date.now();
    var base = {
      title: title, description: String(d.description || '').slice(0, 5000), type: type, maxChoices: maxChoices,
      allowAbstain: b_(d.allowAbstain), authType: authType, ballotMode: ballotMode, namedVisibility: namedVisibility,
      startAt: startAt || '', endAt: endAt || '', visible: b_(d.visible), resultsPublic: b_(d.resultsPublic),
      showTurnout: b_(d.showTurnout), updatedAt: now
    };
    var id = d.electionId;
    if (!id) {
      id = uid_('E');
      base.electionId = id; base.orgId = a.orgId; base.createdAt = now;
      insertMany_('Elections', [base]);
    } else {
      var f = ownElection_(a, id);
      var voted = ballotsOf_(id).length;
      if (voted > 0) {
        // 투표가 시작된 이후에는 공정성을 위해 핵심 설정 잠금
        var locked = ['type', 'maxChoices', 'allowAbstain', 'authType', 'ballotMode'];
        locked.forEach(function (k) { base[k] = f.e[k]; });
        if (r.candidates) {
          var old = candidatesOf_(id).map(function (c) { return c.candidateId; }).sort().join(',');
          var neu = cands.map(function (c) { return c.candidateId; }).sort().join(',');
          if (old !== neu) throw new Error('이미 투표가 진행되어 후보를 추가/삭제할 수 없습니다.');
        }
      }
      updateRow_(f.t, f.e, base);
    }
    if (r.candidates) {
      rewriteWithout_('Candidates', function (c) { return c.electionId === id; });
      insertMany_('Candidates', cands.map(function (c) { c.electionId = id; return c; }));
    }
    log_(a.email, 'saveElection', id + ' ' + title);
    return getElection_({ token: r.token, electionId: id });
  } finally { lock.releaseLock(); }
}

function deleteElection_(r) {
  var a = requireAdmin_(r);
  var id = ownElection_(a, r.electionId).e.electionId;
  if (r.confirmTitle === undefined) throw new Error('확인 값이 필요합니다.');
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var match = function (x) { return x.electionId === id; };
    ['Ballots', 'Voters', 'Candidates', 'Elections'].forEach(function (n) { rewriteWithout_(n, match); });
    log_(a.email, 'deleteElection', id);
    return true;
  } finally { lock.releaseLock(); }
}

/** op: start(지금 시작) | end(지금 종료) | extend(minutes 연장) */
function setElectionTime_(r) {
  var a = requireAdmin_(r);
  var f = ownElection_(a, r.electionId);
  var now = Date.now(), e = f.e, patch = { updatedAt: now };
  var cands = candidatesOf_(e.electionId);
  if (r.op === 'start') {
    if (!cands.length) throw new Error('후보(안건)를 먼저 등록하세요.');
    if (!votersOf_(e.electionId).length) throw new Error('유권자 명부를 먼저 등록하세요.');
    patch.startAt = now;
    if (!Number(e.endAt) || Number(e.endAt) <= now) patch.endAt = now + (Number(r.minutes) || 60) * 60000;
    patch.visible = '1';
  } else if (r.op === 'end') {
    if (status_(e) !== 'open') throw new Error('진행 중인 선거가 아닙니다.');
    patch.endAt = now;
  } else if (r.op === 'extend') {
    var mins = Number(r.minutes) || 10;
    patch.endAt = Math.max(Number(e.endAt) || now, now) + mins * 60000;
    if (!Number(e.startAt)) patch.startAt = now;
  } else throw new Error('알 수 없는 작업');
  updateRow_(f.t, e, patch);
  log_(a.email, 'time:' + r.op, e.electionId);
  return electionOut_(e);
}

function voterOut_(v) {
  return { voterId: v.voterId, affiliation: v.affiliation, uniqueNo: v.uniqueNo, name: v.name,
    authValue: v.authValue, tempPw: bool_(v.pwChanged) ? '' : v.tempPw,
    pwChanged: bool_(v.pwChanged), hasVoted: bool_(v.hasVoted) };
}

function listVoters_(r) {
  var a = requireAdmin_(r);
  ownElection_(a, r.electionId);
  return votersOf_(r.electionId).map(voterOut_);
}

/** voters: [{affiliation, uniqueNo, name, authValue, tempPw}], mode: append | replace | upsert */
function addVoters_(r) {
  var a = requireAdmin_(r);
  var e = ownElection_(a, r.electionId).e;
  var mode = r.mode || 'append';
  var input = r.voters || [];
  if (!input.length) throw new Error('등록할 유권자가 없습니다.');
  if (input.length > 5000) throw new Error('한 번에 최대 5,000명까지 등록할 수 있습니다.');
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    if (mode === 'replace') {
      if (ballotsOf_(e.electionId).length) throw new Error('이미 투표가 진행된 선거는 명부 전체 교체가 불가합니다.');
      rewriteWithout_('Voters', function (v) { return v.electionId === e.electionId; });
    }
    var t = table_('Voters');
    var existing = {};
    t.rows.forEach(function (v) { if (v.electionId === e.electionId) existing[v.uniqueNo] = v; });
    var errors = [], adds = [], updated = 0, seen = {};
    input.forEach(function (x, i) {
      var line = i + 1;
      var uniqueNo = normText_(x.uniqueNo), name = normText_(x.name);
      var authValue = normAuth_(x.authValue, e.authType || 'birth');
      if (!uniqueNo || !name) { errors.push(line + '행: 고유번호/이름 누락'); return; }
      if (!authValue) { errors.push(line + '행(' + name + '): 생년월일/휴대폰 누락'); return; }
      if (e.authType === 'birth' && authValue.length !== 6) { errors.push(line + '행(' + name + '): 생년월일은 6자리(YYMMDD) 또는 8자리'); return; }
      if (e.authType === 'phone' && (authValue.length < 10 || authValue.length > 11)) { errors.push(line + '행(' + name + '): 휴대폰번호 형식 오류'); return; }
      if (seen[uniqueNo]) { errors.push(line + '행: 파일 내 중복 고유번호 ' + uniqueNo); return; }
      seen[uniqueNo] = true;
      var tp = normText_(x.tempPw) || tempPw_();
      var prev = existing[uniqueNo];
      if (prev) {
        if (mode === 'upsert') {
          var patch = { affiliation: normText_(x.affiliation), name: name, authValue: authValue };
          if (normText_(x.tempPw) && !bool_(prev.pwChanged)) {
            var s0 = salt_(); patch.tempPw = tp; patch.salt = s0; patch.pwHash = hash_(tp, s0);
          }
          updateRow_(t, prev, patch); updated++;
        } else errors.push(line + '행: 이미 등록된 고유번호 ' + uniqueNo);
        return;
      }
      var salt = salt_();
      adds.push({ voterId: uid_('V'), electionId: e.electionId, affiliation: normText_(x.affiliation),
        uniqueNo: uniqueNo, name: name, authValue: authValue, tempPw: tp, pwHash: hash_(tp, salt),
        salt: salt, pwChanged: '0', hasVoted: '0', createdAt: Date.now() });
    });
    insertMany_('Voters', adds);
    log_(a.email, 'addVoters', e.electionId + ' +' + adds.length + ' ~' + updated);
    return { added: adds.length, updated: updated, errors: errors };
  } finally { lock.releaseLock(); }
}

function updateVoter_(r) {
  var a = requireAdmin_(r);
  var e = ownElection_(a, r.electionId).e;
  var t = table_('Voters');
  var v = t.rows.filter(function (x) { return x.voterId === r.voterId && x.electionId === e.electionId; })[0];
  if (!v) throw new Error('유권자를 찾을 수 없습니다.');
  var p = r.patch || {}, patch = {};
  if (p.affiliation !== undefined) patch.affiliation = normText_(p.affiliation);
  if (p.name !== undefined) { if (!normText_(p.name)) throw new Error('이름은 비울 수 없습니다.'); patch.name = normText_(p.name); }
  if (p.authValue !== undefined) patch.authValue = normAuth_(p.authValue, e.authType);
  if (p.uniqueNo !== undefined) {
    var u = normText_(p.uniqueNo);
    if (!u) throw new Error('고유번호는 비울 수 없습니다.');
    if (t.rows.some(function (x) { return x.electionId === e.electionId && x.uniqueNo === u && x.voterId !== v.voterId; }))
      throw new Error('이미 사용 중인 고유번호입니다.');
    patch.uniqueNo = u;
  }
  updateRow_(t, v, patch);
  return voterOut_(v);
}

function deleteVoters_(r) {
  var a = requireAdmin_(r);
  var e = ownElection_(a, r.electionId).e;
  var ids = {}; (r.voterIds || []).forEach(function (id) { ids[id] = true; });
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var blocked = votersOf_(e.electionId).filter(function (v) { return ids[v.voterId] && bool_(v.hasVoted); }).length;
    var n = rewriteWithout_('Voters', function (v) { return v.electionId === e.electionId && ids[v.voterId] && !bool_(v.hasVoted); });
    log_(a.email, 'deleteVoters', e.electionId + ' -' + n);
    return { deleted: n, skipped: blocked };
  } finally { lock.releaseLock(); }
}

function resetVoterPassword_(r) {
  var a = requireAdmin_(r);
  var e = ownElection_(a, r.electionId).e;
  var t = table_('Voters');
  var v = t.rows.filter(function (x) { return x.voterId === r.voterId && x.electionId === e.electionId; })[0];
  if (!v) throw new Error('유권자를 찾을 수 없습니다.');
  var tp = tempPw_(), salt = salt_();
  updateRow_(t, v, { tempPw: tp, salt: salt, pwHash: hash_(tp, salt), pwChanged: '0' });
  CacheService.getScriptCache().remove('VF_' + e.electionId + '_' + v.uniqueNo);
  log_(a.email, 'resetPw', e.electionId + ' ' + v.uniqueNo);
  return { tempPw: tp };
}

function copyVoters_(r) {
  var a = requireAdmin_(r);
  ownElection_(a, r.fromElectionId);
  var src = votersOf_(r.fromElectionId).map(function (v) {
    return { affiliation: v.affiliation, uniqueNo: v.uniqueNo, name: v.name, authValue: v.authValue, tempPw: '' };
  });
  if (!src.length) throw new Error('가져올 명부가 비어 있습니다.');
  return addVoters_({ token: r.token, electionId: r.electionId, voters: src, mode: r.mode || 'append' });
}

function getStats_(r) {
  var a = requireAdmin_(r);
  var e = ownElection_(a, r.electionId).e;
  var vs = votersOf_(e.electionId);
  var by = {};
  vs.forEach(function (v) {
    var k = v.affiliation || '(미지정)';
    if (!by[k]) by[k] = { affiliation: k, total: 0, voted: 0, pwChanged: 0 };
    by[k].total++;
    if (bool_(v.hasVoted)) by[k].voted++;
    if (bool_(v.pwChanged)) by[k].pwChanged++;
  });
  var voted = vs.filter(function (v) { return bool_(v.hasVoted); }).length;
  return {
    election: electionOut_(e), total: vs.length, voted: voted,
    pwChanged: vs.filter(function (v) { return bool_(v.pwChanged); }).length,
    ballots: ballotsOf_(e.electionId).length,
    byAffiliation: Object.keys(by).map(function (k) { return by[k]; })
      .sort(function (x, y) { return x.affiliation.localeCompare(y.affiliation, 'ko'); }),
    serverTime: Date.now()
  };
}

function getResults_(r) {
  var a = requireAdmin_(r);
  var e = ownElection_(a, r.electionId).e;
  if (status_(e) !== 'closed') throw new Error('개표는 투표 종료 후에만 가능합니다. (결과 봉인 중)');
  return tally_(e);
}

/** 집계 */
function tally_(e) {
  var id = e.electionId, type = e.type || 'single';
  var cands = candidatesOf_(id);
  var ballots = ballotsOf_(id);
  var totalVoters = votersOf_(id).length;
  var named = (e.ballotMode === 'named');
  var res = {
    election: electionOut_(e), type: type, totalVoters: totalVoters, totalBallots: ballots.length,
    turnout: totalVoters ? ballots.length / totalVoters : 0, abstain: 0,
    ballotMode: e.ballotMode || 'secret', namedVisibility: e.namedVisibility || 'admin',
    candidates: cands.map(function (c) {
      var o = candOut_(c); o.votes = 0; o.yes = 0; o.no = 0; o.abstain = 0; o.voters = []; return o;
    })
  };
  var map = {}; res.candidates.forEach(function (c) { map[c.candidateId] = c; });
  var namedBallots = [];
  ballots.forEach(function (b) {
    var ch; try { ch = JSON.parse(b.choices || '{}'); } catch (x) { ch = {}; }
    var who = named ? (b.voterName + (b.affiliation ? ' (' + b.affiliation + ')' : '')) : null;
    if (type === 'approval') {
      var marks = ch.marks || {};
      Object.keys(map).forEach(function (cid) {
        var m = marks[cid];
        if (m === 'Y') { map[cid].yes++; if (who) map[cid].voters.push({ name: who, mark: 'Y' }); }
        else if (m === 'N') { map[cid].no++; if (who) map[cid].voters.push({ name: who, mark: 'N' }); }
        else { map[cid].abstain++; if (who) map[cid].voters.push({ name: who, mark: 'A' }); }
      });
    } else {
      var picks = ch.picks || [];
      if (!picks.length) res.abstain++;
      picks.forEach(function (cid) { if (map[cid]) { map[cid].votes++; if (who) map[cid].voters.push({ name: who }); } });
    }
    if (named) {
      namedBallots.push({ name: b.voterName, affiliation: b.affiliation, choices: describeChoice_(type, ch, map) });
    }
  });
  if (named) {
    res.namedBallots = namedBallots.sort(function (x, y) { return (x.affiliation + x.name).localeCompare(y.affiliation + y.name, 'ko'); });
  } else {
    res.candidates.forEach(function (c) { delete c.voters; });
  }
  // 당선/가결 판정
  if (type === 'approval') {
    res.candidates.forEach(function (c) {
      var valid = c.yes + c.no;
      c.yesRate = valid ? c.yes / valid : 0;
      c.passed = c.yes > c.no;
    });
  } else {
    var max = 0; res.candidates.forEach(function (c) { if (c.votes > max) max = c.votes; });
    var valid = ballots.length - res.abstain;
    res.candidates.forEach(function (c) {
      c.rate = ballots.length ? c.votes / ballots.length : 0;
      c.winner = max > 0 && c.votes === max;
    });
    var winners = res.candidates.filter(function (c) { return c.winner; });
    res.tie = winners.length > 1 && type === 'single';
    if (type === 'multi') {
      // 선출 인원(maxChoices)만큼 상위 득표자를 당선으로 표시
      var sorted = res.candidates.slice().sort(function (x, y) { return y.votes - x.votes; });
      var k = Number(e.maxChoices) || 1;
      var cutoff = sorted[k - 1] ? sorted[k - 1].votes : 0;
      res.candidates.forEach(function (c) { c.winner = c.votes > 0 && c.votes >= cutoff; });
      res.tie = res.candidates.filter(function (c) { return c.winner; }).length > k;
    }
    res.validVotes = valid;
  }
  return res;
}

function describeChoice_(type, ch, map) {
  if (type === 'approval') {
    var marks = ch.marks || {};
    return Object.keys(map).map(function (cid) {
      var m = marks[cid]; return map[cid].name + ':' + (m === 'Y' ? '찬성' : m === 'N' ? '반대' : '기권');
    }).join(', ');
  }
  var picks = ch.picks || [];
  if (!picks.length) return '기권';
  return picks.map(function (cid) { return map[cid] ? (map[cid].number + '. ' + map[cid].name) : '?'; }).join(', ');
}

/* ============================== 유권자 API ============================== */

function voterLogin_(r) {
  var e = findElection_(r.electionId).e;
  if (!bool_(e.visible)) throw new Error('공개되지 않은 선거입니다.');
  var st = status_(e);
  if (st === 'upcoming' || st === 'draft') throw new Error('아직 투표 시작 전입니다.');
  if (st === 'closed') throw new Error('투표가 종료되었습니다.');
  var uniqueNo = normText_(r.uniqueNo);
  var cache = CacheService.getScriptCache(), fk = 'VF_' + e.electionId + '_' + uniqueNo;
  var fails = Number(cache.get(fk) || 0);
  if (fails >= MAX_LOGIN_FAIL) throw new Error('로그인 실패가 5회를 넘어 10분간 잠겼습니다. 관리자에게 문의하세요.');
  var v = votersOf_(e.electionId).filter(function (x) { return x.uniqueNo === uniqueNo; })[0];
  var ok = v && normText_(v.name) === normText_(r.name) &&
    v.authValue === normAuth_(r.authValue, e.authType) &&
    hash_(String(r.password || ''), v.salt) === v.pwHash;
  if (!ok) {
    cache.put(fk, String(fails + 1), LOCK_SECONDS);
    throw new Error('입력하신 정보가 명부와 일치하지 않습니다. (' + (fails + 1) + '/' + MAX_LOGIN_FAIL + ')');
  }
  cache.remove(fk);
  if (bool_(v.hasVoted)) return { hasVoted: true, name: v.name };
  var token = newSession_({ t: 'voter', vid: v.voterId, eid: e.electionId }, VOTER_TTL);
  return { token: token, name: v.name, affiliation: v.affiliation, needPwChange: !bool_(v.pwChanged), hasVoted: false };
}

function voterChangePassword_(r) {
  var s = requireVoter_(r);
  var pw = String(r.newPassword || '');
  if (pw.length < 6) throw new Error('새 비밀번호는 6자 이상이어야 합니다.');
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) throw new Error('새 비밀번호는 영문과 숫자를 모두 포함해야 합니다.');
  var t = table_('Voters');
  var v = t.rows.filter(function (x) { return x.voterId === s.vid; })[0];
  if (!v) throw new Error('유권자를 찾을 수 없습니다.');
  if (hash_(pw, v.salt) === v.pwHash) throw new Error('임시 비밀번호와 다른 비밀번호를 사용하세요.');
  var salt = salt_();
  updateRow_(t, v, { pwHash: hash_(pw, salt), salt: salt, pwChanged: '1', tempPw: '' });
  return true;
}

function getBallot_(r) {
  var s = requireVoter_(r);
  var e = findElection_(s.eid).e;
  var v = votersOf_(e.electionId).filter(function (x) { return x.voterId === s.vid; })[0];
  if (!v) throw new Error('유권자를 찾을 수 없습니다.');
  if (!bool_(v.pwChanged)) throw new Error('PWCHANGE: 비밀번호를 먼저 변경해 주세요.');
  if (bool_(v.hasVoted)) throw new Error('이미 투표하셨습니다.');
  var o = electionOut_(e);
  o.candidates = candidatesOf_(e.electionId).map(function (c) { return candOut_(c); });
  o.voter = { name: v.name, affiliation: v.affiliation };
  return o;
}

function castVote_(r) {
  var s = requireVoter_(r);
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('접속자가 많습니다. 잠시 후 다시 시도해 주세요.');
  try {
    var e = findElection_(s.eid).e;
    if (status_(e) !== 'open') throw new Error('투표 가능 시간이 아닙니다.');
    var t = table_('Voters');
    var v = t.rows.filter(function (x) { return x.voterId === s.vid && x.electionId === e.electionId; })[0];
    if (!v) throw new Error('유권자를 찾을 수 없습니다.');
    if (!bool_(v.pwChanged)) throw new Error('비밀번호를 먼저 변경해 주세요.');
    if (bool_(v.hasVoted)) throw new Error('이미 투표하셨습니다.');

    var type = e.type || 'single';
    var ids = {}; candidatesOf_(e.electionId).forEach(function (c) { ids[c.candidateId] = true; });
    var choice = {};
    if (type === 'approval') {
      var marks = (r.choice && r.choice.marks) || {}, clean = {};
      Object.keys(ids).forEach(function (cid) {
        var m = marks[cid];
        if (m === 'Y' || m === 'N') clean[cid] = m;
        else if (m === 'A' && bool_(e.allowAbstain)) clean[cid] = 'A';
        else throw new Error('모든 안건에 찬성/반대' + (bool_(e.allowAbstain) ? '/기권' : '') + '을 선택하세요.');
      });
      choice.marks = clean;
    } else {
      var picks = ((r.choice && r.choice.picks) || []).filter(function (p, i, arr) { return ids[p] && arr.indexOf(p) === i; });
      var maxC = type === 'multi' ? (Number(e.maxChoices) || 1) : 1;
      if (picks.length === 0 && !bool_(e.allowAbstain)) throw new Error('후보를 선택하세요.');
      if (picks.length > maxC) throw new Error('최대 ' + maxC + '명까지 선택할 수 있습니다.');
      choice.picks = picks;
    }
    var receipt = uid_('').toUpperCase().slice(0, 12);
    var named = e.ballotMode === 'named';
    // 순서: 투표완료 표시 → 투표지 저장 (중간 실패 시에도 이중투표는 불가)
    updateRow_(t, v, { hasVoted: '1' });
    insertMany_('Ballots', [{
      ballotId: receipt, electionId: e.electionId, choices: JSON.stringify(choice),
      voterId: named ? v.voterId : '', voterName: named ? v.name : '', affiliation: named ? v.affiliation : ''
    }]);
    SpreadsheetApp.flush();
    CacheService.getScriptCache().remove('S_' + r.token);
    return { receipt: receipt, ballotMode: e.ballotMode || 'secret' };
  } finally { lock.releaseLock(); }
}
