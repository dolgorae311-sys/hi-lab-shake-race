/* ============================================================================
   심층 기질 · 소통 진단 (IPIP-NEO-120) · 채점 + 통합 해석 엔진
   - 참가자(index.html)와 강사 대시보드(admin.html)가 함께 쓴다.
   - IPIP-NEO-120 공식 채점: plus 그대로 / minus (6 - 응답)
   - 30세부지표(4문항, 4~20) · 5요인(24문항, 24~120) → 0~100 환산
   - 30세부지표 → TCI 7축 · MBTI 6축(64형) · DiSC 4행동 스타일 통합 매핑
   ========================================================================== */
window.CARE = window.CARE || {};

(function () {
  'use strict';

  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
  function lvl(p) { return p >= 67 ? 'high' : (p <= 33 ? 'low' : 'mid'); }
  function mean(arr) {
    var s = 0;
    for (var i = 0; i < arr.length; i++) s += arr[i];
    return Math.round(s / arr.length);
  }
  function josa(word, withB, noB) {
    var s = String(word == null ? '' : word);
    var c = s.charCodeAt(s.length - 1);
    if (!(c >= 0xAC00 && c <= 0xD7A3)) return withB;
    return ((c - 0xAC00) % 28) ? withB : noB;
  }
  function unq(s) { return String(s == null ? '' : s).replace(/^"|"$/g, ''); }

  CARE.LEVEL_LABEL = { high: '높음', mid: '중간', low: '낮음' };
  CARE.lvl = lvl;

  /* ---------------- IPIP-NEO-120 채점 ---------------- */
  function finishIPIP(fSum, dSum) {
    var fPct = {}, fLvl = {}, dPct = {}, dLvl = {}, resource = {};
    CARE.ipipFacetOrder.forEach(function (k) {
      fPct[k] = clamp(Math.round((fSum[k] - 4) / 16 * 100), 0, 100);
      fLvl[k] = lvl(fPct[k]);
      resource[k] = CARE.ipipFacets[k].domain === 'N' ? (100 - fPct[k]) : fPct[k];
    });
    CARE.ipipDomainOrder.forEach(function (k) {
      dPct[k] = clamp(Math.round((dSum[k] - 24) / 96 * 100), 0, 100);
      dLvl[k] = lvl(dPct[k]);
    });
    var order = CARE.ipipFacetOrder;
    var idxOf = function (k) { return order.indexOf(k); };
    var strengths = order.slice().sort(function (a, b) {
      return (resource[b] - resource[a]) || (idxOf(a) - idxOf(b));
    }).slice(0, 5);
    var cautions = order.slice().sort(function (a, b) {
      return (resource[a] - resource[b]) || (idxOf(a) - idxOf(b));
    }).slice(0, 3);
    return {
      complete: true,
      n: 120,
      facetSum: fSum, facetPct: fPct, facetLevel: fLvl,
      domainSum: dSum, domainPct: dPct, domainLevel: dLvl,
      resource: resource, strengths: strengths, cautions: cautions
    };
  }

  CARE.scoreIPIP = function (ans) {
    var Q = CARE.ipipQuestions;
    if (!ans || ans.length !== Q.length) return null;
    var fSum = {}, dSum = {};
    CARE.ipipFacetOrder.forEach(function (k) { fSum[k] = 0; });
    CARE.ipipDomainOrder.forEach(function (k) { dSum[k] = 0; });
    for (var i = 0; i < Q.length; i++) {
      var v = Number(ans[i]);
      if (!(v >= 1 && v <= 5)) return null;
      var q = Q[i];
      var eff = q.k === 'plus' ? v : (6 - v);
      fSum[q.fk] += eff;
      dSum[q.d] += eff;
    }
    return finishIPIP(fSum, dSum);
  };

  CARE.hydrateIPIP = function (stored) {
    if (!stored || !stored.facetPct || !stored.domainPct) return null;
    var fSum = {}, dSum = {}, fPct = {}, dPct = {};
    var i, k;
    for (i = 0; i < CARE.ipipFacetOrder.length; i++) {
      k = CARE.ipipFacetOrder[i];
      if (typeof stored.facetPct[k] !== 'number') return null;
      fPct[k] = clamp(Math.round(stored.facetPct[k]), 0, 100);
      // 합은 있으면 그대로, 없으면 백분율에서 역산
      fSum[k] = (stored.facetSum && typeof stored.facetSum[k] === 'number')
        ? stored.facetSum[k] : Math.round(4 + fPct[k] / 100 * 16);
    }
    for (i = 0; i < CARE.ipipDomainOrder.length; i++) {
      k = CARE.ipipDomainOrder[i];
      if (typeof stored.domainPct[k] !== 'number') return null;
      dPct[k] = clamp(Math.round(stored.domainPct[k]), 0, 100);
      dSum[k] = (stored.domainSum && typeof stored.domainSum[k] === 'number')
        ? stored.domainSum[k] : Math.round(24 + dPct[k] / 100 * 96);
    }
    var out = finishIPIP(fSum, dSum);
    // 저장된 pct 를 우선(반올림 재계산 오차 방지)
    CARE.ipipFacetOrder.forEach(function (k) { out.facetPct[k] = fPct[k]; out.facetLevel[k] = lvl(fPct[k]); });
    CARE.ipipDomainOrder.forEach(function (k) { out.domainPct[k] = dPct[k]; out.domainLevel[k] = lvl(dPct[k]); });
    out.fromStore = true;
    return out;
  };

  /* ---------------- 30세부지표 → TCI · MBTI · DiSC 통합 매핑 ---------------- */
  CARE.lenses = function (ip) {
    var F = ip.facetPct, D = ip.domainPct;
    function rev(k) { return 100 - F[k]; }

    /* TCI 기질·성격 7축 (0~100) */
    var tciPct = {
      NS: mean([F.E5, F.O4, rev('C6')]),
      HA: mean([F.N1, F.N4, F.N6, rev('E3')]),
      RD: mean([F.A3, F.A6, F.E1, F.O3]),
      P:  mean([F.C4, F.C5, F.C3]),
      SD: mean([F.C1, rev('N3'), rev('N6'), F.C5]),
      C:  mean([F.A2, F.A4, F.A6, F.A1]),
      ST: mean([F.O2, F.O3, F.O1])
    };
    var tciLvl = {};
    Object.keys(tciPct).forEach(function (k) { tciLvl[k] = lvl(tciPct[k]); });
    var t4 = ['NS', 'HA', 'RD', 'P'];
    var t4v = t4.map(function (k) { return tciPct[k]; });
    var mx = Math.max.apply(null, t4v), mn = Math.min.apply(null, t4v);
    var primary = 'BAL';
    if (mx - mn >= 12) {
      t4.forEach(function (k) { if (tciPct[k] === mx && (primary === 'BAL' || tciPct[k] > tciPct[primary])) primary = k; });
    }
    var second = null;
    t4.forEach(function (k) {
      if (k === primary) return;
      if (second === null || tciPct[k] > tciPct[second]) second = k;
    });
    var c3 = ['SD', 'C', 'ST'];
    var charKey = c3[0];
    c3.forEach(function (k) { if (tciPct[k] > tciPct[charKey]) charKey = k; });
    var tci = {
      pct: tciPct, level: tciLvl,
      primary: primary, secondary: second, charKey: charKey,
      charAvg: mean([tciPct.SD, tciPct.C, tciPct.ST]),
      engine: CARE.tciEngines[primary] || CARE.tciEngines.BAL,
      char: CARE.tciChars[charKey] || CARE.tciChars.C
    };

    /* MBTI 6축 (64형) */
    var tfVal = mean([D.A, F.O3]);
    var csVal = mean([F.A4, F.A1, rev('E3')]);
    var rawAxes = {
      EI: { leftPct: D.E, rightPct: 100 - D.E, pick: D.E >= 50 ? 'E' : 'I', value: D.E },
      SN: { leftPct: 100 - D.O, rightPct: D.O, pick: D.O >= 50 ? 'N' : 'S', value: D.O },
      TF: { leftPct: 100 - tfVal, rightPct: tfVal, pick: tfVal >= 50 ? 'F' : 'T', value: tfVal },
      JP: { leftPct: D.C, rightPct: 100 - D.C, pick: D.C >= 50 ? 'J' : 'P', value: D.C },
      AT: { leftPct: 100 - D.N, rightPct: D.N, pick: D.N < 50 ? 'A' : 'T', value: D.N },
      CS: { leftPct: csVal, rightPct: 100 - csVal, pick: csVal >= 50 ? 'C' : 'S', value: csVal }
    };
    var axes = {}, detail = [];
    CARE.mbtiAxes.forEach(function (a) {
      var r = rawAxes[a.key];
      var clarity = Math.round(Math.abs(r.leftPct - 50) * 2);
      var o = {
        key: a.key, left: a.left, right: a.right,
        leftName: a.leftName, rightName: a.rightName,
        leftDesc: a.leftDesc, rightDesc: a.rightDesc,
        leftPct: r.leftPct, rightPct: r.rightPct,
        pick: r.pick, clarity: clarity,
        pickName: r.pick === a.left ? a.leftName : a.rightName,
        pickDesc: r.pick === a.left ? a.leftDesc : a.rightDesc
      };
      axes[a.key] = o;
      detail.push(o);
    });
    var base = axes.EI.pick + axes.SN.pick + axes.TF.pick + axes.JP.pick;
    var at = axes.AT.pick, cs = axes.CS.pick;
    var mbti = {
      code6: base + '-' + at + cs, base: base, at: at, cs: cs,
      axes: axes, detail: detail,
      type16: CARE.mbti16[base] || null,
      atInfo: CARE.mbtiAT[at] || CARE.mbtiAT.A,
      csInfo: CARE.mbtiCS[cs] || CARE.mbtiCS.C,
      comboTip: CARE.mbtiComboTips[at + cs]
    };

    /* DiSC 행동 스타일 4색 (0~100 정규화) */
    var discScore = {
      D: mean([F.E3, F.E4, rev('A4'), rev('N4')]),
      i: mean([F.E1, F.E2, F.E6, F.O3]),
      S: mean([F.A4, F.A6, rev('N2'), rev('O4')]),
      C: mean([F.C2, F.C6, F.O5, F.C3])
    };
    var order = ['D', 'i', 'S', 'C'];
    var sorted = order.slice().sort(function (a, b) {
      return (discScore[b] - discScore[a]) || (order.indexOf(a) - order.indexOf(b));
    });
    var total = order.reduce(function (s, k) { return s + discScore[k]; }, 0) || 1;
    var share = {};
    order.forEach(function (k) { share[k] = Math.round(discScore[k] / total * 100); });
    var diff = 100 - order.reduce(function (s, k) { return s + share[k]; }, 0);
    share[sorted[0]] += diff; // 반올림 보정
    var disc = {
      score: discScore, share: share,
      tie: discScore[sorted[0]] === discScore[sorted[1]],
      primary: sorted[0], secondary: sorted[1],
      primaryInfo: CARE.discTypes[sorted[0]],
      secondaryInfo: CARE.discTypes[sorted[1]]
    };

    return { tci: tci, mbti: mbti, disc: disc };
  };

  /* ---------------- 케어 배지 ---------------- */
  var BADGES = [
    { name: '번아웃 주의', hint: '혼자 다 떠안는 구조예요. 업무 하나를 강사가 명시적으로 덜어 주세요.',
      when: function (ip, L) { return L.tci.pct.HA >= 67 && L.tci.pct.RD >= 67 && L.tci.pct.P >= 67; } },
    { name: '감정 소진 주의', hint: '서운함·불안을 삼키는 편이에요. "요즘 어떤 게 제일 힘들어요?"로 먼저 물어보세요.',
      when: function (ip, L) { return L.tci.pct.RD >= 67 && L.disc.primary === 'S'; } },
    { name: '갈등 회피 주의', hint: '갈등을 피해 쌓아 두는 편이에요. 작은 갈등부터 말로 꺼내게 도와주세요.',
      when: function (ip, L) { return L.tci.pct.HA >= 67 && (L.disc.primary === 'S' || L.disc.primary === 'i') && ip.domainPct.N >= 55; } },
    { name: '결정 지연 주의', hint: '결정을 미루는 편이에요. 선택지를 2개로 줄여 주면 바로 정해요.',
      when: function (ip, L) { return L.tci.pct.HA >= 67 && L.tci.pct.SD < 50; } },
    { name: '속도 충돌 주의', hint: '빠르게 밀지만 지적을 오래 기억해요. 피드백은 짧고 구체적으로.',
      when: function (ip, L) { return L.disc.primary === 'D' && (L.tci.pct.RD >= 67 || ip.domainPct.N >= 67); } },
    { name: '과부하 위험', hint: '끝까지 버티는 편이에요. "오늘은 여기까지"를 허락해 주세요.',
      when: function (ip, L) { return L.tci.pct.P >= 67 && L.disc.primary === 'S' && L.tci.pct.HA >= 50; } },
    { name: '혼자 삭임 주의', hint: '말없이 삭히는 편이에요. 1:1로 짧게, 한 번에 하나만 물어보세요.',
      when: function (ip, L) { return L.mbti.axes.EI.pick === 'I' && ip.domainPct.N >= 67 && L.disc.primary === 'S'; } },
    { name: '변화 피로 주의', hint: '새로운 변경에 적응이 필요해요. 바뀌는 건 하루 전에 알려 주세요.',
      when: function (ip, L) { return L.tci.pct.HA >= 67 && L.tci.pct.NS <= 33; } },
    { name: '충동 조절 주의', hint: '하고 싶은 것을 참기 어려워요. 먹을 것·지출 중 한 가지에만 작은 규칙을 같이 정해 주세요.',
      when: function (ip) { return ip.facetPct.N5 >= 67; } },
    { name: '시작 어려움 주의', hint: '해야 할 일을 시작하기까지 오래 걸려요. 5분 첫 단계만 같이 정해 주세요.',
      when: function (ip) { return ip.facetPct.C5 <= 33; } },
    { name: '정서 과부하 주의', hint: '걱정과 부담이 겹치면 쉽게 지쳐요. 할 일을 눈에 보이게 적어 주세요.',
      when: function (ip) { return ip.facetPct.N1 >= 67 && ip.facetPct.N6 >= 67; } },
    { name: '완벽 확인 주의', hint: '확인을 오래 해 속도가 느려질 수 있어요. "80%면 충분해요"를 알려 주세요.',
      when: function (ip) { return ip.facetPct.C2 >= 67 && ip.facetPct.C6 >= 67; } }
  ];

  function badgesOf(ip, L) {
    var out = [];
    BADGES.forEach(function (b) { if (out.length < 2 && b.when(ip, L)) out.push({ name: b.name, hint: b.hint }); });
    if (!out.length) out.push({ name: '안정형', hint: '두드러진 위험 신호는 없어요. 평소처럼 신뢰를 쌓아 가면 됩니다.' });
    return out;
  }

  /* ---------------- 통합 해석 문장 생성 ---------------- */
  CARE.describe = function (ip) {
    if (!ip || !ip.facetPct || !ip.domainPct || !ip.strengths) return null;
    var T = CARE.txt, L = CARE.lenses(ip);
    var tci = L.tci, mbti = L.mbti, disc = L.disc;
    var top = ip.strengths, low = ip.cautions;
    var topF = CARE.ipipFacets[top[0]], lowF = CARE.ipipFacets[low[0]];
    var arch = (T.archetypes[tci.primary] && T.archetypes[tci.primary][disc.primary]) || T.archetypes.BAL.S;
    var dInfo = CARE.discTypes[disc.primary];
    var engine = tci.engine;
    var Np = ip.domainPct.N, Ep = ip.domainPct.E, Op = ip.domainPct.O, Ap = ip.domainPct.A, Cp = ip.domainPct.C;

    var o = { ip: ip, lens: L, ok: true };

    /* 대표 아키타입 */
    o.archetype = { name: arch.name, line: arch.line };
    o.nickname = arch.name;
    o.coreLine = arch.line;

    /* 상단 코드 */
    var tciOrder = ['NS', 'HA', 'RD', 'P', 'SD', 'C', 'ST'];
    var tciSorted = tciOrder.slice().sort(function (a, b) { return tci.pct[b] - tci.pct[a]; });
    var topTciKeys = tciSorted.slice(0, 2);
    var mark = function (k) { var v = tci.pct[k]; return k + (v >= 67 ? '↑' : (v <= 33 ? '↓' : '→')); };
    o.topTciStr = topTciKeys.map(mark).join(' ');
    o.topTciKeys = topTciKeys;
    o.codes = {
      mbti: mbti.code6,
      disc: disc.primary + disc.secondary,
      tciTop: o.topTciStr,
      tciPrimary: tci.primary
    };
    o.bigFiveChips = CARE.ipipDomainOrder.map(function (k) {
      return {
        key: k, name: CARE.ipipDomains[k].name, short: CARE.ipipDomains[k].tag.split(' ')[0],
        pct: ip.domainPct[k], level: ip.domainLevel[k]
      };
    });

    /* 강점 TOP5 · 취약 TOP3 (30세부지표 고유 설명 연결) */
    o.strengths = top.map(function (k) {
      var f = CARE.ipipFacets[k];
      return {
        key: k, name: f.domain === 'N' ? (f.lowName || f.name) : f.name, facetName: f.name,
        domain: f.domain, tag: f.tag,
        pct: ip.facetPct[k], level: ip.facetLevel[k],
        text: f.domain === 'N' ? f.lo : f.hi,
        praise: unq(T.praiseFacet[k])
      };
    });
    o.cautions = low.map(function (k) {
      var f = CARE.ipipFacets[k];
      return {
        key: k, name: f.name, facetName: f.name, domain: f.domain, tag: f.tag,
        pct: ip.facetPct[k], level: ip.facetLevel[k],
        text: f.domain === 'N' ? f.hi : f.lo,
        feedback: unq(T.coachFacet[k])
      };
    });

    /* 정체 (쉽게 말해, 넌 어떤 사람이야?) */
    o.identity = [
      T.domN[Np >= 50 ? 'hi' : 'lo'] + ', ' + T.domE[Ep >= 50 ? 'hi' : 'lo'] + ' 사람이에요.',
      T.domO[Op >= 50 ? 'hi' : 'lo'] + ', ' + T.domA[Ap >= 50 ? 'hi' : 'lo'] + ', ' + T.domC[Cp >= 50 ? 'hi' : 'lo'] + ' 사람이에요.',
      '가장 큰 강점은 「' + o.strengths[0].name + '」(' + top[0] + ' ' + ip.facetPct[top[0]] + '점), 지칠 때 먼저 살펴야 할 지점은 「' +
        lowF.name + '」(' + low[0] + ' ' + ip.facetPct[low[0]] + '점)이에요.'
    ];
    o.identityOneLine = o.archetype.name + ' · ' + o.strengths[0].name + ' · ' + lowF.name + ' 주의';

    /* 소통 원칙 */
    o.principles = [
      { label: '내 말하기 원칙', text: T.talkPrinciple[disc.primary] },
      { label: '돌봄 현장 원칙', text: T.carePrinciple[tci.primary] },
      { label: '강점 활용 원칙', text: '「' + o.strengths[0].name + '」 ' + (topF.domain === 'N' ? topF.lo : topF.hi) }
    ];

    /* 에너지 · 지침 신호 · 10분 회복법 */
    o.energy = {
      gain: T.gainEI[mbti.axes.EI.pick],
      drain: dInfo.drain + ' 같은 순간에 에너지가 뚝 떨어져요.' +
        (Np >= 67 ? ' 여기에 걱정이 더해지면 밤에도 머릿속이 꺼지지 않아요.' :
          (tci.pct.HA >= 67 ? ' 걱정이 쌓이면 같은 장면을 몇 번이고 되짚어요.' : '')),
      recharge: T.rechargeDisc[disc.primary] + ' 또는 ' + T.rechargeEI[mbti.axes.EI.pick] + ' — 10분이면 충분해요.'
    };
    o.drainSignal = o.energy.drain;
    o.recharge10 = o.energy.recharge;
    o.elderStrength = engine.strength;
    o.elderSignal = T.elderSignal[tci.primary] || T.elderSignal.BAL;
    o.elderOops = engine.elderOops || engine.oops;
    o.colleagueLine = engine.colleagueLine;

    /* 동료에게 바라는 말 3 */
    var baseAsk = T.peerAsk[disc.primary].slice();
    var ask = [baseAsk[0]];
    if (tci.pct.RD >= 67) ask.push(T.peerAskExtra.RD);
    else if (tci.pct.HA >= 67) ask.push(T.peerAskExtra.HA);
    else if (Np >= 67) ask.push(T.peerAskExtra.N || T.peerAskExtra.T);
    baseAsk.forEach(function (x) { if (ask.length < 3 && ask.indexOf(x) < 0) ask.push(x); });
    o.peerAsk = ask.slice(0, 3);

    /* 실전 대사 (256+ 조합: TCI 기질 × DiSC 행동) */
    o.peerScripts = T.peerScripts.map(function (s) {
      var l = s.lines[disc.primary];
      return { title: s.title, bad: l.bad, good: l.good };
    });
    o.elderScripts = T.elderScripts.map(function (s) {
      var l = s.lines[disc.primary];
      return { title: s.title, react: s.react[tci.primary] || s.react.BAL, bad: l.bad, good: l.good };
    });
    o.switchLines = T.switchTargets.map(function (s) {
      return { who: s.who, principle: s.principle, line: s.lines[disc.primary] };
    });

    /* 강사용 코칭 */
    var q = 'BAL';
    if (tci.pct.HA >= 67) q = 'HA';
    else if (tci.pct.RD >= 67) q = 'RD';
    else if (tci.pct.P >= 67) q = 'P';
    else if (tci.pct.NS >= 67) q = 'NS';
    else if (tci.pct.SD < 50) q = 'SD';
    o.badges = badgesOf(ip, L);
    o.coach = {
      open: T.coachOpen[disc.primary] +
        (Np >= 67 ? ' 걱정이 많은 편이니 지적은 사람이 아니라 일로, 먼저 "잘하고 있다"를 붙이세요.' : ''),
      praise: unq(T.praiseFacet[top[0]]),
      feedback: unq(T.coachFacet[low[0]]),
      advice: T.coachAdvice[disc.primary],
      teamTip: T.teamTip[disc.primary] + (tci.pct.HA >= 67 ? ' 역할을 먼저 정해 주면 훨씬 편해해요.' : ''),
      question: T.coachQuestion[q],
      badgeHints: o.badges.map(function (b) { return b.name + ' — ' + b.hint; }),
      focusHigh: o.strengths.slice(0, 3),
      focusLow: o.cautions.slice(0, 2)
    };

    /* 3가지 렌즈 연결 해설 */
    var trait = CARE.tciTraits[tci.primary] || CARE.tciTraits.NS;
    var type16 = mbti.type16 || { title: '', summary: '' };
    o.lensExplanation = {
      tciHead: tci.primary === 'BAL'
        ? 'TCI 기질 4축이 고르게 나왔어요(가장 높은 축 ' + trait.name + ' ' + tci.pct[tci.primary === 'BAL' ? tciSorted[0] : tci.primary] + '점). 상황에 따라 엔진을 바꿔 끼우는 균형형이에요.'
        : 'TCI 기질·성격에서는 「' + trait.name + '」' + josa(trait.name, '이', '가') + ' 가장 두드러져요(' + tci.pct[tci.primary] + '점). ' + trait.desc,
      tciFormula: T.tciFormula[tci.primary === 'BAL' ? 'HA' : tci.primary],
      tciChar: '성격 3축에서는 「' + tci.char.name + '」' + josa(tci.char.name, '이', '가') + ' 가장 높아요(' + tci.pct[tci.charKey] + '점). ' + tci.char.line.replace(/\.?$/, '.'),
      mbtiHead: mbti.code6 + ' · ' + type16.title + ' — ' + type16.summary,
      mbtiNote: 'E/I는 ' + T.mbtiFormula.EI + ', S/N은 ' + T.mbtiFormula.SN + ', T/F는 ' + T.mbtiFormula.TF +
        ', J/P는 ' + T.mbtiFormula.JP + ', A/T는 ' + T.mbtiFormula.AT + ', C/S는 ' + T.mbtiFormula.CS + '에서 산출했어요.',
      discHead: 'DiSC ' + disc.primary + '(' + disc.score[disc.primary] + ') · 보조 ' + disc.secondary + '(' + disc.score[disc.secondary] + ') — ' + dInfo.line,
      discNote: 'D: ' + T.discFormula.D + ' / i: ' + T.discFormula.i + ' / S: ' + T.discFormula.S + ' / C: ' + T.discFormula.C,
      bridge: '가장 큰 강점 「' + o.strengths[0].name + '」(' + ip.facetPct[top[0]] + '점)이 TCI ' + (tci.primary === 'BAL' ? '균형' : trait.name) +
        '와 DiSC ' + disc.primary + '(' + dInfo.name + ')를 함께 밀어 주고, 「' + lowF.name + '」(' + ip.facetPct[low[0]] +
        '점)' + josa(lowF.name, '은', '는') + ' 지칠 때 먼저 신호를 보내는 지점이에요. 그래서 나의 소통 스타일은 「' + arch.name + '」' + josa(arch.name, '으로', '로') + ' 정리됩니다.',
      lead: T.lensBridgeLead
    };

    o.summary = 'IPIP-NEO-120 · ' + arch.name + ' / MBTI ' + mbti.code6 + ' / DiSC ' + disc.primary + '·' + disc.secondary +
      ' / TCI ' + (tci.primary === 'BAL' ? '균형' : trait.name);
    return o;
  };

  /* 저장된 v2 응답을 다시 계산 가능한 형태로 */
  CARE.rehydrate = function (row) {
    if (!row || row.schema !== 'v2_ipip120') return null;
    return CARE.hydrateIPIP(row.ipip);
  };
  CARE.describeRow = function (row) {
    var ip = CARE.rehydrate(row);
    return ip ? CARE.describe(ip) : null;
  };

  /* ---------------- 강사 대시보드 도우미 ---------------- */
  CARE.avgOf = function (rows, fn) {
    if (!rows.length) return 0;
    var s = 0; rows.forEach(function (r) { s += (fn(r) || 0); });
    return Math.round(s / rows.length);
  };

  /* 팀 세부지표 순위 (자원 점수 기준: N은 낮을수록 자원) */
  CARE.teamFacetAvgs = function (rows) {
    var out = CARE.ipipFacetOrder.map(function (k) {
      var avg = CARE.avgOf(rows, function (r) { return r.ipip.resource[k]; });
      var pctAvg = CARE.avgOf(rows, function (r) { return r.ipip.facetPct[k]; });
      return { key: k, name: CARE.ipipFacets[k].name, domain: CARE.ipipFacets[k].domain, avg: avg, pctAvg: pctAvg };
    });
    return out;
  };
  CARE.facetRank = function (rows) {
    var list = CARE.teamFacetAvgs(rows);
    var order = CARE.ipipFacetOrder;
    var high = list.slice().sort(function (a, b) { return (b.avg - a.avg) || (order.indexOf(a.key) - order.indexOf(b.key)); });
    var low = list.slice().sort(function (a, b) { return (a.avg - b.avg) || (order.indexOf(a.key) - order.indexOf(b.key)); });
    return { all: list, top5: high.slice(0, 5), low5: low.slice(0, 5) };
  };

  CARE.insights = function (rows) {
    var out = [], n = rows.length;
    if (!n) return out;
    function share(pred) { var c = 0; rows.forEach(function (r) { if (pred(r)) c++; }); return c / n; }
    var dN = CARE.avgOf(rows, function (r) { return r.ipip.domainPct.N; });
    var dE = CARE.avgOf(rows, function (r) { return r.ipip.domainPct.E; });
    var dO = CARE.avgOf(rows, function (r) { return r.ipip.domainPct.O; });
    var dA = CARE.avgOf(rows, function (r) { return r.ipip.domainPct.A; });
    var dC = CARE.avgOf(rows, function (r) { return r.ipip.domainPct.C; });
    var haHi = share(function (r) { var L = CARE.lenses(r.ipip); return L.tci.pct.HA >= 67; });
    var rdHi = share(function (r) { var L = CARE.lenses(r.ipip); return L.tci.pct.RD >= 67; });
    var dD = share(function (r) { return r.disc.primary === 'D'; });
    var dI = share(function (r) { return r.disc.primary === 'i'; });
    var dS = share(function (r) { return r.disc.primary === 'S'; });
    var dC2 = share(function (r) { return r.disc.primary === 'C'; });

    if (dN >= 60) out.push('정서 민감성(N) 평균이 ' + dN + '점으로 높아요. 갑작스러운 지적·예고 없는 변경에 지치기 쉬우니, 변경은 하루 전에 예고하고 피드백은 "일"에 대해서만 짧게 하세요.');
    else if (dN <= 40) out.push('정서 민감성(N) 평균이 ' + dN + '점으로 낮아 담담하고 안정적인 팀이에요. 다만 힘들어하는 동료의 신호를 지나치지 않게 한 번씩 물어봐 주세요.');
    if (dE <= 40) out.push('외향성(E) 평균이 ' + dE + '점으로 낮아요. 먼저 말을 꺼내기 부담스러울 수 있으니, 돌아가며 한마디씩 말하는 자리를 정해 주세요.');
    else if (dE >= 60) out.push('외향성(E) 평균이 ' + dE + '점으로 높아 대화가 활발해요. 다만 결론이 늦어지지 않게 마무리 역할을 정해 주세요.');
    if (dO <= 40) out.push('개방성(O) 평균이 ' + dO + '점으로 낮아요. 새 방식은 한 번에 하나만, 익숙한 틀 안에서 제안해 보세요.');
    else if (dO >= 65) out.push('개방성(O) 평균이 ' + dO + '점으로 높아 새 시도에 열려 있어요. 다만 시작만 하고 끝나지 않게 마감 담당을 정해 주세요.');
    if (dA >= 65) out.push('우호성(A) 평균이 ' + dA + '점으로 높아 서로 양보하는 팀이에요. 서운함을 삼키지 않게 "아직 못 한 말 있나요?"를 한 번 물어보세요.');
    else if (dA <= 40) out.push('우호성(A) 평균이 ' + dA + '점으로 낮아 표현이 직설적일 수 있어요. 반대 의견은 "사람"이 아니라 "일"을 두고 말하게 하세요.');
    if (dC <= 40) out.push('성실성(C) 평균이 ' + dC + '점으로 낮아요. 계획은 세우지만 실행이 밀릴 수 있으니, 일을 셋 이하로 줄이고 중간 확인을 자주 하세요.');
    else if (dC >= 65) out.push('성실성(C) 평균이 ' + dC + '점으로 높아 꼼꼼한 팀이에요. 다만 확인을 오래 하다 때를 놓칠 수 있으니 "80%면 충분해요" 규칙을 두세요.');
    if (dD <= 0.2) out.push('주도형(D)이 적어 빠른 결정·갈등 정리 역할이 비어 있을 수 있어요. 조장을 정할 때 "결론 내는 역할"을 따로 붙여 주세요.');
    if (dS >= 0.4) out.push('안정형(S)이 많아 서로 양보하다 결론이 늦어질 수 있어요. "이번엔 이렇게 정하고 갑니다"라고 한 번 끊어 주세요.');
    if (dC2 >= 0.4) out.push('신중형(C)이 많아 근거는 탄탄하지만 "일단 해 보자"가 늦어질 수 있어요. 5분 안에 결정하는 규칙을 두세요.');
    if (dI >= 0.4) out.push('사교형(i)이 많아 분위기는 좋지만 마무리·점검이 비기 쉬워요. 끝나기 5분 전 "확인 타임"을 꼭 넣으세요.');
    if (haHi >= 0.4) out.push('위험회피(HA)가 높은 분이 많아요. "괜찮아요"보다 구체적인 시각·순서를 알려 주는 편이 안심이 됩니다.');
    if (rdHi >= 0.4) out.push('사회적 민감성(RD)이 높은 분이 많아요. 서로 눈치를 보느라 하고 싶은 말을 못 할 수 있으니, 돌아가며 한마디씩 말하는 자리를 넣어 주세요.');

    if (rows.length >= 2) {
      var rank = CARE.facetRank(rows);
      var hi = rank.top5[0], lo = rank.low5[0];
      out.push('팀 세부지표(자원 점수 기준) 1위는 「' + hi.name + '(' + hi.key + ' ' + hi.avg + '점)」, 가장 주의할 지표는 「' + lo.name + '(' + lo.key + ' ' + lo.avg + '점)」이에요. 조 편성 때 1위 강점을 가진 분이 각 조에 고루 들어가게 해 보세요.');
    }
    if (!out.length) out.push('분포가 고르게 섞여 있어요. 유형이 한쪽으로 몰리지 않으니 조를 섞으면 서로의 빈 곳을 채우기 좋아요.');
    return out.slice(0, 6);
  };

  /* 조 편성: mode 'balance' | 'similar' */
  CARE.teamAssign = function (rows, teamCount, mode) {
    var cnt = Math.max(2, Math.min(8, teamCount || 4));
    var teams = [];
    for (var i = 0; i < cnt; i++) teams.push([]);
    var list = rows.slice();
    var discOrder = ['D', 'i', 'S', 'C'];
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
      var groups = {};
      list.forEach(function (r) { (groups[r.disc.primary] = groups[r.disc.primary] || []).push(r); });
      var order = [], guard = 0;
      while (order.length < list.length && guard < 5000) {
        var added = false;
        discOrder.forEach(function (k) {
          if (groups[k] && groups[k].length) { order.push(groups[k].shift()); added = true; }
        });
        if (!added) break;
        guard++;
      }
      order.forEach(function (r) {
        var best = 0, bestScore = 1e9;
        teams.forEach(function (tm, ti) {
          var same = 0;
          tm.forEach(function (x) {
            if (x.disc.primary === r.disc.primary) same += 1.0;
            if (x.tci.primary === r.tci.primary) same += 0.5;
          });
          var sc = tm.length * 1.6 + same;
          if (sc < bestScore) { bestScore = sc; best = ti; }
        });
        teams[best].push(r);
      });
    }
    return teams;
  };

  /* ---------------- CSV (UTF-8 BOM) ---------------- */
  CARE.toCSV = function (rows) {
    var head = ['별명', '조', '제출시각', '아키타입',
      'N 정서민감', 'E 외향성', 'O 개방성', 'A 우호성', 'C 성실성'];
    CARE.ipipFacetOrder.forEach(function (k) { head.push(k + ' ' + CARE.ipipFacets[k].name); });
    head = head.concat(['TCI 주기질', 'NS', 'HA', 'RD', 'P', 'SD', 'C(연대감)', 'ST',
      'MBTI 6글자', 'DiSC 주유형', 'DiSC 부유형', 'DiSC D', 'DiSC i', 'DiSC S', 'DiSC C',
      '강점 TOP5', '취약 TOP3', '케어배지', '한 줄 요약', '강사 칭찬 1줄', '강사 피드백 1줄', '한마디 약속', '데모']);
    function esc(v) {
      var s = String(v == null ? '' : v);
      if (/[",\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
      return s;
    }
    var lines = [head.map(esc).join(',')];
    rows.forEach(function (r) {
      var ip = r.ipip;
      var d = CARE.describe(ip);
      var L = d.lens;
      var row = [
        r.nick || '익명', r.group || '', r.ts ? new Date(r.ts).toLocaleString('ko-KR') : '',
        d.archetype.name,
        ip.domainPct.N, ip.domainPct.E, ip.domainPct.O, ip.domainPct.A, ip.domainPct.C
      ];
      CARE.ipipFacetOrder.forEach(function (k) { row.push(ip.facetPct[k]); });
      row = row.concat([
        L.tci.primary === 'BAL' ? '균형' : CARE.tciTraits[L.tci.primary].name,
        L.tci.pct.NS, L.tci.pct.HA, L.tci.pct.RD, L.tci.pct.P,
        L.tci.pct.SD, L.tci.pct.C, L.tci.pct.ST,
        L.mbti.code6, L.disc.primary, L.disc.secondary,
        L.disc.score.D, L.disc.score.i, L.disc.score.S, L.disc.score.C,
        d.strengths.map(function (x) { return x.facetName + '(' + x.key + ' ' + x.pct + ')'; }).join(' / '),
        d.cautions.map(function (x) { return x.facetName + '(' + x.key + ' ' + x.pct + ')'; }).join(' / '),
        d.badges.map(function (b) { return b.name; }).join(' / '),
        d.coreLine, d.coach.praise, d.coach.feedback,
        r.promise || '', r.isDemo ? '샘플' : '실제'
      ]);
      lines.push(row.map(esc).join(','));
    });
    return '\ufeff' + lines.join('\r\n');
  };

  /* ---------------- 응답(제출) 객체 — Firebase 저장 요약본 ---------------- */
  CARE.toPayload = function (ip, meta) {
    var d = CARE.describe(ip);
    var L = d.lens;
    var axes = {};
    CARE.mbtiAxes.forEach(function (a) {
      var x = L.mbti.axes[a.key];
      axes[a.key] = { leftPct: x.leftPct, rightPct: x.rightPct, pick: x.pick, clarity: x.clarity };
    });
    return {
      schema: 'v2_ipip120',
      nick: (meta.nick || '익명').slice(0, 20),
      group: (meta.group || '').slice(0, 12),
      ts: Date.now(),
      isDemo: !!meta.isDemo,
      ipip: {
        domainPct: ip.domainPct, domainSum: ip.domainSum,
        facetPct: ip.facetPct, facetSum: ip.facetSum
      },
      tci: { pct: L.tci.pct, primary: L.tci.primary, charKey: L.tci.charKey },
      mbti: { code6: L.mbti.code6, base: L.mbti.base, at: L.mbti.at, cs: L.mbti.cs, axes: axes },
      disc: { primary: L.disc.primary, secondary: L.disc.secondary, score: L.disc.score, share: L.disc.share },
      archetype: d.archetype.name,
      nickname: d.archetype.name,
      strengths: ip.strengths,
      cautions: ip.cautions,
      badges: d.badges.map(function (b) { return b.name; }),
      promise: (meta.promise || '').slice(0, 120)
    };
  };

  CARE.isV2Row = function (row) { return !!(row && row.schema === 'v2_ipip120' && row.ipip && row.ipip.facetPct); };
})();
