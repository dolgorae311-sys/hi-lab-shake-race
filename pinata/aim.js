/* ============================================================================
   HI lab · 오재미 조준 투척 (공용)
   ----------------------------------------------------------------------------
   진행 화면의 1인 체험 모드와 참가자 휴대폰 화면이 함께 씁니다.

     AimThrow.create({
       pad:     투척대 요소 (여기서만 손가락/마우스를 받습니다)
       layer:   조준선을 그릴 <svg> (화면 고정)
       reticle: 조준점 표시 요소 (화면 고정)
       home:    function () -> {x, y}   오재미를 쥔 자리(화면 좌표)
       gourd:   function (ms) -> {x, y, r}  ms 시점의 박 중심·반지름
       range:   function () -> {min, max}   조준 가능한 x 범위
       enabled: function () -> bool
       onAim(bool), onWarn(msg), onThrow(info), onHit(info), onMiss(info)
     })

   · 끌어서 조준하고, 손을 떼면 그 방향으로 오재미가 날아갑니다.
   · 그냥 톡 누르기만 하면(끌지 않으면) 던지지 않습니다 — 조준해야만 점수가 됩니다.
   ========================================================================== */
(function () {
  "use strict";

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function create(opts) {
    var pad = opts.pad, layer = opts.layer, reticle = opts.reticle;
    if (!pad || !layer || !reticle) return null;

    var SENS = opts.sensitivity || 1.35;
    var FLIGHT = opts.flight || 320;
    var WOBBLE = opts.wobble == null ? 7 : opts.wobble;
    var MIN_DRAG = 12;
    var COOLDOWN = 85;

    var st = {
      down: false, moved: 0, sx: 0, sy: 0, aimX: 0, aiming: false,
      throws: 0, hits: 0, misses: 0, lastThrowAt: -1e9, inFlight: 0
    };

    var pathEl = layer.querySelector(".aim-path");
    var dotEl = layer.querySelector(".aim-dot");

    function resize() {
      var w = window.innerWidth, h = window.innerHeight;
      layer.setAttribute("width", w);
      layer.setAttribute("height", h);
      layer.setAttribute("viewBox", "0 0 " + w + " " + h);
    }
    resize();
    window.addEventListener("resize", resize);

    function enabled() { return opts.enabled ? !!opts.enabled() : true; }
    function home() { return opts.home(); }
    function range() { var r = opts.range(); return { min: r.min, max: r.max }; }
    function gourdAt(ms) { return opts.gourd(ms); }

    function aimRangeX(dx) {
      var r = range(), h = home();
      return clamp(h.x + dx * SENS, r.min, r.max);
    }

    function drawAim(aimX) {
      var h = home();
      var g = gourdAt(performance.now() + FLIGHT);
      var x1 = aimX, y1 = g.y;
      var cx = (h.x + x1) / 2;
      var cy = Math.min(h.y, y1) - Math.abs(h.y - y1) * 0.42 - 18;
      if (pathEl) {
        pathEl.setAttribute("d", "M" + h.x.toFixed(1) + " " + h.y.toFixed(1) +
          " Q" + cx.toFixed(1) + " " + cy.toFixed(1) + " " + x1.toFixed(1) + " " + y1.toFixed(1));
      }
      if (dotEl) {
        dotEl.setAttribute("cx", x1.toFixed(1));
        dotEl.setAttribute("cy", y1.toFixed(1));
      }
      reticle.style.left = x1.toFixed(1) + "px";
      reticle.style.top = y1.toFixed(1) + "px";
      reticle.classList.add("on");
      layer.classList.add("on");
      st.aiming = true;
      st.aimX = x1;
      if (opts.onAim) opts.onAim(true);
    }

    function clearAim() {
      reticle.classList.remove("on");
      layer.classList.remove("on");
      st.aiming = false;
      if (opts.onAim) opts.onAim(false);
    }

    function flyBall(fromX, fromY, toX, toY, cb) {
      var el = document.createElement("div");
      el.className = "aim-fly";
      if (opts.flyClass) el.className += " " + opts.flyClass;
      var size = opts.bagSize || 26;
      el.style.width = el.style.height = size + "px";
      el.style.marginLeft = el.style.marginTop = (-size / 2) + "px";
      document.body.appendChild(el);
      st.inFlight++;
      var t0 = performance.now();
      var lift = Math.max(26, (fromY - toY) * 0.24);
      (function anim() {
        var k = Math.min(1, (performance.now() - t0) / FLIGHT);
        var x = fromX + (toX - fromX) * k;
        var y = fromY + (toY - fromY) * k - Math.sin(Math.PI * k) * lift;
        el.style.transform = "translate(" + x.toFixed(1) + "px," + y.toFixed(1) + "px)" +
          " rotate(" + (k * 460).toFixed(0) + "deg) scale(" + (1 - .18 * k).toFixed(2) + ")";
        el.style.opacity = String(.55 + .45 * (1 - k) + .0);
        if (k < 1) requestAnimationFrame(anim);
        else cb(el);
      })();
    }

    function throwAt(aimX) {
      if (!enabled()) return false;
      var now = performance.now();
      if (now - st.lastThrowAt < COOLDOWN) return false;
      st.lastThrowAt = now;
      clearAim();

      var h = home();
      var g = gourdAt(now + FLIGHT);
      var r = range();
      var aim = clamp(aimX + (Math.random() * 2 - 1) * WOBBLE, r.min - 60, r.max + 60);
      var hit = Math.abs(aim - g.x) <= g.r;
      st.throws++;
      if (hit) st.hits++; else st.misses++;
      if (opts.onThrow) opts.onThrow({ aimX: aim, hit: hit, throws: st.throws });

      flyBall(h.x, h.y, aim, g.y, function (el) {
        st.inFlight--;
        if (hit) {
          el.style.transition = "opacity .16s ease";
          el.style.opacity = "0";
          setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 220);
          if (opts.onHit) opts.onHit({ aimX: aim, target: g });
        } else {
          /* 빗나간 오재미는 박 옆을 스쳐 위로 날아갑니다 */
          var x2 = aim + (aim > g.x ? 46 : -46), y2 = g.y - 90;
          el.style.transition = "transform .32s ease-out, opacity .32s ease-out";
          el.style.transform = "translate(" + x2.toFixed(0) + "px," + y2.toFixed(0) + "px) rotate(760deg)";
          el.style.opacity = "0";
          setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 360);
          if (opts.onMiss) opts.onMiss({ aimX: aim, target: g });
        }
      });
      return true;
    }

    pad.addEventListener("pointerdown", function (e) {
      if (!enabled()) return;
      st.down = true;
      st.moved = 0;
      st.sx = e.clientX; st.sy = e.clientY;
      try { pad.setPointerCapture(e.pointerId); } catch (err) {}
      drawAim(home().x);
      e.preventDefault();
    }, { passive: false });

    pad.addEventListener("pointermove", function (e) {
      if (!st.down) return;
      var dx = e.clientX - st.sx, dy = e.clientY - st.sy;
      st.moved = Math.max(st.moved, Math.abs(dx), Math.abs(dy));
      drawAim(aimRangeX(dx));
      e.preventDefault();
    }, { passive: false });

    function release(e) {
      if (!st.down) return;
      st.down = false;
      var dx = (e && e.clientX != null) ? (e.clientX - st.sx) : 0;
      var moved = st.moved;
      if (moved < MIN_DRAG) {
        clearAim();
        if (opts.onWarn) opts.onWarn("오재미를 옆으로 끌어 조준한 뒤 손을 떼면 던집니다!");
        return;
      }
      throwAt(aimRangeX(dx));
    }

    pad.addEventListener("pointerup", function (e) { release(e); e.preventDefault(); }, { passive: false });
    pad.addEventListener("pointercancel", function () { st.down = false; clearAim(); });
    pad.addEventListener("pointerleave", function () { if (!st.down) clearAim(); });
    pad.addEventListener("contextmenu", function (e) { e.preventDefault(); });

    return {
      state: st,
      throwAt: throwAt,
      resize: resize,
      home: home,
      gourdAt: gourdAt
    };
  }

  window.AimThrow = { create: create };
})();
