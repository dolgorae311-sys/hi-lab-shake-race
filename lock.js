/* ============================================================================
   HI lab · 강사 전용 잠금 (lock.js)
   ----------------------------------------------------------------------------
   진행자(노트북) 화면(index.html)에만 넣습니다. 참가자 화면(play.html)에는 넣지 않습니다.
     <script src="../lock.js"></script>

   · 주소에 ?try=1 이 있으면 1인 체험 모드이므로 잠그지 않습니다.
   · 한 번 풀면 그 브라우저 탭(세션) 안에서 게임을 바꿔도 계속 열려 있습니다.
   · 비밀번호는 화면 어디에도 표시하지 않고, 해시 비교로만 확인합니다.
   ========================================================================== */
(function () {
  "use strict";

  var KEY = "hilab.unlocked";
  var SALT = "hilab.lock.v1|";
  /* 비밀번호 4자리의 FNV-1a 해시 (평문은 소스에 남기지 않습니다) */
  var TARGET = 0x91fee390;

  function hash(s) {
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return h >>> 0;
  }

  var params = null;
  try { params = new URLSearchParams(location.search); } catch (e) {}
  var isTry = !!(params && params.get("try") === "1");
  var isPlay = /play\.html$/i.test(location.pathname);
  if (isTry || isPlay) { window.HILAB_LOCK = { locked: false, skipped: true }; return; }

  function readSession() {
    try { return sessionStorage.getItem(KEY); } catch (e) { return null; }
  }
  function saveSession() {
    try { sessionStorage.setItem(KEY, "1914"); } catch (e) {}
  }

  if (readSession() === "1914") { window.HILAB_LOCK = { locked: false, unlocked: true }; return; }

  /* ---------------------------------------------------------------- 스타일 */
  var CSS = [
    "html.hilab-locking body > *:not(#hilab-lock){visibility:hidden!important}",
    "html.hilab-locking,html.hilab-locking body{overflow:hidden!important}",
    "#hilab-lock{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;",
    "padding:clamp(14px,3vw,40px);font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo',Pretendard,'Malgun Gothic','Noto Sans KR',system-ui,sans-serif;",
    "letter-spacing:-.02em;color:#f6f0ea;opacity:1;transition:opacity .38s ease;",
    "background:radial-gradient(120% 90% at 50% -20%,rgba(255,140,60,.16),transparent 55%),",
    "radial-gradient(90% 80% at 100% 110%,rgba(90,150,255,.13),transparent 60%),",
    "linear-gradient(168deg,#141021 0%,#0b0912 58%,#07050b 100%);",
    "-webkit-backdrop-filter:blur(26px) saturate(120%);backdrop-filter:blur(26px) saturate(120%)}",
    "#hilab-lock::before{content:'';position:absolute;inset:0;pointer-events:none;opacity:.5;",
    "background-image:repeating-linear-gradient(0deg,rgba(255,255,255,.028) 0 1px,transparent 1px 3px)}",
    "#hilab-lock.hilab-out{opacity:0;pointer-events:none}",
    "#hilab-lock .hl-glow{position:absolute;width:min(62vw,620px);aspect-ratio:1;border-radius:50%;filter:blur(70px);",
    "background:radial-gradient(circle,rgba(255,122,48,.2),transparent 68%);top:-18%;left:50%;transform:translateX(-50%);pointer-events:none}",
    "#hilab-lock .hl-card{position:relative;width:min(420px,100%);padding:clamp(22px,3.2vh,32px) clamp(20px,3vw,30px) clamp(18px,2.6vh,26px);",
    "border-radius:26px;border:1px solid rgba(255,255,255,.1);background:linear-gradient(180deg,rgba(32,26,44,.86),rgba(17,13,25,.92));",
    "box-shadow:0 40px 100px -30px rgba(0,0,0,.95),0 0 0 1px rgba(255,255,255,.03) inset,0 1px 0 rgba(255,255,255,.07) inset;",
    "text-align:center;animation:hilabIn .5s cubic-bezier(.2,.9,.25,1) both}",
    "@keyframes hilabIn{from{opacity:0;transform:translateY(14px) scale(.985)}to{opacity:1;transform:none}}",
    "#hilab-lock .hl-seal{width:66px;height:66px;margin:0 auto 14px;border-radius:22px;display:grid;place-items:center;",
    "background:linear-gradient(180deg,rgba(255,255,255,.1),rgba(255,255,255,.03));border:1px solid rgba(255,255,255,.12);",
    "box-shadow:0 12px 30px -14px rgba(255,122,48,.7),0 1px 0 rgba(255,255,255,.12) inset;font-size:30px;line-height:1}",
    "#hilab-lock h1{margin:0;font-size:1.02rem;font-weight:850;letter-spacing:.02em;color:#fff}",
    "#hilab-lock .hl-brand{display:block;font-size:.62rem;font-weight:800;letter-spacing:.28em;color:#ff8b45;margin-bottom:6px;text-transform:uppercase}",
    "#hilab-lock p{margin:8px 0 0;font-size:.79rem;line-height:1.55;color:#a99cb5;font-weight:650;word-break:keep-all}",
    "#hilab-lock .hl-dots{display:flex;justify-content:center;gap:12px;margin:20px 0 6px}",
    "#hilab-lock .hl-dot{width:46px;height:56px;border-radius:14px;border:1px solid rgba(255,255,255,.14);",
    "background:rgba(0,0,0,.32);display:grid;place-items:center;transition:border-color .16s ease,box-shadow .16s ease,background .16s ease}",
    "#hilab-lock .hl-dot i{width:13px;height:13px;border-radius:50%;background:#fff;opacity:0;transform:scale(.4);transition:opacity .13s ease,transform .16s cubic-bezier(.2,1.5,.4,1)}",
    "#hilab-lock .hl-dot.on{border-color:rgba(255,139,69,.75);background:rgba(255,122,48,.1);box-shadow:0 0 0 3px rgba(255,122,48,.12)}",
    "#hilab-lock .hl-dot.on i{opacity:1;transform:scale(1)}",
    "#hilab-lock .hl-msg{min-height:1.5em;margin:8px 0 2px;font-size:.76rem;font-weight:800;color:#ff6f86;letter-spacing:-.01em;opacity:0;transition:opacity .16s ease}",
    "#hilab-lock .hl-msg.on{opacity:1}",
    "#hilab-lock .hl-pad{display:grid;grid-template-columns:repeat(3,1fr);gap:9px;margin-top:12px}",
    "#hilab-lock .hl-key{-webkit-appearance:none;appearance:none;border:1px solid rgba(255,255,255,.1);border-radius:16px;",
    "background:linear-gradient(180deg,rgba(255,255,255,.075),rgba(255,255,255,.028));color:#f7f1ea;",
    "height:clamp(46px,7.2vh,58px);font-size:1.24rem;font-weight:800;font-variant-numeric:tabular-nums;cursor:pointer;",
    "transition:transform .1s ease,background .16s ease,border-color .16s ease;touch-action:manipulation;",
    "box-shadow:0 1px 0 rgba(255,255,255,.08) inset}",
    "#hilab-lock .hl-key:hover{background:linear-gradient(180deg,rgba(255,255,255,.13),rgba(255,255,255,.05));border-color:rgba(255,255,255,.18)}",
    "#hilab-lock .hl-key:active{transform:scale(.955);background:linear-gradient(180deg,rgba(255,139,69,.32),rgba(255,122,48,.18));border-color:rgba(255,139,69,.5)}",
    "#hilab-lock .hl-key.fn{font-size:.82rem;font-weight:850;letter-spacing:.02em;color:#c9bcd4}",
    "#hilab-lock .hl-key.go{background:linear-gradient(180deg,#ff9a58,#ef6a1d);border-color:transparent;color:#2a1000;",
    "box-shadow:0 14px 34px -16px rgba(255,122,48,.95),0 1px 0 rgba(255,255,255,.45) inset;font-size:.86rem}",
    "#hilab-lock .hl-key.go:hover{filter:brightness(1.07)}",
    "#hilab-lock .hl-foot{margin-top:16px;display:flex;align-items:center;justify-content:center;gap:7px;font-size:.65rem;font-weight:750;color:#6f647d;letter-spacing:.02em}",
    "#hilab-lock .hl-foot b{color:#8f819c}",
    "#hilab-lock.hilab-shake .hl-card{animation:hilabShake .46s cubic-bezier(.36,.07,.19,.97) both}",
    "@keyframes hilabShake{10%,90%{transform:translateX(-2px)}20%,80%{transform:translateX(4px)}30%,50%,70%{transform:translateX(-7px)}40%,60%{transform:translateX(7px)}100%{transform:none}}",
    "#hilab-lock .hl-card.hilab-ok{border-color:rgba(95,227,161,.5);box-shadow:0 0 0 1px rgba(95,227,161,.25),0 40px 100px -30px rgba(0,0,0,.95)}",
    "@media (max-height:620px){#hilab-lock .hl-seal{width:52px;height:52px;font-size:24px;border-radius:17px;margin-bottom:9px}",
    "#hilab-lock .hl-dots{margin:12px 0 4px}#hilab-lock .hl-dot{height:48px}#hilab-lock .hl-key{height:42px}}"
  ].join("");

  var styleEl = document.createElement("style");
  styleEl.id = "hilab-lock-style";
  styleEl.textContent = CSS;
  (document.head || document.documentElement).appendChild(styleEl);

  /* 잠금 동안에는 배경 화면을 미리 가려 둡니다(깜빡임 방지) */
  document.documentElement.classList.add("hilab-locking");

  var digits = "";
  var root = null, dots = [], msgEl = null, card = null, audioCtx = null;

  function pinOk(pin) { return hash(SALT + pin) === TARGET; }

  function chime() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      audioCtx = audioCtx || new AC();
      if (audioCtx.state === "suspended") audioCtx.resume();
      var t0 = audioCtx.currentTime + 0.02;
      [[784, 0], [1174.7, 0.1], [1568, 0.2]].forEach(function (p) {
        var o = audioCtx.createOscillator(), g = audioCtx.createGain();
        o.type = "sine";
        o.frequency.setValueAtTime(p[0], t0 + p[1]);
        g.gain.setValueAtTime(0.0001, t0 + p[1]);
        g.gain.exponentialRampToValueAtTime(0.16, t0 + p[1] + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + p[1] + 0.5);
        o.connect(g); g.connect(audioCtx.destination);
        o.start(t0 + p[1]); o.stop(t0 + p[1] + 0.55);
      });
    } catch (e) {}
  }

  function paint() {
    for (var i = 0; i < 4; i++) dots[i].classList.toggle("on", i < digits.length);
  }

  function setMsg(text) {
    if (!msgEl) return;
    msgEl.textContent = text || "";
    msgEl.classList.toggle("on", !!text);
  }

  function wrong() {
    setMsg("비밀번호가 맞지 않아요");
    digits = ""; paint();
    if (!root) return;
    root.classList.remove("hilab-shake");
    void root.offsetWidth;
    root.classList.add("hilab-shake");
    setTimeout(function () { root && root.classList.remove("hilab-shake"); }, 620);
  }

  function close() {
    saveSession();
    if (!root) return;
    card.classList.add("hilab-ok");
    root.classList.add("hilab-out");
    document.documentElement.classList.remove("hilab-locking");
    document.removeEventListener("keydown", onKey, true);
    setTimeout(function () { if (root && root.parentNode) root.parentNode.removeChild(root); root = null; }, 420);
  }

  function submit() {
    if (digits.length < 4) { setMsg("4자리를 모두 입력해 주세요"); return; }
    if (pinOk(digits)) {
      setMsg("");
      chime();
      close();
    } else {
      wrong();
    }
  }

  function push(d) {
    if (!root) return;
    if (digits.length >= 4) return;
    digits += d;
    setMsg("");
    paint();
    if (digits.length === 4) setTimeout(submit, 110);
  }

  function back() {
    digits = digits.slice(0, -1);
    setMsg("");
    paint();
  }

  function onKey(e) {
    if (!root) return;
    var k = e.key;
    if (/^[0-9]$/.test(k)) { e.preventDefault(); push(k); return; }
    if (k === "Backspace") { e.preventDefault(); back(); return; }
    if (k === "Enter") { e.preventDefault(); submit(); return; }
    if (k === "Escape") { e.preventDefault(); back(); }
  }

  function build() {
    if (!document.body) { document.addEventListener("DOMContentLoaded", build); return; }
    if (document.getElementById("hilab-lock")) return;

    root = document.createElement("div");
    root.id = "hilab-lock";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-label", "HI lab 강사 전용 잠금");

    root.innerHTML =
      '<div class="hl-glow"></div>' +
      '<div class="hl-card">' +
        '<div class="hl-seal">🔒</div>' +
        '<span class="hl-brand">HI lab · Instructor</span>' +
        '<h1>HI lab 강사 전용</h1>' +
        '<p>진행 화면을 열려면 강사 비밀번호 4자리를 입력하세요</p>' +
        '<div class="hl-dots">' +
          '<div class="hl-dot"><i></i></div><div class="hl-dot"><i></i></div>' +
          '<div class="hl-dot"><i></i></div><div class="hl-dot"><i></i></div>' +
        '</div>' +
        '<div class="hl-msg" role="status" aria-live="polite"></div>' +
        '<div class="hl-pad">' +
          '<button type="button" class="hl-key" data-k="1">1</button>' +
          '<button type="button" class="hl-key" data-k="2">2</button>' +
          '<button type="button" class="hl-key" data-k="3">3</button>' +
          '<button type="button" class="hl-key" data-k="4">4</button>' +
          '<button type="button" class="hl-key" data-k="5">5</button>' +
          '<button type="button" class="hl-key" data-k="6">6</button>' +
          '<button type="button" class="hl-key" data-k="7">7</button>' +
          '<button type="button" class="hl-key" data-k="8">8</button>' +
          '<button type="button" class="hl-key" data-k="9">9</button>' +
          '<button type="button" class="hl-key fn" data-fn="clear">지우기</button>' +
          '<button type="button" class="hl-key" data-k="0">0</button>' +
          '<button type="button" class="hl-key go" data-fn="go">열기</button>' +
        '</div>' +
        '<div class="hl-foot"><b>HI lab</b> 레크레이션 게임 · 진행자 전용</div>' +
      '</div>';

    document.body.appendChild(root);
    card = root.querySelector(".hl-card");
    dots = Array.prototype.slice.call(root.querySelectorAll(".hl-dot"));
    msgEl = root.querySelector(".hl-msg");

    root.addEventListener("click", function (e) {
      var btn = e.target.closest ? e.target.closest("[data-k],[data-fn]") : null;
      if (!btn) return;
      var k = btn.getAttribute("data-k");
      if (k) { push(k); return; }
      var fn = btn.getAttribute("data-fn");
      if (fn === "clear") back();
      else if (fn === "go") submit();
    });

    document.addEventListener("keydown", onKey, true);
    window.HILAB_LOCK = { locked: true, verify: pinOk, submit: submit };
  }

  build();
})();
