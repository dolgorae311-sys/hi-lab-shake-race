/* ============================================================================
   돌봄소통 통합 기질검사 · 채점 + 문장 생성 엔진
   참가자(index.html)와 강사 대시보드(admin.html)가 함께 쓴다.
   ========================================================================== */
window.CARE = window.CARE || {};

(function () {
  'use strict';

  /* ---------------- 채점 ---------------- */
  function lvl(p) { return p >= 67 ? 'high' : (p <= 33 ? 'low' : 'mid'); }
  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }

  CARE.scoreTCI = function (ans) {
    if (!ans || ans.length !== CARE.tciQuestions.length) return null;
    var sum = {}, cnt = {};
    CARE.tciQuestions.forEach(function (q, i) {
      var v = ans[i];
      if (!v) { sum[q.t] = null; return; }
      if (sum[q.t] === null) return;
      var eff = q.rev ? (6 - v) : v;
      sum[q.t] = (sum[q.t] || 0) + eff;
      cnt[q.t] = (cnt[q.t] || 0) + 1;
    });
    var keys = Object.keys(CARE.tciTraits);
    for (var i = 0; i < keys.length; i++) { if (sum[keys[i]] == null) return null; }
    var scores = {}, pct = {}, level = {};
    keys.forEach(function (k) {
      scores[k] = sum[k];                        // 4 ~ 20
      pct[k] = Math.round((sum[k] - 4) / 16 * 100);
      level[k] = lvl(pct[k]);
    });
    var t4 = CARE.tciTraitsOrder.map(function (k) { return pct[k]; });
    var max = Math.max.apply(null, t4), min = Math.min.apply(null, t4);
    var primary = 'BAL';
    if (max - min >= 12) {
      var best = null;
      CARE.tciTraitsOrder.forEach(function (k) { if (best === null || pct[k] > pct[best]) best = k; });
      primary = best;
    }
    var second = null;
    CARE.tciTraitsOrder.forEach(function (k) {
      if (k === primary) return;
      if (second === null || pct[k] > pct[second]) second = k;
    });
    var c3 = CARE.tciCharOrder.map(function (k) { return pct[k]; });
    var charKey = CARE.tciCharOrder[c3.indexOf(Math.max.apply(null, c3))];
    var charAvg = Math.round((pct.SD + pct.C + pct.ST) / 3);
    return {
      scores: scores, pct: pct, level: level,
      primary: primary, secondary: second, charKey: charKey, charAvg: charAvg,
      engine: CARE.tciEngines[primary],
      char: CARE.tciChars[charKey]
    };
  };

  CARE.scoreMBTI = function (ans) {
    if (!ans || ans.length !== CARE.mbtiQuestions.length) return null;
    var L = {}, R = {};
    CARE.mbtiAxes.forEach(function (a) { L[a.key] = 0; R[a.key] = 0; });
    for (var i = 0; i < ans.length; i++) {
      var v = ans[i];
      if (!v) return null;
      var q = CARE.mbtiQuestions[i];
      var a = null;
      CARE.mbtiAxes.forEach(function (x) { if (x.key === q.axis) a = x; });
      if (!a) continue;
      if (q.dir === a.left) { L[a.key] += v; R[a.key] += (6 - v); }
      else { R[a.key] += v; L[a.key] += (6 - v); }
    }
    var letters = '', pct = {}, detail = [];
    CARE.mbtiAxes.forEach(function (a) {
      var tot = L[a.key] + R[a.key];
      var lp = Math.round(L[a.key] / tot * 100);
      var rp = 100 - lp;
      var pick = lp >= rp ? a.left : a.right;
      letters += pick;
      pct[a.left] = lp; pct[a.right] = rp;
      detail.push({ key: a.key, left: a.left, right: a.right, leftName: a.leftName, rightName: a.rightName,
                    leftDesc: a.leftDesc, rightDesc: a.rightDesc,
                    pick: pick, pct: pick === a.left ? lp : rp, leftPct: lp, rightPct: rp });
    });
    var base = letters.slice(0, 4);
    var at = letters[4], cs = letters[5];
    var t16 = CARE.mbti16[base] || null;
    return {
      code6: base + '-' + at + cs, base: base, at: at, cs: cs,
      pct: pct, detail: detail, type16: t16,
      atInfo: CARE.mbtiAT[at], csInfo: CARE.mbtiCS[cs],
      comboTip: CARE.mbtiComboTips[at + cs]
    };
  };

  CARE.scoreDiSC = function (ans) {
    if (!ans || ans.length !== CARE.discQuestions.length) return null;
    var counts = { D: 0, i: 0, S: 0, C: 0 };
    for (var i = 0; i < ans.length; i++) {
      var t = ans[i];
      if (!t || !(t in counts)) return null;
      counts[t]++;
    }
    var order = CARE.discOrder.slice().sort(function (a, b) { return counts[b] - counts[a]; });
    var total = CARE.discQuestions.length;
    var pct = {};
    CARE.discOrder.forEach(function (k) { pct[k] = Math.round(counts[k] / total * 100); });
    return {
      counts: counts, pct: pct, tie: counts[order[0]] === counts[order[1]],
      primary: order[0], secondary: order[1],
      primaryInfo: CARE.discTypes[order[0]], secondaryInfo: CARE.discTypes[order[1]]
    };
  };

  /* ---------------- 문장 생성 ---------------- */
  function pickNickname(t, m, d) {
    var P = t.pct, at = m.at, dp = d.primary;
    if (P.HA >= 67 && P.RD >= 67 && (at === 'T' || dp === 'S')) return '조용한 과부하형';
    if (P.HA >= 67 && P.P >= 67 && dp === 'S') return '혼자 버티는 걱정 뭉치';
    if (P.RD >= 67 && dp === 'i') return '다 받아 주는 마음 창고';
    if (P.NS >= 67 && dp === 'D') return '앞장서는 돌파 탐색가';
    if (P.NS >= 67 && dp === 'i') return '분위기 살리는 새로움 장이';
    if (P.P >= 67 && dp === 'S') return '말없이 다 해 두는 버팀목';
    if (P.P >= 67 && dp === 'C') return '끝까지 확인하는 완결형';
    if (P.NS >= 67) return '조용한 아이디어 수집가';
    if (dp === 'D' && P.HA < 34) return '직진하는 해결사';
    if (dp === 'S' && P.RD >= 67) return '말없는 돌봄 손';
    if (dp === 'C' && P.HA >= 67) return '미리 다 확인하는 대비형';
    if (dp === 'S' && P.HA >= 50) return '조심스러운 곁지기';
    if (dp === 'i' && P.NS < 50) return '익숙함이 편한 온기형';
    if (dp === 'C' && P.SD >= 67) return '스스로 정리하는 기준형';
    if (dp === 'D' && P.P >= 67) return '끝까지 미는 추진형';
    if (dp === 'D') return '밀고 가는 추진형';
    if (dp === 'i') return '사람 곁의 온기형';
    if (dp === 'S') return '조용한 곁지기형';
    return '정확한 기준형';
  }

  var BADGES = [
    { name: '번아웃 주의', hint: '혼자 다 떠안는 구조예요. 업무 하나를 강사가 명시적으로 덜어 주세요.',
      when: function (t, m, d) { return t.pct.HA >= 67 && t.pct.RD >= 67 && t.pct.P >= 67; } },
    { name: '감정 소진 주의', hint: '서운함·불안을 삼키는 편이에요. "요즘 어떤 게 제일 힘들어요?"로 먼저 물어보세요.',
      when: function (t, m, d) { return t.pct.RD >= 67 && d.primary === 'S'; } },
    { name: '갈등 회피 주의', hint: '갈등을 피해 쌓아 두는 편이에요. 작은 갈등부터 말로 꺼내게 도와주세요.',
      when: function (t, m, d) { return t.pct.HA >= 67 && (d.primary === 'S' || d.primary === 'i') && m.at === 'T'; } },
    { name: '결정 지연 주의', hint: '결정을 미루는 편이에요. 선택지를 2개로 줄여 주면 바로 정해요.',
      when: function (t, m, d) { return t.pct.HA >= 67 && t.pct.SD < 50; } },
    { name: '속도 충돌 주의', hint: '빠르게 밀지만 지적을 오래 기억해요. 피드백은 짧고 구체적으로.',
      when: function (t, m, d) { return d.primary === 'D' && (t.pct.RD >= 67 || m.at === 'T'); } },
    { name: '과부하 위험', hint: '끝까지 버티는 편이에요. "오늘은 여기까지"를 허락해 주세요.',
      when: function (t, m, d) { return t.pct.P >= 67 && d.primary === 'S' && t.pct.HA >= 50; } },
    { name: '혼자 삭임 주의', hint: '말없이 삭히는 편이에요. 1:1로 짧게, 한 번에 하나만 물어보세요.',
      when: function (t, m, d) { return m.pct.E <= 33 && m.at === 'T' && d.primary === 'S'; } },
    { name: '변화 피로 주의', hint: '새로운 변경에 오래 적응이 필요해요. 바뀌는 건 하루 전에 알려 주세요.',
      when: function (t, m, d) { return t.pct.HA >= 67 && t.pct.NS <= 33; } }
  ];

  function badgesOf(t, m, d) {
    var out = [];
    BADGES.forEach(function (b) { if (out.length < 2 && b.when(t, m, d)) out.push({ name: b.name, hint: b.hint }); });
    if (!out.length) {
      out.push({ name: '안정형', hint: '두드러진 위험 신호는 없어요. 평소처럼 신뢰를 쌓아 가면 됩니다.' });
    }
    return out;
  }

  CARE.describe = function (r) {
    var t = r.tci, m = r.mbti, d = r.disc;
    var o = { ok: !!(t && m && d), tci: t, mbti: m, disc: d };
    if (t) {
      o.engineName = t.engine.name;
      o.engineNick = t.engine.nick;
      o.engineLine = t.engine.line;
      o.charName = t.char.name;
      o.charNick = t.char.nick;
      o.charLine = t.char.line;
      o.comboText = (CARE.tciCombos[t.primary] || CARE.tciCombos.BAL)[t.charKey];
      o.energy = {
        gain: t.engine.line.split('. ')[0] + '.',
        gainMore: m ? CARE.txt.gainEI[m.pct.E >= 50 ? 'E' : 'I'] : '',
        drain: t.engine.drain,
        recharge: (d ? CARE.txt.rechargeDisc[d.primary] : '') + (t.engine.recharge ? ' / ' + t.engine.recharge : '')
      };
      o.elderStrength = t.engine.strength;
      o.elderSignal = CARE.txt.elderSignal[t.primary] || CARE.txt.elderSignal.BAL;
      o.elderOops = t.engine.elderOops || t.engine.oops;
      o.colleagueLine = t.engine.colleagueLine;
      /* 비슷한 어르신 팁 — 나와 반대/유사 기질 순서로 */
      o.elderTips = CARE.tciElderTips.slice().sort(function (a, b) {
        return (a.key === t.primary ? -1 : 0) - (b.key === t.primary ? -1 : 0);
      }).slice(0, 2);
    }
    if (m) {
      o.mbtiCode6 = m.code6;
      o.mbtiBase = m.base;
      o.mbtiTitle = m.type16 ? m.type16.title : '';
      o.mbtiSummary = m.type16 ? m.type16.summary : '';
      o.mbtiBody = m.type16 ? m.type16.body : '';
      o.mbtiPeer = m.type16 ? m.type16.peer : '';
      o.mbtiElder = m.type16 ? m.type16.elder : '';
      o.atText = m.atInfo;
      o.csText = m.csInfo;
      o.comboTip = m.comboTip;
    }
    if (d) {
      o.discPrimary = d.primary;
      o.discSecondary = d.secondary;
      o.discTitle = d.tie
        ? d.primaryInfo.name + '(' + d.primary + ')·' + d.secondaryInfo.name + '(' + d.secondary + ') 복합'
        : d.primaryInfo.name + '(' + d.primary + ')';
      o.discLine = d.primaryInfo.line;
      o.discTalk = d.primaryInfo.talk;
      o.discOops = d.primaryInfo.oops;
      o.discStrength = d.primaryInfo.strength;
      o.discSay = CARE.discSayTable[d.primary];
    }

    if (t && m && d) {
      var T = CARE.txt;
      var ha = t.level.HA, rd = t.level.RD, pp = t.level.P;
      o.nickname = pickNickname(t, m, d);
      o.badges = badgesOf(t, m, d);

      var inner = T.innerHa[ha] + ' ' + T.innerRd[rd];
      var outer = T.outer[m.pct.E >= 50 ? 'E' : 'I'][d.primary] + T.atTail[m.at];
      var workKey;
      if (t.pct.P >= 67) workKey = T.work.high[m.pct.J >= 50 ? 'J' : 'P'];
      else if (t.pct.P <= 33) workKey = T.work.low[m.pct.J >= 50 ? 'J' : 'P'];
      else workKey = T.work.mid;
      o.identity = [
        inner + ' 사람이에요.',
        outer + ' ' + workKey + ' 사람이에요.',
        '그래서 붙인 별명은 「' + o.nickname + '」 — ' + t.engine.line
      ];
      o.identityOneLine = o.nickname + ' · ' + T.innerRd[rd] + ' ' + workKey + ' 사람';

      /* 동료가 해 주면 좋은 말 3개 */
      var base = T.peerAsk[d.primary].slice();
      var ask = [base[0]];
      if (t.pct.RD >= 67) ask.push(T.peerAskExtra.RD);
      else if (t.pct.HA >= 67) ask.push(T.peerAskExtra.HA);
      else if (m.at === 'T') ask.push(T.peerAskExtra.T);
      base.forEach(function (x) { if (ask.length < 3 && ask.indexOf(x) < 0) ask.push(x); });
      o.peerAsk = ask.slice(0, 3);

      /* 실전 대사 */
      o.peerScripts = T.peerScripts.map(function (s) {
        var l = s.lines[d.primary];
        return { title: s.title, bad: l.bad, good: l.good };
      });
      o.elderScripts = T.elderScripts.map(function (s) {
        var l = s.lines[d.primary];
        return { title: s.title, react: s.react[t.primary] || s.react.BAL, bad: l.bad, good: l.good };
      });
      o.switchLines = T.switchTargets.map(function (s) {
        return { who: s.who, principle: s.principle, line: s.lines[d.primary] };
      });

      /* 강사용 */
      var q = 'BAL';
      if (t.pct.HA >= 67) q = 'HA';
      else if (t.pct.RD >= 67) q = 'RD';
      else if (t.pct.P >= 67) q = 'P';
      else if (t.pct.NS >= 67) q = 'NS';
      else if (t.pct.SD < 50) q = 'SD';
      o.coach = {
        open: T.coachOpen[d.primary] + (t.pct.HA >= 67 ? ' 지적은 사람이 아니라 일로, 먼저 "잘하고 있다"를 붙이세요.' : ''),
        praise: (t.pct.HA >= 67 || m.at === 'T') ? T.coachPraiseSoft[d.primary] : T.coachPraise[d.primary],
        advice: T.coachAdvice[d.primary],
        teamTip: T.teamTip[d.primary] + (t.pct.HA >= 67 ? ' 역할을 먼저 정해 주면 훨씬 편해해요.' : ''),
        question: T.coachQuestion[q],
        badgeHints: o.badges.map(function (b) { return b.name + ' — ' + b.hint; })
      };
      o.summary = 'TCI ' + t.engine.name + ' / MBTI ' + m.code6 + ' / DiSC ' + d.primary + '·' + d.secondary;
    }
    return o;
  };

  /* 저장된 요약(Firebase 응답)을 다시 계산 가능한 형태로 되살린다 */
  CARE.rehydrate = function (row) {
    if (!row || !row.tci || !row.mbti || !row.disc) return null;
    var t = row.tci, m = row.mbti, d = row.disc;
    var level = {}, scores = {};
    Object.keys(CARE.tciTraits).forEach(function (k) {
      var v = typeof t.pct[k] === 'number' ? t.pct[k] : 0;
      level[k] = lvl(v); scores[k] = null;
    });
    var tci = {
      pct: t.pct, scores: scores, level: level,
      primary: t.primary || 'BAL', secondary: null,
      charKey: t.charKey || 'C',
      charAvg: Math.round(((t.pct.SD || 0) + (t.pct.C || 0) + (t.pct.ST || 0)) / 3),
      engine: CARE.tciEngines[t.primary] || CARE.tciEngines.BAL,
      char: CARE.tciChars[t.charKey] || CARE.tciChars.C
    };
    var code6 = m.code6 || '';
    var base = code6.slice(0, 4);
    var at = code6.charAt(5), cs = code6.charAt(6);
    var mbti = {
      code6: code6, base: /^[EI][SN][TF][JP]$/.test(base) ? base : 'XXXX', at: at || 'A', cs: cs || 'C',
      pct: m.pct || {}, detail: [],
      type16: CARE.mbti16[base] || null,
      atInfo: CARE.mbtiAT[at] || CARE.mbtiAT.A,
      csInfo: CARE.mbtiCS[cs] || CARE.mbtiCS.C,
      comboTip: CARE.mbtiComboTips[(at || 'A') + (cs || 'C')]
    };
    var counts = d.counts || {};
    var primary = d.primary || 'S', secondary = d.secondary || 'C';
    var disc = {
      counts: counts, pct: d.pct || {},
      tie: (counts[primary] || 0) === (counts[secondary] || 0),
      primary: primary, secondary: secondary,
      primaryInfo: CARE.discTypes[primary] || CARE.discTypes.S,
      secondaryInfo: CARE.discTypes[secondary] || CARE.discTypes.C
    };
    return { tci: tci, mbti: mbti, disc: disc };
  };

  CARE.describeRow = function (row) {
    var r = CARE.rehydrate(row);
    return r ? CARE.describe(r) : null;
  };

  /* ---------------- 강사 대시보드 도우미 ---------------- */
  CARE.avgOf = function (rows, fn) {
    if (!rows.length) return 0;
    var s = 0; rows.forEach(function (r) { s += fn(r) || 0; });
    return Math.round(s / rows.length);
  };

  CARE.insights = function (rows) {
    var out = [], n = rows.length;
    if (!n) return out;
    function share(pred) { var c = 0; rows.forEach(function (r) { if (pred(r)) c++; }); return c / n; }
    var haHi = share(function (r) { return r.tci.pct.HA >= 67; });
    var rdHi = share(function (r) { return r.tci.pct.RD >= 67; });
    var dD = share(function (r) { return r.disc.primary === 'D'; });
    var dC = share(function (r) { return r.disc.primary === 'C'; });
    var dI = share(function (r) { return r.disc.primary === 'i'; });
    var dS = share(function (r) { return r.disc.primary === 'S'; });
    var stAvg = CARE.avgOf(rows, function (r) { return r.tci.pct.ST; });
    var sdAvg = CARE.avgOf(rows, function (r) { return r.tci.pct.SD; });
    if (haHi >= 0.5 && rdHi >= 0.5) out.push('위험회피(HA)·사회적 민감성(RD)이 높은 분이 절반 이상이에요. 변화나 갑작스러운 지적에 지치기 쉬운 팀이니, 변경은 하루 전에 예고하고 피드백은 "일"에 대해서만 짧게 하세요.');
    else if (haHi >= 0.4) out.push('위험회피(HA)가 높은 분이 많아요. "괜찮아요"보다 구체적인 시간·순서를 알려 주는 편이 안심이 됩니다.');
    else if (rdHi >= 0.4) out.push('사회적 민감성(RD)이 높은 분이 많아요. 서로 눈치를 보느라 하고 싶은 말을 못 할 수 있으니, 돌아가며 한마디씩 말하는 자리를 넣어 주세요.');
    if (dD <= 0.2) out.push('주도형(D)이 적어 빠른 결정·갈등 정리 역할이 비어 있을 수 있어요. 조장을 정할 때 "결론 내는 역할"을 따로 붙여 주세요.');
    if (dS >= 0.4) out.push('안정형(S)이 많아 서로 양보하다 결론이 늦어질 수 있어요. "이번엔 이렇게 정하고 갑니다"라고 한 번 끊어 주세요.');
    if (dC >= 0.4) out.push('신중형(C)이 많아 근거는 탄탄하지만 "일단 해 보자"가 늦어질 수 있어요. 5분 안에 결정하는 규칙을 두세요.');
    if (dI >= 0.4) out.push('사교형(i)이 많아 분위기는 좋지만 마무리·점검이 비기 쉬워요. 끝나기 5분 전 "확인 타임"을 꼭 넣으세요.');
    if (stAvg <= 45) out.push('자기초월(ST) 평균이 낮아요. 이 일이 누구에게 어떤 도움이 되는지 5분 나누면 에너지가 다시 붙습니다.');
    if (sdAvg <= 45) out.push('자율성(SD) 평균이 낮아요. 지시가 많으면 쉽게 지칩니다. "이건 네가 정해"라고 넘겨 주는 일을 하나씩 만드세요.');
    if (!out.length) out.push('분포가 고르게 섞여 있어요. 유형이 한쪽으로 몰리지 않으니 조를 섞으면 서로의 빈 곳을 채우기 좋아요.');
    return out.slice(0, 5);
  };

  /* 조 편성: mode 'balance' | 'similar' — 인원이 고르게 나뉘도록 배정 */
  CARE.teamAssign = function (rows, teamCount, mode) {
    var cnt = Math.max(2, Math.min(8, teamCount || 4));
    var teams = [];
    for (var i = 0; i < cnt; i++) teams.push([]);
    var list = rows.slice();
    if (mode === 'similar') {
      list.sort(function (a, b) {
        var ka = a.disc.primary + a.tci.primary, kb = b.disc.primary + b.tci.primary;
        return ka < kb ? -1 : (ka > kb ? 1 : 0);
      });
      var cap = Math.ceil(list.length / cnt), t = 0;
      list.forEach(function (r) {
        if (teams[t].length >= cap && t < cnt - 1) t++;
        teams[t].push(r);
      });
    } else {
      /* 유형이 번갈아 나오도록 순서를 섞고, 1명씩 돌아가며 배정 */
      var groups = {};
      list.forEach(function (r) { (groups[r.disc.primary] = groups[r.disc.primary] || []).push(r); });
      var order = [], guard = 0;
      while (order.length < list.length && guard < 5000) {
        var added = false;
        CARE.discOrder.forEach(function (k) {
          if (groups[k] && groups[k].length) { order.push(groups[k].shift()); added = true; }
        });
        if (!added) break;
        guard++;
      }
      order.forEach(function (r) {
        var best = 0, bestScore = 1e9;
        teams.forEach(function (t, ti) {
          var same = 0;
          t.forEach(function (x) {
            if (x.disc.primary === r.disc.primary) same += 1.0;
            if (x.tci.primary === r.tci.primary) same += 0.5;
          });
          var sc = t.length * 1.6 + same;
          if (sc < bestScore) { bestScore = sc; best = ti; }
        });
        teams[best].push(r);
      });
    }
    return teams;
  };

  /* CSV */
  CARE.toCSV = function (rows) {
    var head = ['별명', '조', '제출시각', 'TCI 기질유형', 'NS', 'HA', 'RD', 'P', 'SD', 'C(연대감)', 'ST',
                'MBTI 6글자', 'DiSC 주유형', 'DiSC 부유형', '케어배지', '한 줄 정체', '코칭 핵심', '데모'];
    function esc(v) {
      var s = String(v == null ? '' : v);
      if (/[",\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
      return s;
    }
    var lines = [head.map(esc).join(',')];
    rows.forEach(function (r) {
      var desc = CARE.describe({ tci: r.tci, mbti: r.mbti, disc: r.disc });
      lines.push([
        r.nick || '익명', r.group || '', r.ts ? new Date(r.ts).toLocaleString('ko-KR') : '',
        desc.engineName || '', r.tci.pct.NS, r.tci.pct.HA, r.tci.pct.RD, r.tci.pct.P,
        r.tci.pct.SD, r.tci.pct.C, r.tci.pct.ST,
        r.mbti.code6, r.disc.primary, r.disc.secondary,
        (desc.badges || []).map(function (b) { return b.name; }).join(' / '),
        desc.identityOneLine || '', (desc.coach ? desc.coach.advice : ''),
        r.isDemo ? '샘플' : '실제'
      ].map(esc).join(','));
    });
    return '\ufeff' + lines.join('\r\n');
  };

  /* 응답(제출) 객체 정리 — Firebase에 넣을 요약본 */
  CARE.toPayload = function (r, meta) {
    var desc = CARE.describe(r);
    return {
      nick: (meta.nick || '익명').slice(0, 20),
      group: (meta.group || '').slice(0, 12),
      ts: Date.now(),
      isDemo: !!meta.isDemo,
      tci: { pct: r.tci.pct, primary: r.tci.primary, charKey: r.tci.charKey, engine: r.tci.engine.name },
      mbti: { code6: r.mbti.code6, pct: r.mbti.pct },
      disc: { primary: r.disc.primary, secondary: r.disc.secondary, counts: r.disc.counts },
      nickname: desc.nickname || '',
      badges: (desc.badges || []).map(function (b) { return b.name; }),
      promise: (meta.promise || '').slice(0, 120)
    };
  };
})();
