/* ============================================================
   app.js — 状态、界面、交互与主循环
   ============================================================ */
(function () {
  'use strict';

  var W = window.Winter;
  var N = W.Noise;
  var TAU = Math.PI * 2;

  var q = new URLSearchParams(window.location.search);
  var CAPTURE = q.get('capture') === '1';
  var VIEW = q.get('view') || 'main';

  function qNum(name, def) {
    var v = parseFloat(q.get(name));
    return isFinite(v) ? v : def;
  }
  function qInt(name, def) {
    var v = parseInt(q.get(name), 10);
    return isFinite(v) ? v : def;
  }

  var body = document.body;
  var state = {
    temp: N.clamp(qNum('temp', -15), -25, 0),
    hum: N.clamp(qNum('hum', 0.72), 0.1, 1),
    seed: qInt('seed', 7),
    frozen: false,
    focus: false,
    sound: false,
    gallery: [],
    overlay: null
  };

  var $ = function (sel) { return document.querySelector(sel); };

  var wrap = $('.specimen-wrap');
  var specCanvas = $('#specimen');
  var bgCanvas = $('#bg');
  var fxCanvas = $('#fx');

  var el = {
    habitName: $('#habitName'),
    habitEn: $('#habitEn'),
    specNo: $('#specNo'),
    mTemp: $('#mTemp'),
    mHum: $('#mHum'),
    mGen: $('#mGen'),
    mDensity: $('#mDensity'),
    densityBar: $('#densityBar'),
    temp: $('#temp'),
    hum: $('#hum'),
    tempOut: $('#tempOut'),
    humOut: $('#humOut'),
    atlasCount: $('#atlasCount'),
    atlasSlots: $('#atlasSlots'),
    galleryOverlay: $('#galleryOverlay'),
    galleryGrid: $('#galleryGrid'),
    aboutOverlay: $('#aboutOverlay'),
    toast: $('#toast'),
    freezeTag: $('#freezeTag'),
    focusCaption: $('#focusCaption'),
    fcName: $('#fcName'),
    fcMeta: $('#fcMeta'),
    btnSound: $('#btnSound'),
    btnFull: $('#btnFull'),
    nakaya: $('#nakaya')
  };

  /* 错误兜底：便于自动化检查 */
  window.addEventListener('error', function (ev) {
    var d = document.createElement('div');
    d.id = 'js-error';
    d.style.display = 'none';
    d.textContent = (ev.message || 'error') + ' @ ' + (ev.filename || '') + ':' + (ev.lineno || 0);
    document.body.appendChild(d);
  });

  /* ---------------- 场景 ---------------- */
  var scene = new W.Scene(bgCanvas, fxCanvas);
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduceMotion) scene.setQuality(0.55);

  /* ---------------- 雪晶状态 ---------------- */
  var spec = null;
  var sprite = null;
  var specCtx = null;
  var maskCanvas = null;
  var maskCtx = null;
  var cssSize = 640;
  var specDpr = 1;
  var growth = 1;
  var growthStart = 0;
  var userRot = 0;
  var drag = null;
  var moved = false;

  function resizeSpecimen() {
    var rect = wrap.getBoundingClientRect();
    cssSize = Math.max(240, Math.round(rect.width || 640));
    specDpr = CAPTURE ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    var px = Math.round(cssSize * specDpr);
    specCanvas.width = px;
    specCanvas.height = px;
    specCtx = specCanvas.getContext('2d');

    maskCanvas = document.createElement('canvas');
    maskCanvas.width = px;
    maskCanvas.height = px;
    maskCtx = maskCanvas.getContext('2d');
  }

  function rebuildCrystal(instant, paintSize) {
    spec = W.Crystal.generate({ temp: state.temp, hum: state.hum, seed: state.seed });
    sprite = W.Crystal.paint(spec, paintSize || 1024);
    if (instant || state.frozen || CAPTURE) {
      growth = 1;
    } else {
      growth = 0;
      growthStart = performance.now();
    }
    updateHUD();
    drawNakaya();
  }

  function easeOutCubic(t) {
    t = N.clamp(t, 0, 1);
    return 1 - Math.pow(1 - t, 3);
  }

  function fmtTemp(v) {
    if (Math.abs(v) < 0.05) return '0.0';
    return (v < 0 ? '−' : '') + Math.abs(v).toFixed(1);
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /* ---------------- 主画布绘制（720 设计单位） ---------------- */
  function drawSpecimen(t) {
    if (!specCtx || !sprite) return;
    var ctx = specCtx;
    var s = cssSize;
    ctx.setTransform(specDpr, 0, 0, specDpr, 0, 0);
    ctx.clearRect(0, 0, s, s);
    ctx.save();
    ctx.scale(s / 720, s / 720);

    /* 冷光晕 */
    ctx.globalCompositeOperation = 'lighter';
    var halo = ctx.createRadialGradient(360, 360, 30, 360, 360, 345);
    halo.addColorStop(0, 'rgba(96, 174, 212, 0.20)');
    halo.addColorStop(0.5, 'rgba(78, 148, 188, 0.09)');
    halo.addColorStop(1, 'rgba(64, 126, 165, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, 720, 720);
    ctx.globalCompositeOperation = 'source-over';

    /* 漂浮的冰尘 */
    for (var mi = 0; mi < 30; mi++) {
      var mr2 = 205 + ((mi * 47) % 125);
      var ma = mi * 2.399 + t * (0.018 + (mi % 5) * 0.006);
      var mx2 = 360 + Math.cos(ma) * mr2;
      var my2 = 360 + Math.sin(ma) * mr2 * 0.98;
      var mtw = 0.5 + 0.5 * Math.sin(t * 0.9 + mi * 1.7);
      var msz = 0.5 + (mi % 4) * 0.35;
      ctx.globalAlpha = 0.10 + 0.28 * mtw;
      ctx.fillStyle = mi % 7 === 0 ? 'rgba(255, 236, 206, 0.9)' : 'rgba(214, 244, 255, 0.95)';
      ctx.beginPath();
      ctx.arc(mx2, my2, msz, 0, TAU);
      ctx.fill();
      if (mi % 6 === 0) {
        ctx.strokeStyle = 'rgba(226, 248, 255, 0.55)';
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.moveTo(mx2 - 3.4, my2); ctx.lineTo(mx2 + 3.4, my2);
        ctx.moveTo(mx2, my2 - 3.4); ctx.lineTo(mx2, my2 + 3.4);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    /* 标本环 */
    ctx.strokeStyle = 'rgba(180, 218, 238, 0.26)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(360, 360, 331, 0, TAU);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(180, 218, 238, 0.20)';
    ctx.setLineDash([1.5, 10]);
    ctx.beginPath();
    ctx.arc(360, 360, 306, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);

    /* 刻度 */
    for (var i = 0; i < 72; i++) {
      var a = (i / 72) * TAU - Math.PI / 2;
      var major = i % 6 === 0;
      var r0 = major ? 321 : 326;
      ctx.strokeStyle = major ? 'rgba(196, 228, 244, 0.52)' : 'rgba(180, 218, 238, 0.24)';
      ctx.lineWidth = major ? 1.1 : 0.7;
      ctx.beginPath();
      ctx.moveTo(360 + Math.cos(a) * r0, 360 + Math.sin(a) * r0);
      ctx.lineTo(360 + Math.cos(a) * 331, 360 + Math.sin(a) * 331);
      ctx.stroke();
    }

    /* 转动扫描弧 */
    var scanA = (t * 0.13) % TAU;
    ctx.strokeStyle = 'rgba(169, 220, 236, 0.34)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(360, 360, 331, scanA, scanA + 0.5);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(169, 220, 236, 0.10)';
    ctx.beginPath();
    ctx.arc(360, 360, 331, scanA + 0.55, scanA + 1.5);
    ctx.stroke();

    /* 晶体 */
    var targetGrowth = state.frozen || CAPTURE ? 1 : growth;
    var e = easeOutCubic(targetGrowth);
    var drawRot = userRot + 0.10 + (drag ? 0 : Math.sin(t * 0.11) * 0.022);

    if (e >= 0.999) {
      ctx.save();
      ctx.translate(360, 360);
      ctx.rotate(drawRot);
      ctx.drawImage(sprite, -360, -360, 720, 720);
      ctx.restore();
    } else {
      var lw = maskCanvas.width;
      maskCtx.setTransform(1, 0, 0, 1, 0, 0);
      maskCtx.clearRect(0, 0, lw, lw);
      maskCtx.save();
      var k = lw / 720;
      maskCtx.scale(k, k);
      maskCtx.drawImage(sprite, 0, 0, 720, 720);
      maskCtx.globalCompositeOperation = 'destination-in';
      var rr = 34 + e * 302;
      var mg = maskCtx.createRadialGradient(360, 360, Math.max(0, rr * 0.55), 360, 360, rr);
      mg.addColorStop(0, 'rgba(0,0,0,1)');
      mg.addColorStop(0.82, 'rgba(0,0,0,1)');
      mg.addColorStop(1, 'rgba(0,0,0,0)');
      maskCtx.fillStyle = mg;
      maskCtx.fillRect(0, 0, 720, 720);
      maskCtx.restore();

      ctx.save();
      ctx.translate(360, 360);
      ctx.rotate(drawRot);
      ctx.drawImage(maskCanvas, -360, -360, 720, 720);
      ctx.restore();

      /* 生长前沿 */
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(198, 243, 255, ' + (0.34 * (1 - e) + 0.10) + ')';
      ctx.lineWidth = 1.6;
      ctx.shadowColor = 'rgba(150, 225, 255, 0.9)';
      ctx.shadowBlur = 26;
      ctx.beginPath();
      ctx.arc(360, 360, rr, 0, TAU);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.globalCompositeOperation = 'source-over';
    }

    /* 冰面高光 */
    ctx.save();
    ctx.beginPath();
    ctx.arc(360, 360, 297, 0, TAU);
    ctx.clip();
    ctx.globalCompositeOperation = 'lighter';
    var sx = 360 - 74 + Math.sin(t * 0.19) * 26;
    var sy = 360 - 118;
    var sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, 190);
    sg.addColorStop(0, 'rgba(226, 250, 255, 0.10)');
    sg.addColorStop(0.55, 'rgba(200, 240, 255, 0.035)');
    sg.addColorStop(1, 'rgba(200, 240, 255, 0)');
    ctx.fillStyle = sg;
    ctx.fillRect(0, 0, 720, 720);
    ctx.restore();

    ctx.restore();
  }

  /* ---------------- HUD ---------------- */
  function updateHUD() {
    if (!spec) return;
    el.habitName.textContent = spec.habit.cn;
    el.habitEn.textContent = spec.habit.en;
    el.specNo.textContent = 'NO. ' + pad2((Math.abs(state.seed) % 89) + 1);
    el.mTemp.innerHTML = fmtTemp(state.temp) + '<small>°C</small>';
    el.mHum.textContent = state.hum.toFixed(2);
    el.mGen.textContent = pad2(spec.generation);
    el.mDensity.textContent = spec.morph.density.toFixed(2);
    el.densityBar.style.right = (100 - spec.morph.density * 100).toFixed(1) + '%';
    el.tempOut.textContent = fmtTemp(state.temp) + ' °C';
    el.humOut.textContent = state.hum.toFixed(2);

    var tp = ((state.temp + 25) / 25) * 100;
    var hp = ((state.hum - 0.1) / 0.9) * 100;
    el.temp.style.setProperty('--p', tp.toFixed(1) + '%');
    el.hum.style.setProperty('--p', hp.toFixed(1) + '%');

    if (state.focus) updateFocusCaption();
  }

  function updateFocusCaption() {
    el.fcName.textContent = spec.habit.cn;
    el.fcMeta.textContent = spec.habit.en + ' · ' + fmtTemp(state.temp) + ' °C · 过饱和度 ' + state.hum.toFixed(2);
  }

  /* ---------------- 中谷图 ---------------- */
  var nakDpr = 1;
  var nakCtx = null;

  function setupNakaya() {
    var dpr = CAPTURE ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    nakDpr = dpr;
    el.nakaya.width = Math.round(300 * dpr);
    el.nakaya.height = Math.round(156 * dpr);
    nakCtx = el.nakaya.getContext('2d');
  }

  function drawNakaya() {
    if (!nakCtx) return;
    var ctx = nakCtx;
    var Wd = 300, Hd = 156;
    var L = 9, R = 291, T = 18, B = 126;

    ctx.setTransform(nakDpr, 0, 0, nakDpr, 0, 0);
    ctx.clearRect(0, 0, Wd, Hd);

    function tx(temp) { return L + ((0 - temp) / 25) * (R - L); }
    function hy(hum) { return B - hum * (B - T); }

    var edges = [0, -4, -8, -12, -17.6, -21.8, -25];
    var labels = ['板', '扇', '星板', '枝晶', '蕨', '柱'];
    var active = -1;
    for (var i = 0; i < labels.length; i++) {
      if (state.temp <= edges[i] && state.temp >= edges[i + 1]) active = i;
    }

    for (i = 0; i < labels.length; i++) {
      var x0 = tx(edges[i]);
      var x1 = tx(edges[i + 1]);
      ctx.fillStyle = i === active ? 'rgba(169, 220, 236, 0.17)' : (i % 2 ? 'rgba(169, 220, 236, 0.035)' : 'rgba(169, 220, 236, 0.065)');
      ctx.fillRect(x0, T, x1 - x0, B - T);
      ctx.strokeStyle = 'rgba(169, 220, 236, 0.16)';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(x0, T);
      ctx.lineTo(x0, B);
      ctx.stroke();
    }

    /* 网格 */
    ctx.strokeStyle = 'rgba(169, 220, 236, 0.09)';
    ctx.lineWidth = 0.6;
    for (i = 1; i < 4; i++) {
      var gy = T + (B - T) * i / 4;
      ctx.beginPath();
      ctx.moveTo(L, gy);
      ctx.lineTo(R, gy);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(169, 220, 236, 0.26)';
    ctx.beginPath();
    ctx.moveTo(L, B);
    ctx.lineTo(R, B);
    ctx.moveTo(L, T);
    ctx.lineTo(L, B);
    ctx.stroke();

    /* 区带标签 */
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '9px "Noto Sans SC", "Microsoft YaHei", sans-serif';
    for (i = 0; i < labels.length; i++) {
      var cx = (tx(edges[i]) + tx(edges[i + 1])) / 2;
      ctx.fillStyle = i === active ? 'rgba(232, 250, 255, 1)' : 'rgba(158, 184, 202, 0.72)';
      ctx.fillText(labels[i], cx, T + 10);
    }

    /* 坐标文字 */
    ctx.font = '7px "Noto Sans SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = 'rgba(140, 166, 186, 0.95)';
    ctx.textAlign = 'left';
    ctx.fillText('过饱和度', L, 8);
    ctx.fillText('0', L - 1, B + 10);
    ctx.textAlign = 'center';
    ctx.fillText('0', tx(0) - 3, B + 10);
    ctx.fillText('−10', tx(-10), B + 10);
    ctx.fillText('−20', tx(-20), B + 10);
    ctx.textAlign = 'right';
    ctx.fillText('温度 / °C', R, B + 22);

    /* 当前点 */
    var px = tx(state.temp);
    var py = hy(state.hum);

    ctx.strokeStyle = 'rgba(216, 243, 255, 0.30)';
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(L, py);
    ctx.lineTo(px, py);
    ctx.moveTo(px, B);
    ctx.lineTo(px, py);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.globalCompositeOperation = 'lighter';
    var glow = ctx.createRadialGradient(px, py, 0, px, py, 13);
    glow.addColorStop(0, 'rgba(190, 242, 255, 0.95)');
    glow.addColorStop(0.35, 'rgba(140, 218, 250, 0.45)');
    glow.addColorStop(1, 'rgba(120, 200, 240, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(px, py, 13, 0, TAU);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';

    ctx.fillStyle = '#f4fcff';
    ctx.beginPath();
    ctx.arc(px, py, 2.2, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(232, 250, 255, 0.7)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.arc(px, py, 4.2, 0, TAU);
    ctx.stroke();
  }

  /* ---------------- 标本册 ---------------- */
  var PRESETS = [
    { temp: -2.0, hum: 0.34, seed: 3101 },
    { temp: -6.4, hum: 0.58, seed: 3102 },
    { temp: -10.6, hum: 0.66, seed: 3103 },
    { temp: -15.6, hum: 0.76, seed: 3104 },
    { temp: -20.4, hum: 0.88, seed: 3105 }
  ];

  function buildSlots() {
    el.atlasSlots.innerHTML = '';
    for (var i = 0; i < 5; i++) {
      var slot = document.createElement('div');
      slot.className = 'slot';
      slot.setAttribute('role', 'button');
      slot.setAttribute('aria-label', '标本位置 ' + (i + 1));
      var img = document.createElement('img');
      img.alt = '';
      var idx = document.createElement('span');
      idx.className = 'slot-index';
      idx.textContent = pad2(i + 1);
      slot.appendChild(img);
      slot.appendChild(idx);
      slot.addEventListener('click', (function (n) {
        return function () { loadAtlasItem(n); };
      })(i));
      el.atlasSlots.appendChild(slot);
    }
    refreshSlots();
  }

  function refreshSlots() {
    var slots = el.atlasSlots.children;
    for (var i = 0; i < slots.length; i++) {
      var slot = slots[i];
      var item = state.gallery[i];
      var img = slot.querySelector('img');
      if (item) {
        if (img.getAttribute('src') !== item.thumb) img.src = item.thumb;
        slot.classList.add('is-filled');
      } else {
        slot.classList.remove('is-filled');
        img.removeAttribute('src');
      }
    }
    el.atlasCount.textContent = pad2(state.gallery.length) + ' / 05';
  }

  function loadAtlasItem(i) {
    var item = state.gallery[i];
    if (!item) { toast('这只标本格里还没有雪'); return; }
    state.temp = item.temp;
    state.hum = item.hum;
    state.seed = item.seed;
    syncInputs();
    rebuildCrystal(false, 1024);
    if (state.focus) updateFocusCaption();
    toast('已载入 ' + item.habit.cn + ' · NO.' + pad2(i + 1));
    closeOverlays();
    setFocus(false);
  }

  function addSpecimen() {
    if (state.gallery.length >= 5) {
      toast('标本册已满 · 可在册中重新观察');
      return;
    }
    var item = {
      temp: state.temp,
      hum: state.hum,
      seed: state.seed,
      habit: spec.habit,
      thumb: W.Crystal.thumbnail(state.temp, state.hum, state.seed, 360)
    };
    state.gallery.push(item);
    refreshSlots();
    var slots = el.atlasSlots.children;
    var slot = slots[state.gallery.length - 1];
    if (slot) {
      slot.classList.add('is-just-added');
      setTimeout(function () { slot.classList.remove('is-just-added'); }, 1300);
    }
    chime();
    toast('收藏成功 · ' + spec.habit.cn + ' 已收入标本册');
  }

  function prefillGallery() {
    state.gallery = [];
    for (var i = 0; i < 4; i++) {
      var p = PRESETS[i];
      var s = W.Crystal.generate(p);
      state.gallery.push({
        temp: p.temp,
        hum: p.hum,
        seed: p.seed,
        habit: s.habit,
        thumb: W.Crystal.thumbnail(p.temp, p.hum, p.seed, 360)
      });
    }
    refreshSlots();
  }

  /* ---------------- 全屏层 ---------------- */
  function openGallery() {
    buildGalleryCards();
    el.galleryOverlay.hidden = false;
    state.overlay = 'gallery';
    body.classList.add('has-overlay');
  }

  function buildGalleryCards() {
    el.galleryGrid.innerHTML = '';
    if (!state.gallery.length) {
      el.galleryGrid.style.gridTemplateColumns = '1fr';
      el.galleryGrid.style.maxWidth = '640px';
      var empty = document.createElement('div');
      empty.className = 'gallery-empty';
      empty.textContent = '还没有收藏任何雪晶 · 点击「收入标本册」保存此刻';
      empty.style.gridColumn = '1 / -1';
      el.galleryGrid.appendChild(empty);
      return;
    }
    var cols = Math.min(state.gallery.length, 5);
    el.galleryGrid.style.gridTemplateColumns = 'repeat(' + cols + ', minmax(0, 1fr))';
    el.galleryGrid.style.maxWidth = (cols * 280) + 'px';
    for (var i = 0; i < state.gallery.length; i++) {
      var item = state.gallery[i];
      if (!item.large) item.large = W.Crystal.thumbnail(item.temp, item.hum, item.seed, 480);
      var card = document.createElement('div');
      card.className = 'gallery-card';
      card.innerHTML =
        '<img src="' + item.large + '" alt="' + item.habit.cn + '">' +
        '<div class="gc-meta"><span class="gc-name">' + item.habit.cn + '</span>' +
        '<span class="gc-idx">NO. ' + pad2(i + 1) + '</span></div>' +
        '<div class="gc-params"><span>' + fmtTemp(item.temp) + ' °C</span><span>RH ' + item.hum.toFixed(2) + '</span><span>' + item.habit.code + '</span></div>';
      card.addEventListener('click', (function (n) {
        return function () { loadAtlasItem(n); };
      })(i));
      el.galleryGrid.appendChild(card);
    }
  }

  function openAbout() {
    el.aboutOverlay.hidden = false;
    state.overlay = 'about';
    body.classList.add('has-overlay');
  }

  function closeOverlays() {
    el.galleryOverlay.hidden = true;
    el.aboutOverlay.hidden = true;
    state.overlay = null;
    body.classList.remove('has-overlay');
  }

  /* ---------------- 特写 ---------------- */
  function setFocus(on) {
    if (state.focus === on) return;
    state.focus = on;
    body.classList.toggle('is-focus', on);
    if (on) {
      el.focusCaption.hidden = false;
      updateFocusCaption();
    }
  }

  /* ---------------- 声音 ---------------- */
  var audio = {
    ctx: null,
    master: null,
    windGain: null,
    enabled: false
  };

  function ensureAudio() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    if (!audio.ctx) {
      audio.ctx = new AC();
      audio.master = audio.ctx.createGain();
      audio.master.gain.value = 0;
      audio.master.connect(audio.ctx.destination);

      var len = Math.floor(audio.ctx.sampleRate * 2.2);
      var buffer = audio.ctx.createBuffer(1, len, audio.ctx.sampleRate);
      var data = buffer.getChannelData(0);
      var last = 0;
      for (var i = 0; i < len; i++) {
        var white = Math.random() * 2 - 1;
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 3.2;
      }
      var src = audio.ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      var filter = audio.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      filter.Q.value = 0.6;
      audio.windGain = audio.ctx.createGain();
      audio.windGain.gain.value = 0.55;
      src.connect(filter);
      filter.connect(audio.windGain);
      audio.windGain.connect(audio.master);
      src.start();
    }
    if (audio.ctx.state === 'suspended') audio.ctx.resume();
    return true;
  }

  function toggleSound() {
    if (!ensureAudio()) { toast('当前浏览器不支持音频'); return; }
    audio.enabled = !audio.enabled;
    var now = audio.ctx.currentTime;
    audio.master.gain.cancelScheduledValues(now);
    audio.master.gain.setTargetAtTime(audio.enabled ? 0.05 : 0.0001, now, 0.6);
    el.btnSound.setAttribute('aria-pressed', audio.enabled ? 'true' : 'false');
    el.btnSound.querySelector('em').textContent = audio.enabled ? 'ON' : 'OFF';
  }

  function chime() {
    if (!audio.enabled || !audio.ctx) return;
    var now = audio.ctx.currentTime;
    var freqs = [784, 1176, 1568];
    for (var i = 0; i < freqs.length; i++) {
      var osc = audio.ctx.createOscillator();
      var g = audio.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freqs[i];
      g.gain.setValueAtTime(0, now + i * 0.05);
      g.gain.linearRampToValueAtTime(0.10 / (i + 1), now + i * 0.05 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.05 + 1.8);
      osc.connect(g);
      g.connect(audio.master);
      osc.start(now + i * 0.05);
      osc.stop(now + i * 0.05 + 1.9);
    }
  }

  /* ---------------- 提示 ---------------- */
  var toastTimer = null;
  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.toast.classList.remove('is-show'); }, 2400);
  }

  /* ---------------- 滑块 ---------------- */
  var slideTimer = null;
  var sliderBusy = false;

  function syncInputs() {
    el.temp.value = state.temp.toFixed(1);
    el.hum.value = state.hum.toFixed(2);
  }

  function onSlide() {
    sliderBusy = true;
    rebuildCrystal(true, 680);
    clearTimeout(slideTimer);
    slideTimer = setTimeout(function () {
      sliderBusy = false;
      rebuildCrystal(false, 1024);
    }, 260);
  }

  el.temp.addEventListener('input', function () {
    state.temp = parseFloat(this.value);
    updateHUD();
    drawNakaya();
    onSlide();
  });
  el.hum.addEventListener('input', function () {
    state.hum = parseFloat(this.value);
    updateHUD();
    drawNakaya();
    onSlide();
  });

  /* ---------------- 按钮与快捷键 ---------------- */
  $('#btnSeed').addEventListener('click', function () {
    state.seed = (Math.random() * 1000000) | 0 || 1;
    rebuildCrystal(false, 1024);
    toast('新的种子 · 同一场冬天，另一片雪');
  });
  $('#btnCatch').addEventListener('click', addSpecimen);
  el.btnSound.addEventListener('click', toggleSound);
  $('#btnAbout').addEventListener('click', function () {
    if (state.overlay === 'about') closeOverlays(); else openAbout();
  });
  el.btnFull.addEventListener('click', function () {
    if (!document.fullscreenElement) {
      if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(function () {});
      }
    } else if (document.exitFullscreen) {
      document.exitFullscreen();
    }
  });

  Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function (btn) {
    btn.addEventListener('click', closeOverlays);
  });
  el.galleryOverlay.addEventListener('click', function (e) {
    if (e.target === el.galleryOverlay) closeOverlays();
  });
  el.aboutOverlay.addEventListener('click', function (e) {
    if (e.target === el.aboutOverlay) closeOverlays();
  });

  document.addEventListener('keydown', function (e) {
    var tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    var key = e.key;
    if (key === 'Escape') {
      if (state.overlay) { closeOverlays(); return; }
      if (state.focus) { setFocus(false); return; }
      return;
    }
    if (state.overlay) return;

    if (key === ' ' || key === 'Spacebar') {
      e.preventDefault();
      toggleFreeze();
      return;
    }
    var k = key.toLowerCase();
    if (k === 'r') {
      state.seed = (Math.random() * 1000000) | 0 || 1;
      rebuildCrystal(false, 1024);
      toast('新的种子 · 同一场冬天，另一片雪');
    } else if (k === 's') {
      addSpecimen();
    } else if (k === 'g') {
      openGallery();
    } else if (k === 'h') {
      openAbout();
    } else if (k === 'f') {
      el.btnFull.click();
    } else if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'ArrowDown') {
      e.preventDefault();
      if (key === 'ArrowLeft') state.temp = N.clamp(state.temp + 0.5, -25, 0);
      if (key === 'ArrowRight') state.temp = N.clamp(state.temp - 0.5, -25, 0);
      if (key === 'ArrowUp') state.hum = N.clamp(state.hum + 0.02, 0.1, 1);
      if (key === 'ArrowDown') state.hum = N.clamp(state.hum - 0.02, 0.1, 1);
      syncInputs();
      rebuildCrystal(false, 1024);
    }
  });

  function toggleFreeze() {
    state.frozen = !state.frozen;
    scene.frozen = state.frozen;
    if (state.frozen) {
      growth = 1;
      el.freezeTag.hidden = false;
      toast('时间已凝固 · 按空格继续');
    } else {
      el.freezeTag.hidden = true;
      toast('时间继续流动');
    }
  }

  /* ---------------- 标本交互 ---------------- */
  specCanvas.addEventListener('pointerdown', function (e) {
    drag = { x: e.clientX, rot: userRot };
    moved = false;
    specCanvas.classList.add('is-dragging');
    if (specCanvas.setPointerCapture) specCanvas.setPointerCapture(e.pointerId);
  });
  specCanvas.addEventListener('pointermove', function (e) {
    if (!drag) return;
    var dx = e.clientX - drag.x;
    if (Math.abs(dx) > 3) moved = true;
    userRot = drag.rot + dx * 0.007;
  });
  function endDrag(e) {
    if (!drag) return;
    specCanvas.classList.remove('is-dragging');
    if (specCanvas.releasePointerCapture && e.pointerId !== undefined) {
      try { specCanvas.releasePointerCapture(e.pointerId); } catch (err) {}
    }
    drag = null;
    if (!moved) setFocus(!state.focus);
  }
  specCanvas.addEventListener('pointerup', endDrag);
  specCanvas.addEventListener('pointercancel', function () { drag = null; specCanvas.classList.remove('is-dragging'); });

  /* 指针唤风 */
  window.addEventListener('pointermove', function (e) {
    scene.setPointer(e.clientX, e.clientY);
  }, { passive: true });
  window.addEventListener('pointerleave', function () { scene.releasePointer(false); });
  window.addEventListener('blur', function () { scene.releasePointer(); });

  document.addEventListener('pointerdown', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('.dock, .atlas, .topbar, .specimen-wrap, .overlay, .focus-caption')) return;
    scene.pulse(e.clientX, e.clientY);
  });

  window.addEventListener('resize', function () {
    scene.resize();
    resizeSpecimen();
    scene.render(0, true);
    drawSpecimen(scene.time);
    drawNakaya();
  });

  /* ---------------- 启动 ---------------- */
  body.classList.toggle('is-capture', CAPTURE);
  resizeSpecimen();
  setupNakaya();
  syncInputs();
  rebuildCrystal(true, CAPTURE ? 1024 : 1024);
  buildSlots();

  if (CAPTURE) {
    state.frozen = true;
    scene.frozen = true;
    el.freezeTag.hidden = true;
    if (VIEW === 'atlas') { prefillGallery(); }
  }

  function finishInit() {
    if (CAPTURE) {
      /* 预先推演风雪，得到稳定的构图 */
      scene.frozen = false;
      for (var i = 0; i < 520; i++) scene.update(1 / 60);
      scene.frozen = true;
      growth = 1;
      scene.render(0, true);
      drawSpecimen(scene.time);
      drawNakaya();
      if (VIEW === 'focus') setFocus(true);
      if (VIEW === 'atlas') openGallery();
      if (VIEW === 'about') openAbout();
      body.classList.remove('is-loading');
      body.classList.add('is-ready');
      requestAnimationFrame(function () {
        scene.render(0, true);
        drawSpecimen(scene.time);
        document.documentElement.dataset.ready = '1';
      });
      return;
    }

    body.classList.remove('is-loading');
    body.classList.add('is-ready');
    startLoop();
    if (VIEW === 'focus') setFocus(true);
    if (VIEW === 'atlas') openGallery();
    if (VIEW === 'about') openAbout();
    document.documentElement.dataset.ready = '1';
  }

  var last = performance.now();
  var qAcc = 0, qFrames = 0, qChecked = 0;

  function startLoop() {
    last = performance.now();
    requestAnimationFrame(loop);
  }

  function loop(now) {
    var dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    if (!state.frozen) {
      scene.update(dt);
      if (growth < 1) {
        growth = N.clamp((now - growthStart) / 1500, 0, 1);
      }
    }
    scene.render(dt);
    drawSpecimen(scene.time);

    /* 自适应画质：持续掉帧时减少雪量 */
    qAcc += dt;
    qFrames++;
    if (qFrames >= 110) {
      var avg = qAcc / qFrames;
      qAcc = 0; qFrames = 0;
      if (avg > 0.024 && scene.quality > 0.55) {
        scene.setQuality(scene.quality - 0.15);
      }
      qChecked++;
    }

    requestAnimationFrame(loop);
  }

  document.addEventListener('visibilitychange', function () {
    last = performance.now();
  });

  window.addEventListener('fullscreenchange', function () {
    var em = el.btnFull.querySelector('em');
    if (em) em.textContent = document.fullscreenElement ? 'EXIT' : 'F';
  });

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () {
      resizeSpecimen();
      drawSpecimen(0);
      finishInit();
    });
  } else {
    setTimeout(finishInit, 60);
  }

  /* 暴露少量调试信息 */
  window.__WINTER__ = {
    state: state,
    scene: scene,
    get spec() { return spec; },
    ready: false
  };
})();