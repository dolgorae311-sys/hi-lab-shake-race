/* ============================================================================
   MBTI 심화 5축 · 강사용 대시보드
   - Firebase Realtime Database: mbti_pro_sessions/{세션}/responses (기존 care·dual 경로와 분리)
   - 강사 4자리 잠금(SHA-256 해시 검증, 화면·소스에 평문 비밀번호 없음)
   - 유형 분포 · 5축 평균 · 개인 카드/검색/필터 · 자동 조 편성 · CSV(UTF-8 BOM) · QR · 샘플 6명
   ========================================================================== */
(function () {
  'use strict';
  var FB = 'https://hi-lab-34a5e-default-rtdb.asia-southeast1.firebasedatabase.app';
  var LOCK_SALT = 'hilab.mbti.v1|';
  var LOCK_HASH = '83818525b47b19d3a29679ba7593a2c53ef4b30d574a909bb0219d0b112b6ac6';
  var UNLOCK_KEY = 'hilab.mbti.unlocked';
  var SESS_KEY = 'hilab.mbti.admin.session.v1';

  var S = { session: '', rows: {}, es: null, poll: null, lastFetch: 0, teams: null, teamMode: 'balance', teamsShown: false };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function toast(msg) { var t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('show'); }, 2400); }
  var confirmCb = null;
  function ask(title, text, okLabel, cb) {
    $('cTitle').textContent = title; $('cText').innerHTML = text; $('cOk').textContent = okLabel || '확인';
    confirmCb = cb; $('confirmModal').classList.add('show');
  }
  $('cCancel').addEventListener('click', function () { $('confirmModal').classList.remove('show'); confirmCb = null; });
  $('cOk').addEventListener('click', function () { $('confirmModal').classList.remove('show'); var cb = confirmCb; confirmCb = null; if (cb) cb(); });

  /* ---------------- 잠금 ---------------- */
  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  function sha256(str) { if (!(window.crypto && crypto.subtle)) return Promise.reject(new Error('no-subtle')); return crypto.subtle.digest('SHA-256', new TextEncoder().encode(str)).then(hex); }
  function unlocked() { try { return sessionStorage.getItem(UNLOCK_KEY) === '1'; } catch (e) { return false; } }
  $('lockForm').addEventListener('submit', function (e) {
    e.preventDefault(); var pw = $('pw').value || ''; $('lockErr').textContent = '';
    if (pw.length < 4) { $('lockErr').textContent = '4자리를 입력해 주세요.'; return; }
    sha256(LOCK_SALT + pw).then(function (h) {
      if (h === LOCK_HASH) {
        try { sessionStorage.setItem(UNLOCK_KEY, '1'); } catch (err) {}
        $('lock').classList.add('hide'); start();
      } else {
        $('lock').classList.add('shake'); setTimeout(function () { $('lock').classList.remove('shake'); }, 450);
        $('lockErr').textContent = '비밀번호가 맞지 않아요.'; $('pw').value = '';
      }
    }).catch(function () { $('lockErr').textContent = '이 브라우저에서는 잠금 확인이 어려워요. https 주소로 열어 주세요.'; });
  });

  /* ---------------- 세션 ---------------- */
  function pad2(n) { return ('0' + n).slice(-2); }
  function todayCode(letter) { var d = new Date(); return pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' + (letter || 'A'); }
  function loadSession() {
    var s = ''; try { s = localStorage.getItem(SESS_KEY) || ''; } catch (e) {}
    try { var qs = new URLSearchParams(location.search).get('s'); if (qs && /^[A-Za-z0-9_-]{2,32}$/.test(qs)) s = qs; } catch (e) {}
    if (!/^[A-Za-z0-9_-]{2,32}$/.test(s)) s = todayCode('A');
    S.session = s;
  }
  function saveSession() { try { localStorage.setItem(SESS_KEY, S.session); } catch (e) {} }
  function nodeUrl(suffix) { return FB + '/mbti_pro_sessions/' + encodeURIComponent(S.session) + '/' + (suffix || ''); }
  function participantUrl() { var base = location.origin + location.pathname.replace(/admin\.html?$/i, ''); return base + '?s=' + encodeURIComponent(S.session); }

  /* ---------------- Firebase ---------------- */
  function fetchRows(silent) {
    S.lastFetch = Date.now();
    return fetch(nodeUrl('responses.json'), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (data) { S.rows = data || {}; setLive('실시간 연결됨', 'ok'); renderAll(); })
      .catch(function (e) { if (!silent) toast('불러오지 못했어요: ' + e.message); setLive('연결 확인 중…', 'warn'); });
  }
  function putRow(id, obj) {
    return fetch(nodeUrl('responses/' + encodeURIComponent(id) + '.json'), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj) })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return true; });
  }
  function del(path) { return fetch(nodeUrl(path + '.json'), { method: 'DELETE' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return true; }); }
  function setLive(text, cls) { var el = $('live'); el.className = 'live ' + (cls || ''); el.querySelector('span').textContent = text; }
  function stopLive() { if (S.es) { try { S.es.close(); } catch (e) {} S.es = null; } if (S.poll) { clearInterval(S.poll); S.poll = null; } }
  function connect() {
    stopLive(); setLive('연결 중…', '');
    if (window.EventSource) {
      try {
        S.es = new EventSource(nodeUrl('responses.json'));
        S.es.addEventListener('put', onEvent); S.es.addEventListener('patch', onEvent);
        S.es.addEventListener('open', function () { setLive('실시간 연결됨', 'ok'); });
        S.es.addEventListener('error', function () { setLive('재연결 중… (자동 새로고침 유지)', 'warn'); });
      } catch (e) { S.es = null; }
    }
    S.poll = setInterval(function () { if (Date.now() - S.lastFetch > 7000) fetchRows(true); }, 4000);
    fetchRows();
  }
  function onEvent(ev) {
    try {
      var d = JSON.parse(ev.data); if (!d || typeof d.path !== 'string') return;
      if (d.path === '/') S.rows = d.data || {};
      else { var key = d.path.replace(/^\//, ''); if (d.data === null) delete S.rows[key]; else S.rows[key] = d.data; }
      renderAll();
    } catch (e) { fetchRows(true); }
  }

  /* ---------------- 행 정리 ---------------- */
  var AX = ['EI', 'SN', 'TF', 'JP', 'AT'];
  var GRP_COL = { NF: '#D95D39', NT: '#1E3A5F', SJ: '#0F5C5C', SP: '#B45309' };
  var GRP_NAME = { NF: 'NF 외교관·이상가', NT: 'NT 분석가', SJ: 'SJ 관리자·수호자', SP: 'SP 탐험가' };
  function rows() {
    return Object.keys(S.rows).map(function (k) {
      var r = S.rows[k];
      if (!r || typeof r !== 'object' || !r.mbti || !r.mbti.base || !r.mbti.axes) return null;
      var m = window.MP.types[r.mbti.base]; if (!m) return null;
      return { _id: k, rec: r, nick: r.nick || '익명', group: r.group || '', ts: r.ts || 0, isDemo: !!r.isDemo,
        base: r.mbti.base, at: r.mbti.at || 'A', code: r.mbti.code || (r.mbti.base + '-' + (r.mbti.at || 'A')),
        axes: r.mbti.axes, g: m.group, type: m };
    }).filter(Boolean).sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); });
  }
  function pctOf(row, ax) { var v = Number(row.axes[ax]); return isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : 50; }

  /* ---------------- 렌더 ---------------- */
  function renderAll() {
    var rs = rows(), demoN = rs.filter(function (r) { return r.isDemo; }).length;
    $('totalNum').textContent = rs.length;
    $('statMeta').textContent = '응답 ' + rs.length + '명' + (demoN ? ' (샘플 ' + demoN + '명 포함)' : '');
    $('distMeta').textContent = rs.length ? '응답 ' + rs.length + '명 기준' : '';
    renderDist(rs); syncFilters(rs); renderCards(rs);
    $('participantUrlText').textContent = participantUrl();
    $('sessionCode').value = S.session;
    if (S.teamsShown) renderTeams();
  }

  function renderDist(rs) {
    var n = rs.length;
    if (!n) {
      $('typeDist').innerHTML = '<p style="grid-column:1/-1;font-size:13px;color:#718096">응답이 오면 자동으로 채워집니다.</p>';
      $('atDist').innerHTML = ''; $('groupDist').innerHTML = ''; $('axisAvg').innerHTML = '';
      return;
    }
    var cnt = {}, atc = { A: 0, T: 0 }, gc = { NF: 0, NT: 0, SJ: 0, SP: 0 };
    window.MP.typeOrder.forEach(function (c) { cnt[c] = { A: 0, T: 0 }; });
    rs.forEach(function (r) { cnt[r.base][r.at] = (cnt[r.base][r.at] || 0) + 1; atc[r.at]++; gc[r.g]++; });
    $('typeDist').innerHTML = window.MP.typeOrder.map(function (c) {
      var col = GRP_COL[window.MP.types[c].group], tot = cnt[c].A + cnt[c].T;
      return '<div class="td' + (tot ? ' on' : '') + '" data-type="' + c + '" data-count="' + tot + '" style="' + (tot ? 'border-color:' + col + ';box-shadow:inset 0 -3px 0 ' + col : '') + '">'
        + '<b style="color:' + col + '">' + c + '</b><span>' + esc(window.MP.types[c].name) + '</span><em>' + tot + '</em>'
        + '<div class="atmin"><span class="a">A ' + cnt[c].A + '</span><span class="t">T ' + cnt[c].T + '</span></div></div>';
    }).join('');
    $('atDist').innerHTML = ['A', 'T'].map(function (k) {
      var p = Math.round(atc[k] / n * 100);
      return '<div class="brow" style="--c:' + (k === 'A' ? '#1E3A5F' : '#D95D39') + '"><span>' + (k === 'A' ? '-A 자기확신형' : '-T 민감형') + '</span>'
        + '<span class="tr"><i style="width:' + p + '%;background:var(--c)"></i></span><span class="vv">' + atc[k] + '명</span></div>';
    }).join('');
    $('groupDist').innerHTML = ['NF', 'NT', 'SJ', 'SP'].map(function (g) {
      var p = Math.round(gc[g] / n * 100);
      return '<div class="brow" style="--c:' + GRP_COL[g] + '"><span>' + GRP_NAME[g] + '</span><span class="tr"><i style="width:' + p + '%;background:var(--c)"></i></span><span class="vv">' + gc[g] + '명</span></div>';
    }).join('');
    $('axisAvg').innerHTML = AX.map(function (k) {
      var meta = window.MP.axes[k], sum = 0; rs.forEach(function (r) { sum += pctOf(r, k); });
      var lp = Math.round(sum / n), rp = 100 - lp;
      return '<div class="axisblock"><div class="axlab"><span>' + meta.left + ' ' + meta.leftName + ' <b>' + lp + '%</b></span><span><b>' + rp + '%</b> ' + meta.right + ' ' + meta.rightName + '</span></div>'
        + '<div class="axisbar"><i style="width:' + lp + '%;background:' + meta.leftColor + '"></i><i style="width:' + rp + '%;background:' + meta.rightColor + '"></i></div></div>';
    }).join('');
  }

  function syncFilters(rs) {
    function fill(sel, values, label) {
      var cur = sel.value, opts = ['<option value="">' + label + '</option>'];
      values.forEach(function (v) { if (v) opts.push('<option value="' + esc(v) + '">' + esc(v) + '</option>'); });
      sel.innerHTML = opts.join(''); if (values.indexOf(cur) >= 0) sel.value = cur;
    }
    function uniq(arr) { var seen = {}, out = []; arr.forEach(function (v) { if (v && !seen[v]) { seen[v] = 1; out.push(v); } }); return out.sort(); }
    fill($('fGroup'), uniq(rs.map(function (r) { return r.group; })), '전체 조');
    fill($('fType'), window.MP.typeOrder.map(function (c) { return c + ' ' + window.MP.types[c].name; }), '전체 16유형');
  }

  function cardHTML(r) {
    var col = GRP_COL[r.g];
    var mini = AX.map(function (k) {
      var meta = window.MP.axes[k], lp = pctOf(r, k), winL = lp >= 50;
      return '<div><b>' + (winL ? meta.left : meta.right) + ' ' + (winL ? lp : 100 - lp) + '</b><span>' + (k === 'AT' ? (winL ? 'A확신' : 'T민감') : meta.leftShort + '·' + meta.rightShort) + '</span><i style="width:' + (winL ? lp : 100 - lp) + '%;background:' + col + '"></i></div>';
    }).join('');
    return '<button type="button" class="pcard" data-id="' + esc(r._id) + '" data-type="' + r.base + '">'
      + '<div class="ptop"><span class="who">' + esc(r.nick) + (r.group ? '<em>' + esc(r.group) + '</em>' : '') + (r.isDemo ? '<em class="demo">샘플</em>' : '') + '</span><span style="font-size:11px;color:#718096;font-weight:700">' + esc(r.g) + '</span></div>'
      + '<div class="code" style="color:' + col + '">' + r.base + '<span class="at">-' + r.at + '</span></div>'
      + '<div class="tname">' + esc(r.type.name) + '</div>'
      + '<div class="mini">' + mini + '</div></button>';
  }

  function renderCards(rs) {
    var q = ($('fSearch').value || '').trim().toLowerCase(), fg = $('fGroup').value, fgrp = $('fGrp').value, ft = $('fType').value, fa = $('fAt').value;
    var list = rs.filter(function (r) {
      if (q && r.nick.toLowerCase().indexOf(q) < 0) return false;
      if (fg && r.group !== fg) return false;
      if (fgrp && r.g !== fgrp) return false;
      if (ft && (r.base + ' ' + r.type.name) !== ft) return false;
      if (fa && r.at !== fa) return false;
      return true;
    });
    $('cards').innerHTML = list.map(cardHTML).join('');
    $('filterCount').textContent = '표시 ' + list.length + ' / 전체 ' + rs.length;
    var em = $('cardsEmpty'); em.classList.toggle('hide', list.length > 0);
    if (!list.length) em.innerHTML = rs.length ? '조건에 맞는 응답이 없어요. 필터를 바꿔 보세요.' : '아직 응답이 없어요. 참여자가 QR로 검사를 마치면 카드가 자동으로 나타납니다.<br><b>샘플 6명</b>을 넣어 화면을 미리 점검해 볼 수 있어요.';
    Array.prototype.forEach.call($('cards').querySelectorAll('.pcard'), function (el) {
      el.addEventListener('click', function () { showDetail(el.getAttribute('data-id')); });
    });
  }

  function showDetail(id) {
    var r = rows().filter(function (x) { return x._id === id; })[0]; if (!r) return;
    var col = GRP_COL[r.g], t = r.type, m = window.MP;
    var axesHtml = AX.map(function (k) {
      var meta = m.axes[k], lp = pctOf(r, k), winL = lp >= 50;
      return '<div class="detail-axis"><span>' + meta.leftShort + '↔' + meta.rightShort + '</span><span class="tr"><i style="width:' + lp + '%;background:' + meta.leftColor + '"></i><i style="width:' + (100 - lp) + '%;background:' + meta.rightColor + '"></i></span><span style="text-align:right">' + (winL ? meta.left + ' ' + lp + '%' : meta.right + ' ' + (100 - lp) + '%') + '</span></div>';
    }).join('');
    var sits = m.situations.map(function (s) {
      var b = m.resp[s.id][r.base];
      return '<div class="detail-sit"><b>' + esc(s.badge) + ' ' + esc(s.title) + ' — “' + esc(s.quote) + '”</b><p><span>속마음</span>' + esc(b.think) + '</p><p><span>반응</span>' + esc(b.react) + '</p><p><span>주의</span>' + esc(b.watch) + '</p></div>';
    }).join('');
    $('detailBody').innerHTML = '<div class="detail-top"><div class="dcode" style="color:' + col + '">' + r.base + '<span style="font-size:22px">-' + r.at + '</span></div><div><div style="font-weight:900;font-size:15px">' + esc(r.nick) + (r.group ? ' · ' + esc(r.group) : '') + (r.isDemo ? ' · 샘플' : '') + '</div><div class="dtname">' + esc(t.name) + ' · ' + GRP_NAME[r.g] + '</div></div></div>'
      + '<p style="font-size:13px;color:var(--sub);margin-top:8px">' + esc(t.desc) + '</p>'
      + '<div class="detail-sec"><h4>5축 스펙트럼</h4>' + axesHtml + '</div>'
      + '<div class="detail-sec"><h4>유형 상세</h4><p style="font-size:12.8px;color:var(--sub);line-height:1.6"><b>강점</b> ' + esc(t.strengths.join(' / ')) + '<br><b>스트레스</b> ' + esc(t.stress) + '<br><b>흔한 오해</b> ' + esc(t.misread) + '<br><b>충전법</b> ' + esc(t.recharge) + '</p></div>'
      + '<div class="detail-sec"><h4>어르신 갈등 3상황 — ' + r.base + '의 반응</h4>' + sits + '</div>';
    $('detailModal').classList.add('show');
  }
  $('detailClose').addEventListener('click', function () { $('detailModal').classList.remove('show'); });
  $('detailModal').addEventListener('click', function (e) { if (e.target === $('detailModal')) $('detailModal').classList.remove('show'); });

  /* ---------------- 조 편성 ---------------- */
  function assignTeams(rs, n, mode) {
    var teams = []; for (var i = 0; i < n; i++) teams.push([]);
    if (mode === 'similar') {
      var sorted = rs.slice().sort(function (a, b) { return (a.base + a.at).localeCompare(b.base + b.at); });
      var size = Math.ceil(sorted.length / n);
      sorted.forEach(function (r, i) { teams[Math.min(n - 1, Math.floor(i / size))].push(r); });
    } else {
      var ord = { NF: 0, NT: 1, SJ: 2, SP: 3 };
      var s2 = rs.slice().sort(function (a, b) { return (ord[a.g] - ord[b.g]) || a.code.localeCompare(b.code); });
      s2.forEach(function (r) {
        var best = 0, bestScore = 1e9;
        for (var t = 0; t < n; t++) {
          var sameG = teams[t].filter(function (x) { return x.g === r.g; }).length;
          var sameB = teams[t].filter(function (x) { return x.base === r.base; }).length;
          var sc = teams[t].length * 10 + sameG * 4 + sameB * 3;
          if (sc < bestScore) { bestScore = sc; best = t; }
        }
        teams[best].push(r);
      });
    }
    return teams;
  }
  function renderTeams() {
    var rs = rows();
    if (rs.length < 2) { $('teamsOut').innerHTML = ''; $('teamsEmpty').classList.remove('hide'); $('teamMeta').textContent = ''; return; }
    S.teamsShown = true; $('teamsEmpty').classList.add('hide');
    var n = parseInt($('teamCount').value, 10) || 4;
    var teams = assignTeams(rs, n, S.teamMode);
    $('teamMeta').textContent = '응답 ' + rs.length + '명 → ' + n + '조 (' + (S.teamMode === 'similar' ? '유사형' : '균형형') + ')';
    $('teamsOut').innerHTML = teams.map(function (t, i) {
      var body = t.length ? t.map(function (r) { return '<li><span>' + esc(r.nick) + (r.isDemo ? ' <small style="color:#B8431F">샘플</small>' : '') + '</span><em style="color:' + GRP_COL[r.g] + '">' + r.base + '-' + r.at + '</em></li>'; }).join('') : '<li style="color:#8D958F">빈 조</li>';
      return '<div class="team"><h4>' + (i + 1) + '조 <span>' + t.length + '명</span></h4><ul style="margin:0;padding:0;list-style:none">' + body + '</ul></div>';
    }).join('');
  }

  /* ---------------- CSV ---------------- */
  function csvCell(v) { var s = String(v == null ? '' : v); if (/[",\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"'; return s; }
  function downloadCSV() {
    var rs = rows(); if (!rs.length) { toast('내려받을 응답이 없어요'); return; }
    var head = ['번호', '별명', '조', '세션', '시각', '유형코드', '기본4', 'AT', '유형명', '그룹', 'E%', 'I%', 'S%', 'N%', 'T%', 'F%', 'J%', 'P%', 'A확신%', 'T민감%', '강점1', '강점2', '강점3', '샘플여부'];
    var lines = [head.map(csvCell).join(',')];
    rs.forEach(function (r, i) {
      var d = new Date(r.ts || Date.now()), ts = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
      var ei = pctOf(r, 'EI'), sn = pctOf(r, 'SN'), tf = pctOf(r, 'TF'), jp = pctOf(r, 'JP'), at = pctOf(r, 'AT');
      lines.push([i + 1, r.nick, r.group, S.session, ts, r.code, r.base, r.at, r.type.name, r.g, ei, 100 - ei, sn, 100 - sn, tf, 100 - tf, jp, 100 - jp, at, 100 - at, r.type.strengths[0], r.type.strengths[1], r.type.strengths[2], r.isDemo ? '샘플' : ''].map(csvCell).join(','));
    });
    var blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'MBTI_심화_진단_' + S.session + '.csv';
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1200);
    toast('CSV로 저장했어요 (엑셀에서 바로 열림)');
  }

  /* ---------------- 샘플 6명 ---------------- */
  var DEMOS = [
    { nick: '행복한고래', group: '1조', base: 'ENFP', at: 'A', axes: { EI: 78, SN: 64, TF: 38, JP: 36, AT: 70 } },
    { nick: '3번', group: '1조', base: 'ISTJ', at: 'T', axes: { EI: 26, SN: 72, TF: 70, JP: 84, AT: 28 } },
    { nick: '새벽별', group: '2조', base: 'ENFJ', at: 'A', axes: { EI: 74, SN: 58, TF: 40, JP: 66, AT: 76 } },
    { nick: '튼튼이', group: '2조', base: 'ESTP', at: 'T', axes: { EI: 66, SN: 68, TF: 62, JP: 30, AT: 34 } },
    { nick: '웃음꽃', group: '3조', base: 'ISFJ', at: 'A', axes: { EI: 34, SN: 70, TF: 36, JP: 72, AT: 64 } },
    { nick: '조용한바다', group: '3조', base: 'INTJ', at: 'T', axes: { EI: 28, SN: 38, TF: 78, JP: 80, AT: 24 } }
  ];
  function addDemos() {
    var jobs = DEMOS.map(function (d, i) {
      var t = window.MP.types[d.base];
      var payload = { v: 1, app: 'mbti-pro', nick: d.nick, group: d.group, session: S.session, ts: Date.now() - (6 - i) * 1000, isDemo: true,
        mbti: { code: d.base + '-' + d.at, base: d.base, at: d.at, axes: d.axes, typeName: t.name, group: t.group } };
      return putRow('demo-mbti-' + (i + 1), payload);
    });
    return Promise.all(jobs);
  }
  function removeDemos() {
    var keys = Object.keys(S.rows).filter(function (k) { return S.rows[k] && S.rows[k].isDemo; });
    if (!keys.length) { toast('지울 샘플이 없어요'); return Promise.resolve(); }
    return Promise.all(keys.map(function (k) { return del('responses/' + encodeURIComponent(k)); })).then(function () { toast('샘플 ' + keys.length + '명을 지웠어요'); fetchRows(true); });
  }

  /* ---------------- QR ---------------- */
  function drawQR(text, size) {
    var box = $('qrBox'); box.innerHTML = '';
    var q = qrcode(0, 'M'); q.addData(text); q.make();
    var n = q.getModuleCount(), margin = 4, total = n + margin * 2, cell = Math.floor(size / total), px = cell * total;
    var cv = document.createElement('canvas'); cv.width = px; cv.height = px;
    var ctx = cv.getContext('2d'); ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, px, px); ctx.fillStyle = '#1E3A5F';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (q.isDark(r, c)) ctx.fillRect((c + margin) * cell, (r + margin) * cell, cell, cell);
    box.appendChild(cv); $('qrUrl').textContent = text; $('qrSes').textContent = S.session;
  }
  $('qrBtn').addEventListener('click', function () { drawQR(participantUrl(), 300); $('qrModal').classList.add('show'); });
  $('qrClose').addEventListener('click', function () { $('qrModal').classList.remove('show'); });
  $('qrModal').addEventListener('click', function (e) { if (e.target === $('qrModal')) $('qrModal').classList.remove('show'); });
  $('qrCopy').addEventListener('click', function () {
    var url = participantUrl();
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(function () { toast('주소를 복사했어요'); }, function () { toast(url); });
    else toast(url);
  });

  /* ---------------- 세션 전환 ---------------- */
  $('applySession').addEventListener('click', function () {
    var v = ($('sessionCode').value || '').trim();
    if (!/^[A-Za-z0-9_-]{2,32}$/.test(v)) { toast('세션 코드는 영문·숫자·-·_ 2~32자로 입력해 주세요'); return; }
    S.session = v; saveSession(); S.rows = {}; S.teams = null; S.teamsShown = false;
    connect(); renderAll(); toast('세션 ' + v + ' 로 연결했어요');
  });
  $('sessionCode').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('applySession').click(); });
  $('newSession').addEventListener('click', function () {
    fetch(FB + '/mbti_pro_sessions.json?shallow=true').then(function (r) { return r.json(); }).then(function (data) {
      var keys = data ? Object.keys(data) : [], d = new Date(), prefix = pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-', next = '';
      for (var i = 0; i < 26; i++) { var cand = prefix + String.fromCharCode(65 + i); if (keys.indexOf(cand) < 0 && cand !== S.session) { next = cand; break; } }
      if (!next) next = prefix + 'Z';
      ask('새 세션을 열까요?', '새 세션 코드: <b>' + esc(next) + '</b><br>지금 세션(<b>' + esc(S.session) + '</b>)의 응답은 그대로 남고, 화면만 새 세션으로 바뀝니다.', '새 세션 열기', function () {
        S.session = next; saveSession(); S.rows = {}; S.teams = null; S.teamsShown = false;
        connect(); renderAll(); toast('새 세션 ' + next + ' 시작');
      });
    }).catch(function () { toast('세션 목록을 불러오지 못했어요'); });
  });

  /* ---------------- 이벤트 ---------------- */
  $('refreshBtn').addEventListener('click', function () { fetchRows().then(function () { toast('새로고침했어요'); }); });
  ['fSearch', 'fGroup', 'fGrp', 'fType', 'fAt'].forEach(function (id) { $(id).addEventListener('input', function () { renderCards(rows()); }); $(id).addEventListener('change', function () { renderCards(rows()); }); });
  $('clearFilter').addEventListener('click', function () { $('fSearch').value = ''; $('fGroup').value = ''; $('fGrp').value = ''; $('fType').value = ''; $('fAt').value = ''; renderCards(rows()); });
  Array.prototype.forEach.call(document.querySelectorAll('#teamMode button'), function (b) {
    b.addEventListener('click', function () { Array.prototype.forEach.call(document.querySelectorAll('#teamMode button'), function (x) { x.classList.remove('on'); }); b.classList.add('on'); S.teamMode = b.getAttribute('data-mode'); if (S.teamsShown) renderTeams(); });
  });
  $('teamCount').addEventListener('change', function () { if (S.teamsShown) renderTeams(); });
  $('teamBtn').addEventListener('click', function () { if (rows().length < 2) { toast('응답이 2명 이상이어야 조 편성이 됩니다'); return; } renderTeams(); toast('조를 편성했어요'); });
  $('csvBtn').addEventListener('click', downloadCSV);
  $('demoBtn').addEventListener('click', function () { ask('샘플 6명을 넣을까요?', '대시보드 화면을 미리 점검하기 위한 <b>가짜 응답</b>입니다. 실제 참가자와 구분되도록 “샘플” 표시가 붙습니다.<br>세션: <b>' + esc(S.session) + '</b>', '넣기', function () { addDemos().then(function () { toast('샘플 6명을 넣었어요'); fetchRows(true); }).catch(function (e) { toast('넣지 못했어요: ' + e.message); }); }); });
  $('demoDelBtn').addEventListener('click', function () { ask('샘플만 지울까요?', '이 세션의 <b>샘플 응답</b>만 골라 삭제합니다. 실제 참가자 응답은 그대로 남습니다.', '샘플 삭제', function () { removeDemos().catch(function (e) { toast('지우지 못했어요: ' + e.message); }); }); });
  $('delAllBtn').addEventListener('click', function () { ask('이 세션 응답을 모두 지울까요?', '세션 <b>' + esc(S.session) + '</b>의 응답 <b>' + rows().length + '건</b>이 삭제됩니다. 되돌릴 수 없어요.', '전체 삭제', function () { del('responses').then(function () { S.rows = {}; S.teams = null; S.teamsShown = false; renderAll(); toast('세션 응답을 모두 지웠어요'); }).catch(function (e) { toast('지우지 못했어요: ' + e.message); }); }); });
  window.addEventListener('beforeunload', stopLive);

  /* ---------------- 시작 ---------------- */
  function start() { $('app').classList.remove('hide'); loadSession(); $('sessionCode').value = S.session; renderAll(); connect(); }
  if (unlocked()) { $('lock').classList.add('hide'); start(); } else setTimeout(function () { var p = $('pw'); if (p) p.focus(); }, 200);
})();
