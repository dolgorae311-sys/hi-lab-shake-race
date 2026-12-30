/* ============================================================================
   dual-persona · 강사용 대시보드
   - Firebase Realtime Database: dual_sessions/{세션}/responses (care_sessions와 분리)
   - 강사 4자리 잠금(SHA-256 해시 검증, 화면·소스에 평문 비밀번호 없음)
   - 통계(모드·MBTI 5축·기질 7축 평균·캐릭터 16종) · 개인 카드 · 조 편성 · CSV · QR · 샘플
   ========================================================================== */
(function () {
  'use strict';

  var FB = 'https://hi-lab-34a5e-default-rtdb.asia-southeast1.firebasedatabase.app';
  var LOCK_SALT = 'hilab.dual.v1|';
  var LOCK_HASH = 'ffec0aa2f6948eec9cd3c1881c546ba377b07cc7263d4172bbe105b7157ac8b3';
  var UNLOCK_KEY = 'hilab.dual.unlocked';
  var SESS_KEY = 'hilab.dual.admin.session.v1';

  var S = { session: '', rows: {}, es: null, poll: null, lastFetch: 0, teams: null, teamMode: 'balance', teamsShown: false };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('show'); }, 2400);
  }
  var confirmCb = null;
  function ask(title, text, okLabel, cb) {
    $('cTitle').textContent = title; $('cText').innerHTML = text; $('cOk').textContent = okLabel || '확인';
    confirmCb = cb; $('confirmModal').classList.add('show');
  }
  $('cCancel').addEventListener('click', function () { $('confirmModal').classList.remove('show'); confirmCb = null; });
  $('cOk').addEventListener('click', function () {
    $('confirmModal').classList.remove('show');
    var cb = confirmCb; confirmCb = null; if (cb) cb();
  });

  /* ---------------- 잠금 ---------------- */
  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  function sha256(str) {
    if (!(window.crypto && crypto.subtle)) return Promise.reject(new Error('no-subtle'));
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(str)).then(hex);
  }
  $('lockForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var pw = $('pw').value || '';
    $('lockErr').textContent = '';
    if (pw.length < 4) { $('lockErr').textContent = '4자리를 입력해 주세요.'; return; }
    sha256(LOCK_SALT + pw).then(function (h) {
      if (h === LOCK_HASH) {
        try { sessionStorage.setItem(UNLOCK_KEY, '1'); } catch (err) {}
        $('lock').classList.add('hide');
        start();
      } else {
        $('lock').classList.add('shake');
        setTimeout(function () { $('lock').classList.remove('shake'); }, 450);
        $('lockErr').textContent = '비밀번호가 맞지 않아요.';
        $('pw').value = '';
      }
    }).catch(function () {
      $('lockErr').textContent = '이 브라우저에서는 잠금 확인이 어려워요. https 주소로 열어 주세요.';
    });
  });

  /* ---------------- 세션 / URL ---------------- */
  function pad2(n) { return ('0' + n).slice(-2); }
  function todayCode(letter) { var d = new Date(); return pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' + (letter || 'A'); }
  function loadSession() {
    var s = '';
    try { s = localStorage.getItem(SESS_KEY) || ''; } catch (e) {}
    var q = new URLSearchParams(location.search).get('s');
    if (q && /^[A-Za-z0-9_-]{2,32}$/.test(q)) s = q;
    if (!/^[A-Za-z0-9_-]{2,32}$/.test(s)) s = todayCode('A');
    S.session = s;
  }
  function saveSession() { try { localStorage.setItem(SESS_KEY, S.session); } catch (e) {} }
  function nodeUrl(suffix) { return FB + '/dual_sessions/' + encodeURIComponent(S.session) + '/' + (suffix || ''); }
  function participantUrl() {
    var base = location.origin + location.pathname.replace(/admin\.html?$/i, '');
    return base + '?s=' + encodeURIComponent(S.session);
  }

  /* ---------------- Firebase ---------------- */
  function fetchRows(silent) {
    S.lastFetch = Date.now();
    return fetch(nodeUrl('responses.json'), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (data) { S.rows = data || {}; setLive('실시간 연결됨', 'ok'); renderAll(); return true; })
      .catch(function (e) { if (!silent) toast('불러오지 못했어요: ' + e.message); setLive('연결 확인 중…', 'warn'); return false; });
  }
  function putRow(id, obj) {
    return fetch(nodeUrl('responses/' + encodeURIComponent(id) + '.json'), {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj)
    }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return true; });
  }
  function del(path) {
    return fetch(nodeUrl(path + '.json'), { method: 'DELETE' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status); return true;
    });
  }
  function setLive(text, cls) { var el = $('live'); el.className = 'live ' + (cls || ''); el.querySelector('span').textContent = text; }
  function stopLive() {
    if (S.es) { try { S.es.close(); } catch (e) {} S.es = null; }
    if (S.poll) { clearInterval(S.poll); S.poll = null; }
  }
  function connect() {
    stopLive();
    setLive('연결 중…', '');
    var url = nodeUrl('responses.json');
    if (window.EventSource) {
      try {
        S.es = new EventSource(url);
        S.es.addEventListener('put', onEvent);
        S.es.addEventListener('patch', onEvent);
        S.es.addEventListener('open', function () { setLive('실시간 연결됨', 'ok'); });
        S.es.addEventListener('error', function () { setLive('재연결 중… (자동 새로고침 유지)', 'warn'); });
      } catch (e) { S.es = null; }
    }
    S.poll = setInterval(function () { if (Date.now() - S.lastFetch > 7000) fetchRows(true); }, 4000);
    fetchRows();
  }
  var evT = null;
  function onEvent() {
    clearTimeout(evT);
    evT = setTimeout(function () { fetchRows(true); }, 350);
  }

  /* ---------------- 행 데이터 ---------------- */
  function rows() {
    var out = [];
    Object.keys(S.rows).forEach(function (k) {
      var v = DP.rowView(k, S.rows[k]);
      if (v) out.push(v);
    });
    out.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0) || String(a.nick).localeCompare(String(b.nick)); });
    return out;
  }
  function avg(arr) { if (!arr.length) return 0; var s = 0; for (var i = 0; i < arr.length; i++) s += arr[i]; return Math.round(s / arr.length); }
  function lvTxt(v) { var l = DP.lvl(v); return l === 'high' ? '높음' : (l === 'low' ? '낮음' : '중간'); }

  /* ---------------- 전체 렌더 ---------------- */
  function renderAll() {
    var rs = rows();
    renderStats(rs);
    fillSelects(rs);
    renderCards(rs);
    if (S.teamsShown) renderTeams();
  }

  function renderStats(rs) {
    var n = rs.length;
    var quick = rs.filter(function (r) { return r.mode === 80; }).length;
    var deep = rs.filter(function (r) { return r.mode === 180; }).length;
    var demo = rs.filter(function (r) { return r.isDemo; }).length;
    $('statMeta').textContent = '응답 ' + n + '명' + (demo ? ' (샘플 ' + demo + '명 포함)' : '');
    $('stTotal').textContent = n; $('stQuick').textContent = quick; $('stDeep').textContent = deep; $('stDemo').textContent = demo;

    /* MBTI 5축 분포 */
    var m = '';
    if (!n) m = '<p style="font-size:12.5px;color:var(--sub);margin-top:8px">응답이 들어오면 5축 분포가 표시돼요.</p>';
    DP.traits.order.forEach(function (k) {
      var meta = DP.traits.axes[k];
      var lc = 0, rc = 0;
      rs.forEach(function (r) { var v = r.mbti.axes ? r.mbti.axes[k] : 50; if (v >= 50) lc++; else rc++; });
      var lp = n ? Math.round(lc / n * 100) : 50;
      m += '<div class="axis"><span>' + meta.left + ' ' + meta.leftName + '</span>'
        + '<div class="tr"><i style="width:' + lp + '%;background:' + meta.color + '"></i><i style="width:' + (100 - lp) + '%;background:#DCCDBB"></i></div>'
        + '<span>' + meta.rightName + ' ' + meta.right + '</span></div>'
        + '<div class="axisnum">' + meta.left + ' ' + lp + '% (' + lc + '명) · ' + meta.right + ' ' + (100 - lp) + '% (' + rc + '명)</div>';
    });
    $('mbtiDist').innerHTML = m;

    /* 기질 7축 평균 */
    var t = '';
    DP.temp.order.forEach(function (k) {
      var meta = DP.temp.axes[k];
      var v = avg(rs.map(function (r) { return r.temper[k] || 0; }));
      t += '<div class="brow"><div class="nm">' + meta.icon + ' ' + meta.name + '<small>' + meta.short + ' · ' + meta.tag + '</small></div>'
        + '<div class="tr"><i style="width:' + v + '%;--c:' + meta.color + '"></i></div>'
        + '<div class="vv">' + v + '</div></div>';
    });
    $('tempAvg').innerHTML = t || '<p style="font-size:12.5px;color:var(--sub)">응답이 들어오면 7축 평균이 표시돼요.</p>';

    /* 캐릭터 분포 16종 */
    var cnt = {};
    DP.charOrder.forEach(function (k) { cnt[k] = 0; });
    rs.forEach(function (r) { cnt[r.charKey] = (cnt[r.charKey] || 0) + 1; });
    var maxC = 0; DP.charOrder.forEach(function (k) { if (cnt[k] > maxC) maxC = cnt[k]; });
    var c = '';
    DP.charOrder.forEach(function (k) {
      var ch = DP.chars[k], v = cnt[k] || 0;
      c += '<div class="chd' + (v === 0 ? ' zero' : '') + (v > 0 && v === maxC ? ' top' : '') + '" title="' + esc(ch.name) + '">'
        + '<img src="' + ch.img + '" alt="" class="' + (v === 0 ? 'dim' : '') + '" loading="lazy">'
        + '<div class="t"><b>' + esc(ch.name) + '</b><small>' + ch.t + ' ' + esc(DP.temp.axes[ch.t].short) + ' · ' + ch.g + ' ' + esc(DP.groupMeta[ch.g].short) + '</small></div>'
        + '<span class="cnt">' + v + '</span></div>';
    });
    $('charDist').innerHTML = c;

    /* 기질 주축 분포 chips */
    var tc = { NS: 0, HA: 0, RD: 0, P: 0 };
    rs.forEach(function (r) { tc[r.primary] = (tc[r.primary] || 0) + 1; });
    $('temperDist').innerHTML = ['NS', 'HA', 'RD', 'P'].map(function (k) {
      return '<span class="chip">' + DP.temp.axes[k].icon + ' ' + DP.temperNames[k] + ' ' + tc[k] + '명</span>';
    }).join('');
  }

  /* ---------------- 필터 셀렉트 ---------------- */
  function fillSelects(rs) {
    var fc = $('fChar');
    if (fc.options.length <= 1) {
      DP.charOrder.forEach(function (k) {
        var o = document.createElement('option'); o.value = k; o.textContent = DP.chars[k].name; fc.appendChild(o);
      });
    }
    var ft = $('fTeam'), cur = ft.value;
    var groups = {};
    rs.forEach(function (r) { groups[r.group || ''] = 1; });
    var html = '<option value="">모든 조</option>';
    Object.keys(groups).sort().forEach(function (g) {
      if (g === '') html += '<option value="__none">조 없음</option>';
      else html += '<option value="' + esc(g) + '">' + esc(g) + '</option>';
    });
    ft.innerHTML = html;
    if (cur) { ft.value = cur; if (ft.value !== cur) ft.value = ''; }
  }

  /* ---------------- 개인 카드 ---------------- */
  function cardHTML(r) {
    var ch = r.char || { name: r.charKey, img: '' };
    var t = r.temper;
    var h = '<button type="button" class="pcard" data-id="' + esc(r.id) + '">';
    h += '<div class="top">'
      + (ch.img ? '<img class="thumb" src="' + ch.img + '" alt="" loading="lazy">' : '')
      + '<div class="who">' + esc(r.nick) + (r.group ? '<em>' + esc(r.group) + '</em>' : '') + (r.isDemo ? '<em class="demo">샘플</em>' : '')
      + '<small>' + (r.mode === 180 ? '🔬 심층 180' : '⚡ 빠른 80') + ' · ' + esc(fmtTime(r.ts)) + '</small></div></div>';
    h += '<div class="charname">' + esc(ch.name) + '</div>';
    h += '<div class="codes"><span class="t">' + esc(r.mbti.code) + '</span>'
      + '<span>' + esc(DP.temperNames[r.primary]) + '</span><span>' + esc(DP.groupMeta[DP.groupOf(r.mbti.base)].name) + '</span></div>';
    h += '<div class="mini">' + ['NS', 'HA', 'RD', 'P'].map(function (k) {
      return '<div>' + DP.temp.axes[k].name.slice(0, 4) + '<b>' + (t[k] || 0) + '</b></div>';
    }).join('') + '</div>';
    if (r.promise) h += '<div class="promise">✍️ ' + esc(r.promise) + '</div>';
    h += '</button>';
    return h;
  }
  function fmtTime(ts) { if (!ts) return '—'; var d = new Date(ts); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }

  function renderCards(rs) {
    var q = ($('fSearch').value || '').trim().toLowerCase();
    var fm = $('fMode').value, fch = $('fChar').value, fg = $('fTeam').value;
    var list = rs.filter(function (r) {
      if (q) {
        var hay = [r.nick, r.group, r.char.name, r.mbti.code, r.promise].join(' ').toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      if (fm && String(r.mode) !== fm) return false;
      if (fch && r.charKey !== fch) return false;
      if (fg === '__none') { if (r.group) return false; }
      else if (fg && r.group !== fg) return false;
      return true;
    });
    $('cards').innerHTML = list.map(cardHTML).join('');
    $('filterCount').textContent = '표시 ' + list.length + ' / 전체 ' + rs.length;
    $('cardCount').textContent = rs.length ? '응답 ' + rs.length + '명' : '';
    var em = $('cardsEmpty');
    if (!rs.length) { em.textContent = '아직 도착한 응답이 없어요. 참가자에게 QR을 띄워 주세요.'; em.classList.remove('hide'); }
    else if (!list.length) { em.textContent = '조건에 맞는 응답이 없어요. 필터를 바꿔 보세요.'; em.classList.remove('hide'); }
    else em.classList.add('hide');
  }

  $('cards').addEventListener('click', function (e) {
    var c = e.target.closest('.pcard'); if (!c) return;
    var v = DP.rowView(c.dataset.id, S.rows[c.dataset.id]);
    if (v) openDetail(v);
  });

  function openDetail(v) {
    var ch = v.char, r = v.row;
    var h = '<div class="dhead">' + (ch.img ? '<img src="' + ch.img + '" alt="">' : '')
      + '<div><b>' + esc(v.nick) + (v.group ? ' · ' + esc(v.group) : '') + '</b>'
      + '<span class="sub">' + (v.mode === 180 ? '🔬 심층 정밀형 180문항' : '⚡ 빠른 현장형 80문항') + ' · ' + esc(fmtTime(v.ts)) + (v.isDemo ? ' · 샘플' : '') + '</span><br>'
      + '<span class="sub" style="color:var(--terra-d);font-weight:800">' + esc(v.mbti.code) + ' · ' + esc(ch.name) + '</span></div></div>';

    h += '<div class="dsec"><h4>🧭 성향 5축</h4>';
    DP.traits.order.forEach(function (k) {
      var meta = DP.traits.axes[k], p = v.mbti.axes ? v.mbti.axes[k] : 50;
      var pick = p >= 50 ? meta.left : meta.right;
      h += '<div class="dl"><span>' + meta.left + ' ' + meta.leftName + '</span><div class="tr"><i style="width:' + p + '%;--c:' + meta.color + '"></i></div><span class="vv">' + pick + ' ' + (p >= 50 ? p : 100 - p) + '</span></div>';
    });
    h += '</div>';

    h += '<div class="dsec"><h4>🌿 기질·성격 7축</h4>';
    DP.temp.order.forEach(function (k) {
      var meta = DP.temp.axes[k], p = v.temper[k] || 0;
      h += '<div class="dl"><span>' + meta.name + '</span><div class="tr"><i style="width:' + p + '%;--c:' + meta.color + '"></i></div><span class="vv">' + p + ' ' + lvTxt(p) + '</span></div>';
    });
    h += '</div>';

    if (r.bigfive && r.bigfive.domain) {
      h += '<div class="dsec"><h4>🔬 Big Five 5요인 (IPIP-NEO-120)</h4><div class="bf-grid">';
      ['N', 'E', 'O', 'A', 'C'].forEach(function (d) {
        var dm = CARE.ipipDomains[d];
        h += '<div>' + d + ' ' + esc(dm.name.slice(0, 2)) + '<b>' + r.bigfive.domain[d] + '</b></div>';
      });
      h += '</div></div>';
    }

    h += '<div class="dsec"><h4>✨ 통합 캐릭터</h4>'
      + '<div class="dline"><b>' + esc(ch.name) + '</b><span>' + esc(DP.temperNames[v.primary]) + ' × ' + esc(DP.groupMeta[DP.groupOf(v.mbti.base)].name) + '</span></div>'
      + '<p style="font-size:13.5px;color:var(--sub);line-height:1.6;margin-top:6px">' + esc(ch.slogan || '') + '</p>'
      + (ch.powers ? '<ul style="margin-top:8px">' + ch.powers.map(function (p) { return '<li style="font-size:13px;font-weight:700;line-height:1.55">· ' + esc(p) + '</li>'; }).join('') + '</ul>' : '');
    if (ch.mine) h += '<div style="margin-top:8px;font-size:13px;background:var(--terra-l);color:#8C4A31;font-weight:700;border-radius:10px;padding:8px 10px">💣 지뢰 버튼 · ' + esc(ch.mine) + '</div>';
    h += '</div>';

    if (v.promise) h += '<div class="dsec"><h4>✍️ 나의 한마디 약속</h4><div style="background:var(--sand);border-radius:12px;padding:10px 12px;font-size:14px;font-weight:700">' + esc(v.promise) + '</div></div>';

    if (v.type) h += '<div class="dsec"><h4>📖 ' + esc(v.mbti.code) + ' · ' + esc(v.type.name) + '</h4><p style="font-size:13.5px;color:var(--sub);line-height:1.6">' + esc(v.type.desc) + '</p></div>';

    h += '<div class="mact"><button class="ok" type="button" id="detailClose">닫기</button></div>';
    $('detailBody').innerHTML = h;
    $('detailModal').classList.add('show');
    $('detailClose').addEventListener('click', function () { $('detailModal').classList.remove('show'); });
  }
  $('detailModal').addEventListener('click', function (e) { if (e.target === $('detailModal')) $('detailModal').classList.remove('show'); });

  /* ---------------- 조 편성 ---------------- */
  function assignTeams(rs, n, mode) {
    var list = rs.slice();
    var buckets = [];
    var i;
    for (i = 0; i < n; i++) buckets.push([]);
    if (mode === 'similar') {
      list.sort(function (a, b) {
        return (a.charKey < b.charKey ? -1 : a.charKey > b.charKey ? 1 : 0)
          || ((b.temper[b.primary] || 0) - (a.temper[a.primary] || 0))
          || String(a.nick).localeCompare(String(b.nick));
      });
      var size = Math.ceil(list.length / n);
      list.forEach(function (r, idx) { buckets[Math.min(n - 1, Math.floor(idx / size))].push(r); });
    } else {
      /* 균형형: 캐릭터 순서로 정렬 후 뱀(snake) 배치 → 같은 캐릭터가 조마다 고루 퍼짐 */
      list.sort(function (a, b) {
        return (a.charKey < b.charKey ? -1 : a.charKey > b.charKey ? 1 : 0)
          || (a.mode - b.mode)
          || String(a.nick).localeCompare(String(b.nick));
      });
      var idx = 0;
      while (idx < list.length) {
        var round = Math.floor(idx / n);
        var pos = idx % n;
        var team = (round % 2 === 0) ? pos : (n - 1 - pos);
        buckets[team].push(list[idx]);
        idx++;
      }
    }
    return buckets;
  }

  function renderTeams() {
    S.teamsShown = true;
    var rs = rows();
    if (rs.length < 2) {
      $('teamsOut').innerHTML = ''; $('teamsEmpty').classList.remove('hide'); $('teamMeta').textContent = '';
      S.teams = null; return;
    }
    $('teamsEmpty').classList.add('hide');
    var cnt = parseInt($('teamCount').value, 10) || 4;
    var buckets = assignTeams(rs, cnt, S.teamMode);
    S.teams = buckets;
    /* 조 이름 → 참가자 id */
    S.teamOf = {};
    buckets.forEach(function (b, i) { b.forEach(function (r) { S.teamOf[r.id] = (i + 1) + '조'; }); });
    $('teamMeta').textContent = '응답 ' + rs.length + '명 → ' + cnt + '조 (' + (S.teamMode === 'similar' ? '유사형' : '균형형') + ')';
    $('teamsOut').innerHTML = buckets.map(function (b, i) {
      var body = b.length ? b.map(function (r) {
        var ch = r.char || { img: '' };
        return '<li>' + (ch.img ? '<img src="' + ch.img + '" alt="">' : '')
          + '<b>' + esc(r.nick) + '</b>' + (r.group ? '<span class="sm">원 ' + esc(r.group) + '</span>' : '')
          + '<em>' + esc(DP.temp.axes[r.primary].short) + '</em></li>';
      }).join('') : '<li style="color:var(--mute)">빈 조</li>';
      return '<div class="team"><h4>' + (i + 1) + '조 <span>' + b.length + '명</span></h4><ul>' + body + '</ul></div>';
    }).join('');
  }

  /* ---------------- CSV ---------------- */
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    if (/[",\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function downloadCSV() {
    var rs = rows();
    if (!rs.length) { toast('내려받을 응답이 없어요'); return; }
    var head = ['모드', '별명', '조', '조(편성)', 'MBTI 5축 코드', '성향군', 'E-I(%)', 'S-N(%)', 'T-F(%)', 'J-P(%)', 'A-T(%)',
      '자극추구 NS', '위험회피 HA', '사회적민감성 RD', '인내력 P', '자율성 SD', '연대감 C', '자기초월 ST',
      '기질 주축', '캐릭터', '한마디 약속', 'BigFive N', 'BigFive E', 'BigFive O', 'BigFive A', 'BigFive C', '시각', '샘플', '응답ID'];
    var lines = [head.map(csvCell).join(',')];
    rs.forEach(function (r) {
      var a = r.mbti.axes || {}, t = r.temper || {};
      var bf = (r.row.bigfive && r.row.bigfive.domain) ? r.row.bigfive.domain : {};
      var row = [
        r.mode === 180 ? '심층 180' : '빠른 80', r.nick, r.group || '', (S.teamOf && S.teamOf[r.id]) || '',
        r.mbti.code, DP.groupMeta[DP.groupOf(r.mbti.base)].name,
        'E ' + (a.EI == null ? '' : a.EI), 'S ' + (a.SN == null ? '' : a.SN), 'T ' + (a.TF == null ? '' : a.TF),
        'J ' + (a.JP == null ? '' : a.JP), 'A ' + (a.AT == null ? '' : a.AT),
        t.NS, t.HA, t.RD, t.P, t.SD, t.C, t.ST,
        DP.temperNames[r.primary], r.char.name, r.promise || '',
        bf.N == null ? '' : bf.N, bf.E == null ? '' : bf.E, bf.O == null ? '' : bf.O, bf.A == null ? '' : bf.A, bf.C == null ? '' : bf.C,
        r.ts ? new Date(r.ts).toLocaleString('ko-KR') : '', r.isDemo ? '샘플' : '', r.id
      ];
      lines.push(row.map(csvCell).join(','));
    });
    var csv = '\ufeff' + lines.join('\r\n');
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '성향기질_통합캐릭터_' + S.session + '.csv';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1200);
    toast('CSV로 저장했어요 (엑셀에서 바로 열림)');
  }

  /* ---------------- 샘플 6명 ---------------- */
  function mkDemo(d, i) {
    var code = d.base + '-' + d.at;
    var tp = DP.temperPrimary(d.temper);
    var g = DP.groupOf(d.base);
    var ckey = tp.primary.toLowerCase() + '-' + g.toLowerCase();
    var ts = Date.now() - (8 - i) * 60000;
    var payload = {
      v: 1, app: 'dual-persona',
      mode: d.mode === 'deep' ? 180 : 80, modeKey: d.mode,
      nick: d.nick, group: d.group, session: S.session, promise: d.promise,
      ts: ts, isDemo: true,
      mbti: { code: code, base: d.base, at: d.at, axes: d.axes },
      temper: d.temper,
      char: { key: ckey, name: DP.chars[ckey].name }
    };
    if (d.mode === 'deep') payload.bigfive = { domain: d.bf, facet: d.facets || {} };
    return payload;
  }
  function facetDemo(dom, scale) {
    /* 30세부지표 데모 값 (요인 평균에 가깝게) */
    var out = {};
    CARE.ipipFacetOrder.forEach(function (k, idx) {
      var d = CARE.ipipFacets[k].domain;
      var base = dom[d];
      out[k] = Math.max(0, Math.min(100, base + ((idx * 7) % 15) - 7 + (scale || 0)));
    });
    return out;
  }
  var DEMOS = [
    { nick: '민들레', group: '1조', mode: 'quick', base: 'ENFP', at: 'T', promise: '오늘 한 가지는 끝까지 마무리하기',
      axes: { EI: 72, SN: 80, TF: 35, JP: 38, AT: 30 }, temper: { NS: 78, HA: 30, RD: 80, P: 42, SD: 66, C: 74, ST: 70 } },
    { nick: '3번', group: '1조', mode: 'quick', base: 'ISTJ', at: 'A', promise: '인수인계는 세 줄로 적기',
      axes: { EI: 30, SN: 24, TF: 74, JP: 82, AT: 74 }, temper: { NS: 25, HA: 72, RD: 40, P: 80, SD: 78, C: 66, ST: 40 } },
    { nick: '하늘', group: '2조', mode: 'deep', base: 'ENTP', at: 'A', promise: '새 아이디어는 하나만 먼저 실험하기',
      axes: { EI: 70, SN: 76, TF: 72, JP: 30, AT: 64 }, temper: { NS: 82, HA: 35, RD: 45, P: 48, SD: 58, C: 42, ST: 55 },
      bf: { N: 32, E: 74, O: 81, A: 41, C: 52 } },
    { nick: '새벽별', group: '2조', mode: 'deep', base: 'INFJ', at: 'T', promise: '거절할 때는 미안해 말고 한 문장으로',
      axes: { EI: 42, SN: 70, TF: 28, JP: 68, AT: 30 }, temper: { NS: 40, HA: 74, RD: 82, P: 60, SD: 55, C: 80, ST: 78 },
      bf: { N: 68, E: 38, O: 72, A: 79, C: 61 } },
    { nick: '웃음꽃', group: '3조', mode: 'quick', base: 'ESFP', at: 'A', promise: '하루 한 번은 내 이야기 하기',
      axes: { EI: 80, SN: 30, TF: 30, JP: 28, AT: 70 }, temper: { NS: 70, HA: 30, RD: 86, P: 45, SD: 60, C: 80, ST: 52 } },
    { nick: '느티나무', group: '3조', mode: 'quick', base: 'ISTP', at: 'T', promise: '조심스러울 때는 동료에게 한 번만 물어보기',
      axes: { EI: 34, SN: 32, TF: 68, JP: 30, AT: 36 }, temper: { NS: 42, HA: 74, RD: 30, P: 58, SD: 52, C: 38, ST: 44 } }
  ];
  function addDemos() {
    var jobs = DEMOS.map(function (d, i) {
      var payload = mkDemo(d, i);
      if (d.mode === 'deep') payload.bigfive.facet = facetDemo(d.bf, 0);
      return putRow('demo-' + (i + 1), payload);
    });
    return Promise.all(jobs);
  }
  function removeDemos() {
    var keys = rows().filter(function (r) { return r.isDemo; }).map(function (r) { return r.id; });
    if (!keys.length) { toast('지울 샘플이 없어요'); return Promise.resolve(); }
    return Promise.all(keys.map(function (k) { return del('responses/' + encodeURIComponent(k)); }))
      .then(function () { toast('샘플 ' + keys.length + '명을 지웠어요'); S.teamsShown = false; S.teams = null; $('teamsOut').innerHTML = ''; $('teamsEmpty').classList.remove('hide'); $('teamMeta').textContent = ''; fetchRows(true); });
  }

  /* ---------------- QR ---------------- */
  function drawQR(text, size) {
    var box = $('qrBox'); box.innerHTML = '';
    var q = qrcode(0, 'M'); q.addData(text); q.make();
    var n = q.getModuleCount(), margin = 4, total = n + margin * 2;
    var cell = Math.floor(size / total), px = cell * total;
    var cv = document.createElement('canvas'); cv.width = px; cv.height = px;
    var ctx = cv.getContext('2d');
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, px, px);
    ctx.fillStyle = '#1F2E2B';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (q.isDark(r, c)) ctx.fillRect((c + margin) * cell, (r + margin) * cell, cell, cell);
    box.appendChild(cv);
    $('qrUrl').textContent = text;
  }
  $('qrBtn').addEventListener('click', function () {
    drawQR(participantUrl(), Math.min(320, window.innerWidth - 120));
    $('qrModal').classList.add('show');
  });
  $('qrClose').addEventListener('click', function () { $('qrModal').classList.remove('show'); });
  $('qrCopy').addEventListener('click', function () {
    var url = participantUrl();
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(function () { toast('주소를 복사했어요'); }, function () { toast(url); });
    else toast(url);
  });

  /* ---------------- 세션 / 이벤트 ---------------- */
  $('applySession').addEventListener('click', function () {
    var v = ($('sessionCode').value || '').trim();
    if (!/^[A-Za-z0-9_-]{2,32}$/.test(v)) { toast('세션 코드는 영문·숫자·-·_ 2~32자로 입력해 주세요'); return; }
    S.session = v; saveSession(); S.rows = {}; S.teams = null; S.teamsShown = false; $('teamsOut').innerHTML = ''; $('teamsEmpty').classList.remove('hide'); $('teamMeta').textContent = '';
    connect(); toast('세션 ' + v + ' 로 연결했어요');
  });
  $('sessionCode').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('applySession').click(); });
  $('newSession').addEventListener('click', function () {
    fetch(FB + '/dual_sessions.json?shallow=true').then(function (r) { return r.json(); }).then(function (data) {
      var keys = data ? Object.keys(data) : [];
      var d = new Date();
      var prefix = pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-';
      var letter = 'A';
      for (var i = 0; i < 26; i++) {
        var cand = prefix + String.fromCharCode(65 + i);
        if (cand === S.session) continue;
        if (keys.indexOf(cand) < 0) { letter = String.fromCharCode(65 + i); break; }
      }
      var next = prefix + letter;
      ask('새 세션을 열까요?', '새 세션 코드: <b>' + esc(next) + '</b><br>지금 세션(<b>' + esc(S.session) + '</b>)의 응답은 그대로 남고, 화면만 새 세션으로 바뀝니다.', '새 세션 열기', function () {
        S.session = next; saveSession(); $('sessionCode').value = next; S.rows = {}; S.teams = null; S.teamsShown = false; $('teamsOut').innerHTML = ''; $('teamsEmpty').classList.remove('hide'); $('teamMeta').textContent = '';
        connect(); toast('새 세션 ' + next + ' 시작');
      });
    }).catch(function () {
      var next = todayCode('B');
      S.session = next; saveSession(); $('sessionCode').value = next; connect(); toast('새 세션 ' + next + ' 시작');
    });
  });
  $('refreshBtn').addEventListener('click', function () { fetchRows().then(function () { toast('새로고침했어요'); }); });

  ['fSearch', 'fMode', 'fChar', 'fTeam'].forEach(function (id) {
    $(id).addEventListener('input', function () { renderCards(rows()); });
    $(id).addEventListener('change', function () { renderCards(rows()); });
  });
  $('clearFilter').addEventListener('click', function () {
    $('fSearch').value = ''; $('fMode').value = ''; $('fChar').value = ''; $('fTeam').value = '';
    renderCards(rows());
  });

  Array.prototype.forEach.call(document.querySelectorAll('#teamMode button'), function (b) {
    b.addEventListener('click', function () {
      Array.prototype.forEach.call(document.querySelectorAll('#teamMode button'), function (x) { x.classList.remove('on'); });
      b.classList.add('on'); S.teamMode = b.getAttribute('data-mode');
      if (S.teamsShown) renderTeams();
    });
  });
  $('teamCount').addEventListener('change', function () { if (S.teamsShown) renderTeams(); });
  $('teamBtn').addEventListener('click', function () {
    if (rows().length < 2) { toast('응답이 2명 이상이어야 조 편성이 됩니다'); return; }
    renderTeams(); toast('조를 편성했어요 (' + (S.teamMode === 'similar' ? '유사형' : '균형형') + ')');
  });

  $('csvBtn').addEventListener('click', downloadCSV);
  $('demoBtn').addEventListener('click', function () {
    ask('샘플 6명을 넣을까요?', '대시보드 점검용 <b>가짜 응답</b>입니다. "샘플" 표시가 붙습니다.<br>세션: <b>' + esc(S.session) + '</b>', '넣기', function () {
      addDemos().then(function () { toast('샘플 6명을 넣었어요'); fetchRows(true); })
        .catch(function (e) { toast('넣지 못했어요: ' + e.message); });
    });
  });
  $('demoDelBtn').addEventListener('click', function () {
    ask('샘플만 지울까요?', '이 세션의 <b>샘플 응답</b>만 골라 삭제합니다. 실제 참가자 응답은 그대로 남아요.', '샘플 삭제', function () {
      removeDemos().catch(function (e) { toast('지우지 못했어요: ' + e.message); });
    });
  });
  $('delAllBtn').addEventListener('click', function () {
    ask('이 세션 응답을 모두 지울까요?', '세션 <b>' + esc(S.session) + '</b>의 응답 <b>' + rows().length + '건</b>이 삭제됩니다. 되돌릴 수 없어요.', '전체 삭제', function () {
      del('responses').then(function () {
        S.rows = {}; S.teams = null; S.teamsShown = false; $('teamsOut').innerHTML = ''; $('teamsEmpty').classList.remove('hide'); $('teamMeta').textContent = '';
        renderAll(); toast('세션 응답을 모두 지웠어요');
      }).catch(function (e) { toast('지우지 못했어요: ' + e.message); });
    });
  });

  /* ---------------- 시작 ---------------- */
  function start() {
    $('app').classList.remove('hide');
    loadSession();
    $('sessionCode').value = S.session;
    connect();
  }
  (function boot() {
    var ok = false;
    try { ok = sessionStorage.getItem(UNLOCK_KEY) === '1'; } catch (e) {}
    if (ok) { $('lock').classList.add('hide'); start(); }
    else { $('pw').focus(); }
  })();
})();
