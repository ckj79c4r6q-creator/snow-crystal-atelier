/* ============================================================
   scene.js — 冬夜场景：星空 / 极光 / 雪岭 / 松林 / 小屋 / 风雪场
   ============================================================ */
(function (global) {
  'use strict';

  var W = global.Winter = global.Winter || {};
  var N = W.Noise;
  var TAU = Math.PI * 2;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function makeCanvas(w, h, dpr) {
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * dpr));
    c.height = Math.max(1, Math.round(h * dpr));
    var ctx = c.getContext('2d');
    ctx.scale(dpr, dpr);
    return { canvas: c, ctx: ctx };
  }

  /* 中点位移山脊线 */
  function ridgeValues(seed, points, roughness) {
    var rnd = N.mulberry32(seed);
    var arr = new Float32Array(points + 1);
    arr[0] = 0.25 + rnd() * 0.4;
    arr[points] = 0.2 + rnd() * 0.5;
    var step = points;
    var scale = 0.65;
    while (step > 1) {
      var half = step / 2;
      for (var i = half; i < points; i += step) {
        arr[i] = (arr[i - half] + arr[i + half]) * 0.5 + (rnd() - 0.5) * scale;
      }
      step = half;
      scale *= roughness;
    }
    var min = Infinity, max = -Infinity;
    for (var j = 0; j <= points; j++) {
      if (arr[j] < min) min = arr[j];
      if (arr[j] > max) max = arr[j];
    }
    var span = Math.max(0.0001, max - min);
    for (var k = 0; k <= points; k++) arr[k] = (arr[k] - min) / span;
    return arr;
  }

  function Scene(bgCanvas, fxCanvas) {
    this.bg = bgCanvas;
    this.fx = fxCanvas;
    this.bgCtx = bgCanvas.getContext('2d');
    this.fxCtx = fxCanvas.getContext('2d');
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.time = 0;
    this.frozen = false;
    this.quality = 1;
    this.pointer = { x: -9999, y: -9999, px: -9999, py: -9999, active: false, vx: 0, vy: 0 };
    this.stars = [];
    this.snow = [];
    this.fg = [];
    this.crystalSprites = [];
    this.auroraClock = 0;
    this.auroraCanvas = null;
    this.auroraCtx = null;
    this.initSprites();
    this.resize();
  }

  Scene.prototype.initSprites = function () {
    /* 柔光点 */
    var s = 64;
    var c = document.createElement('canvas');
    c.width = c.height = s;
    var g = c.getContext('2d');
    var grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.28, 'rgba(238,249,255,0.9)');
    grd.addColorStop(0.62, 'rgba(205,235,250,0.28)');
    grd.addColorStop(1, 'rgba(205,235,250,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, s, s);
    this.dotSprite = c;

    /* 近景光斑（环状 bokeh） */
    s = 128;
    c = document.createElement('canvas');
    c.width = c.height = s;
    g = c.getContext('2d');
    grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grd.addColorStop(0, 'rgba(230,246,255,0.02)');
    grd.addColorStop(0.55, 'rgba(200,235,250,0.05)');
    grd.addColorStop(0.78, 'rgba(220,245,255,0.26)');
    grd.addColorStop(0.92, 'rgba(190,230,250,0.10)');
    grd.addColorStop(1, 'rgba(190,230,250,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(s / 2, s / 2, s / 2, 0, TAU);
    g.fill();
    this.bokehSprite = c;

    /* 前景雪花晶体（低细节渲染） */
    if (W.Crystal) {
      var presets = [
        { temp: -15, hum: 0.86, seed: 901 },
        { temp: -19, hum: 0.62, seed: 902 },
        { temp: -11, hum: 0.92, seed: 903 },
        { temp: -6, hum: 0.45, seed: 904 },
        { temp: -16.5, hum: 0.72, seed: 905 }
      ];
      for (var i = 0; i < presets.length; i++) {
        var sp = W.Crystal.generate(presets[i]);
        this.crystalSprites.push(W.Crystal.paint(sp, 320));
      }
    }
  };

  Scene.prototype.resize = function () {
    this.w = Math.max(320, global.innerWidth || 1280);
    this.h = Math.max(320, global.innerHeight || 720);
    this.dpr = Math.min(global.devicePixelRatio || 1, 2);

    var b = this.bg;
    b.width = Math.round(this.w * this.dpr);
    b.height = Math.round(this.h * this.dpr);
    b.style.width = this.w + 'px';
    b.style.height = this.h + 'px';
    this.bgCtx = b.getContext('2d');
    this.bgCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    var f = this.fx;
    f.width = Math.round(this.w * this.dpr);
    f.height = Math.round(this.h * this.dpr);
    f.style.width = this.w + 'px';
    f.style.height = this.h + 'px';
    this.fxCtx = f.getContext('2d');
    this.fxCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    this.buildSky();
    this.buildRidges();
    this.buildAurora();
    this.buildStars();
    this.buildSnow();
    this.auroraClock = 0;
    this.renderAurora(0);
  };

  Scene.prototype.buildSky = function () {
    var w = this.w, h = this.h;
    var layer = makeCanvas(w, h, this.dpr);
    var ctx = layer.ctx;

    var sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#01050c');
    sky.addColorStop(0.22, '#04101e');
    sky.addColorStop(0.46, '#071827');
    sky.addColorStop(0.64, '#0b2233');
    sky.addColorStop(0.76, '#123246');
    sky.addColorStop(0.86, '#0a1c2a');
    sky.addColorStop(1, '#030a12');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    /* 月晕 */
    var mx = w * 0.785, my = h * 0.155;
    var halo = ctx.createRadialGradient(mx, my, 0, mx, my, Math.min(w, h) * 0.38);
    halo.addColorStop(0, 'rgba(190, 224, 240, 0.17)');
    halo.addColorStop(0.16, 'rgba(150, 200, 225, 0.085)');
    halo.addColorStop(0.55, 'rgba(90, 150, 185, 0.028)');
    halo.addColorStop(1, 'rgba(60, 120, 160, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, w, h);

    /* 一层极淡的银河斜带 */
    ctx.save();
    ctx.translate(w * 0.42, h * 0.32);
    ctx.rotate(-0.42);
    var band = ctx.createLinearGradient(0, -h * 0.16, 0, h * 0.16);
    band.addColorStop(0, 'rgba(120, 160, 200, 0)');
    band.addColorStop(0.5, 'rgba(140, 180, 215, 0.035)');
    band.addColorStop(1, 'rgba(120, 160, 200, 0)');
    ctx.fillStyle = band;
    ctx.fillRect(-w * 0.7, -h * 0.16, w * 1.4, h * 0.32);
    ctx.restore();

    /* 贴近地平线的薄雾与极光反射，拉开山体层次 */
    var haze = ctx.createLinearGradient(0, h * 0.50, 0, h * 0.80);
    haze.addColorStop(0, 'rgba(76, 142, 172, 0)');
    haze.addColorStop(0.58, 'rgba(76, 142, 172, 0.11)');
    haze.addColorStop(0.78, 'rgba(60, 120, 150, 0.05)');
    haze.addColorStop(1, 'rgba(60, 120, 150, 0)');
    ctx.fillStyle = haze;
    ctx.fillRect(0, h * 0.50, w, h * 0.30);

    var hg = ctx.createRadialGradient(w * 0.46, h * 0.74, 0, w * 0.46, h * 0.74, w * 0.52);
    hg.addColorStop(0, 'rgba(88, 176, 190, 0.075)');
    hg.addColorStop(0.45, 'rgba(70, 145, 175, 0.035)');
    hg.addColorStop(1, 'rgba(60, 120, 150, 0)');
    ctx.fillStyle = hg;
    ctx.fillRect(0, h * 0.50, w, h * 0.32);

    this.skyLayer = layer.canvas;
  };

  Scene.prototype.buildRidges = function () {
    var w = this.w, h = this.h;
    var layer = makeCanvas(w, h, this.dpr);
    var ctx = layer.ctx;

    /* 月亮 */
    var mx = w * 0.79, my = h * 0.15;
    var mr = Math.min(w, h) * 0.036;
    var mglow = ctx.createRadialGradient(mx, my, mr * 0.6, mx, my, mr * 4.6);
    mglow.addColorStop(0, 'rgba(235, 248, 252, 0.22)');
    mglow.addColorStop(0.25, 'rgba(200, 232, 245, 0.085)');
    mglow.addColorStop(1, 'rgba(170, 215, 235, 0)');
    ctx.fillStyle = mglow;
    ctx.beginPath();
    ctx.arc(mx, my, mr * 4.6, 0, TAU);
    ctx.fill();

    var mg = ctx.createRadialGradient(mx - mr * 0.35, my - mr * 0.4, mr * 0.1, mx, my, mr);
    mg.addColorStop(0, '#fbfdfb');
    mg.addColorStop(0.58, '#e8f2f2');
    mg.addColorStop(0.88, '#c9dcdf');
    mg.addColorStop(1, '#b3cbd1');
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.arc(mx, my, mr, 0, TAU);
    ctx.fill();

    var crater = [
      [-0.3, -0.18, 0.16], [0.22, 0.1, 0.13], [-0.12, 0.34, 0.09],
      [0.35, -0.32, 0.08], [0.02, -0.42, 0.06], [-0.42, 0.12, 0.07]
    ];
    for (var ci = 0; ci < crater.length; ci++) {
      var cr = crater[ci];
      ctx.beginPath();
      ctx.arc(mx + cr[0] * mr, my + cr[1] * mr, cr[2] * mr, 0, TAU);
      ctx.fillStyle = 'rgba(150, 175, 182, 0.10)';
      ctx.fill();
    }

    var layers = [
      { base: 0.806, amp: 0.048, color: '#123149', seed: 7031, rim: 0, points: 120, rough: 0.55, glow: 0, smooth: 2 },
      { base: 0.844, amp: 0.034, color: '#081b2c', seed: 9173, rim: 0, points: 140, rough: 0.54, glow: 0, smooth: 2 },
      { base: 0.876, amp: 0.024, color: '#030b14', seed: 4421, rim: 0, points: 160, rough: 0.52, glow: 0, smooth: 1 }
    ];

    for (var li = 0; li < layers.length; li++) {
      var L = layers[li];
      var pts = ridgeValues(L.seed, L.points, L.rough);
      var dx = w / L.points;
      var ys = [];
      var i, t;
      for (i = 0; i <= L.points; i++) {
        t = i / L.points;
        var shape = 0.10 + 0.90 * pts[i];
        ys.push(h * L.base - shape * h * L.amp - Math.sin(t * Math.PI) * h * 0.010);
      }

      /* 平滑山脊，得到自然起伏而非锯齿 */
      for (var sp = 0; sp < L.smooth; sp++) {
        var smoothYs = ys.slice();
        for (i = 1; i < L.points; i++) {
          smoothYs[i] = (ys[i - 1] + ys[i] * 2 + ys[i + 1]) * 0.25;
        }
        ys = smoothYs;
      }

      ctx.beginPath();
      ctx.moveTo(0, h);
      for (i = 0; i <= L.points; i++) ctx.lineTo(i * dx, ys[i]);
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = L.color;
      ctx.fill();

      /* 山体内渐变：上缘略亮，底部沉入夜雾 */
      var vg = ctx.createLinearGradient(0, h * (L.base - L.amp), 0, h);
      vg.addColorStop(0, 'rgba(120, 170, 200, 0.045)');
      vg.addColorStop(0.55, 'rgba(0, 0, 0, 0.10)');
      vg.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
      ctx.fillStyle = vg;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (i = 0; i <= L.points; i++) ctx.lineTo(i * dx, ys[i]);
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      /* 山脊积雪：沿峰顶铺一条渐隐的雪线 */
      if (L.rim > 0) {
        var minY = Infinity;
        for (i = 0; i <= L.points; i++) if (ys[i] < minY) minY = ys[i];
        var cg = ctx.createLinearGradient(0, minY - 4, 0, minY + 46);
        cg.addColorStop(0, 'rgba(214, 238, 248, 0)');
        cg.addColorStop(0.22, 'rgba(214, 238, 248, ' + (L.rim * 0.85) + ')');
        cg.addColorStop(0.62, 'rgba(200, 232, 246, ' + (L.rim * 0.32) + ')');
        cg.addColorStop(1, 'rgba(200, 232, 246, 0)');
        ctx.save();
        ctx.lineJoin = 'round';
        ctx.strokeStyle = cg;
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(0, ys[0]);
        for (i = 1; i <= L.points; i++) ctx.lineTo(i * dx, ys[i]);
        ctx.stroke();
        ctx.restore();
      }

      if (li === layers.length - 1) this.nearRidge = ys;
    }

    /* 雪原地面 */
    var ground = ctx.createLinearGradient(0, h * 0.845, 0, h);
    ground.addColorStop(0, '#0d2132');
    ground.addColorStop(0.22, '#081827');
    ground.addColorStop(1, '#02080f');
    ctx.fillStyle = ground;
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, h * 0.878);
    for (var gx = 0; gx <= w; gx += w / 28) {
      ctx.lineTo(gx, h * 0.878 - Math.sin(gx / w * 5.4) * h * 0.010 - N.noise2(gx * 0.0022, 1.7) * h * 0.016);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    /* 雪原上的几道风痕 */
    ctx.save();
    ctx.globalAlpha = 0.05;
    var driftRnd = N.mulberry32(5521);
    for (var di = 0; di < 7; di++) {
      var dy = h * (0.90 + driftRnd() * 0.07);
      var dx0 = w * (0.05 + driftRnd() * 0.55);
      var wd = w * (0.08 + driftRnd() * 0.16);
      var dg = ctx.createLinearGradient(dx0, dy, dx0 + wd, dy);
      dg.addColorStop(0, 'rgba(190, 225, 242, 0)');
      dg.addColorStop(0.5, 'rgba(190, 225, 242, 0.55)');
      dg.addColorStop(1, 'rgba(190, 225, 242, 0)');
      ctx.strokeStyle = dg;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(dx0, dy);
      ctx.quadraticCurveTo(dx0 + wd * 0.5, dy - h * 0.008, dx0 + wd, dy);
      ctx.stroke();
    }
    ctx.restore();

    /* 松林：远树线 + 近树 */
    var rnd = N.mulberry32(8831);
    var farCount = Math.round(86 * clamp(w / 1920, 0.7, 1.3));
    for (var fi = 0; fi < farCount; fi++) {
      var fx0 = rnd() * w;
      var fy0 = h * (0.887 + rnd() * 0.014);
      var fh0 = h * (0.012 + rnd() * 0.026);
      this.drawPine(ctx, fx0, fy0, fh0, 0.5 + rnd() * 0.4, rnd, 'rgba(8, 20, 31, 0.92)', 0.06);
    }

    var treeCount = Math.round(64 * clamp(w / 1920, 0.7, 1.3));
    for (var ti = 0; ti < treeCount; ti++) {
      var tx = rnd() * w;
      var ty = h * (0.912 + rnd() * 0.030);
      var th = h * (0.038 + rnd() * 0.082);
      if (tx > w * 0.668 && tx < w * 0.748) continue;
      this.drawPine(ctx, tx, ty, th, 0.55 + rnd() * 0.5, rnd, 'rgba(3, 10, 17, 0.96)', 0.13);
    }

    /* 小屋 */
    this.drawCabin(ctx, w * 0.705, h * 0.905, h * 0.00017);

    this.ridgeLayer = layer.canvas;
    this.cabin = { x: w * 0.705, y: h * 0.905, s: h * 0.00017 };
  };

  Scene.prototype.drawPine = function (ctx, x, y, height, spread, rnd, color, snowAlpha) {
    var tiers = 4 + ((rnd() * 3) | 0);
    var width = height * 0.46 * spread;
    var ink = color || 'rgba(3, 10, 17, 0.96)';
    var snow = snowAlpha === undefined ? 0.12 : snowAlpha;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = ink;
    for (var i = 0; i < tiers; i++) {
      var f = i / tiers;
      var tierW = width * (1 - f * 0.72);
      var tierY = -height * (0.22 + f * 0.19);
      var tierH = height * 0.30;
      ctx.beginPath();
      ctx.moveTo(0, tierY - tierH);
      ctx.lineTo(-tierW * 0.5, tierY);
      ctx.lineTo(tierW * 0.5, tierY);
      ctx.closePath();
      ctx.fill();
      /* 枝头薄雪 */
      ctx.beginPath();
      ctx.moveTo(0, tierY - tierH);
      ctx.lineTo(-tierW * 0.30, tierY - tierH * 0.28);
      ctx.lineTo(tierW * 0.30, tierY - tierH * 0.28);
      ctx.closePath();
      ctx.fillStyle = 'rgba(170, 208, 226, ' + snow + ')';
      ctx.fill();
      ctx.fillStyle = ink;
    }
    ctx.fillStyle = 'rgba(3, 9, 15, 0.95)';
    ctx.fillRect(-1.1, -height * 0.16, 2.2, height * 0.16);
    ctx.restore();
  };

  Scene.prototype.drawCabin = function (ctx, x, y, s) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);

    /* 雪堆 */
    ctx.beginPath();
    ctx.ellipse(0, 10, 520, 110, 0, 0, TAU);
    ctx.fillStyle = 'rgba(10, 24, 38, 0.9)';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-20, 6, 470, 70, 0, Math.PI, TAU);
    ctx.fillStyle = 'rgba(180, 220, 238, 0.10)';
    ctx.fill();

    /* 墙体：原木 */
    ctx.fillStyle = '#140f0c';
    ctx.fillRect(-300, -260, 600, 270);
    ctx.strokeStyle = 'rgba(120, 92, 66, 0.22)';
    ctx.lineWidth = 2;
    for (var i = 0; i < 6; i++) {
      var yy = -250 + i * 44;
      ctx.beginPath();
      ctx.moveTo(-300, yy);
      ctx.lineTo(300, yy);
      ctx.stroke();
    }
    /* 屋顶 */
    ctx.beginPath();
    ctx.moveTo(-360, -250);
    ctx.lineTo(0, -470);
    ctx.lineTo(360, -250);
    ctx.closePath();
    ctx.fillStyle = '#0d0910';
    ctx.fill();
    /* 屋顶积雪 */
    ctx.beginPath();
    ctx.moveTo(-372, -258);
    ctx.lineTo(0, -505);
    ctx.lineTo(372, -258);
    ctx.lineTo(318, -240);
    ctx.quadraticCurveTo(0, -430, -318, -240);
    ctx.closePath();
    ctx.fillStyle = 'rgba(214, 238, 248, 0.9)';
    ctx.fill();

    /* 窗 */
    ctx.fillStyle = 'rgba(255, 205, 138, 0.80)';
    ctx.fillRect(-96, -176, 90, 104);
    ctx.fillStyle = 'rgba(255, 230, 180, 0.86)';
    ctx.fillRect(-88, -168, 74, 88);
    ctx.strokeStyle = 'rgba(40, 25, 18, 0.9)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-50, -176); ctx.lineTo(-50, -72);
    ctx.moveTo(-96, -124); ctx.lineTo(-6, -124);
    ctx.stroke();

    /* 门 */
    ctx.fillStyle = '#1b120d';
    ctx.fillRect(120, -180, 90, 190);
    ctx.strokeStyle = 'rgba(120, 90, 62, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(126, -174, 78, 178);

    /* 烟囱 */
    ctx.fillStyle = '#0b0b12';
    ctx.fillRect(188, -420, 58, 150);
    ctx.fillStyle = 'rgba(220, 240, 248, 0.75)';
    ctx.fillRect(184, -428, 66, 18);

    /* 门前的暖光落在雪上 */
    var spill = ctx.createRadialGradient(-20, 30, 0, -20, 30, 260);
    spill.addColorStop(0, 'rgba(255, 196, 124, 0.16)');
    spill.addColorStop(0.55, 'rgba(240, 165, 95, 0.05)');
    spill.addColorStop(1, 'rgba(240, 165, 95, 0)');
    ctx.fillStyle = spill;
    ctx.beginPath();
    ctx.ellipse(-40, 34, 300, 90, 0, 0, TAU);
    ctx.fill();

    /* 右侧木栅栏 */
    ctx.strokeStyle = 'rgba(7, 10, 14, 0.9)';
    ctx.fillStyle = 'rgba(7, 10, 14, 0.9)';
    for (var f = 0; f < 4; f++) {
      var px = 360 + f * 86;
      ctx.fillRect(px, -130, 9, 150);
      ctx.beginPath();
      ctx.moveTo(px - 3, -130);
      ctx.lineTo(px + 4, -142);
      ctx.lineTo(px + 12, -130);
      ctx.closePath();
      ctx.fillStyle = 'rgba(198, 228, 240, 0.35)';
      ctx.fill();
      ctx.fillStyle = 'rgba(7, 10, 14, 0.9)';
    }
    ctx.strokeStyle = 'rgba(9, 13, 18, 0.85)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(350, -86);
    ctx.lineTo(620, -86);
    ctx.moveTo(350, -30);
    ctx.lineTo(620, -30);
    ctx.stroke();

    ctx.restore();
  };

  Scene.prototype.buildAurora = function () {
    var w = Math.max(2, Math.floor(this.w / 2));
    var h = Math.max(2, Math.floor(this.h / 2));
    this.auroraCanvas = document.createElement('canvas');
    this.auroraCanvas.width = w;
    this.auroraCanvas.height = h;
    this.auroraCtx = this.auroraCanvas.getContext('2d');
    this.auroraCanvas.style.willChange = 'transform';
  };

  Scene.prototype.renderAurora = function (t) {
    var ctx = this.auroraCtx;
    if (!ctx) return;
    var w = this.auroraCanvas.width;
    var h = this.auroraCanvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    try { ctx.filter = 'blur(9px)'; } catch (e) {}

    var ribbons = [
      { base: 0.135, ampA: 0.040, alpha: 0.27, color: '86, 206, 190', width: 0.095, speed: 0.080, freq: 1.10 },
      { base: 0.190, ampA: 0.032, alpha: 0.17, color: '142, 138, 224', width: 0.070, speed: 0.058, freq: 0.80 },
      { base: 0.225, ampA: 0.024, alpha: 0.11, color: '86, 186, 204', width: 0.055, speed: 0.104, freq: 1.50 }
    ];

    for (var i = 0; i < ribbons.length; i++) {
      var rb = ribbons[i];
      var baseY = h * rb.base;
      var grad = ctx.createLinearGradient(0, baseY - h * 0.12, 0, baseY + h * 0.12);
      grad.addColorStop(0, 'rgba(' + rb.color + ', 0)');
      grad.addColorStop(0.42, 'rgba(' + rb.color + ', ' + rb.alpha + ')');
      grad.addColorStop(0.72, 'rgba(' + rb.color + ', ' + (rb.alpha * 0.35) + ')');
      grad.addColorStop(1, 'rgba(' + rb.color + ', 0)');

      ctx.beginPath();
      for (var x = -20; x <= w + 20; x += 14) {
        var nx = x / w;
        var y = baseY +
          Math.sin(nx * 6.4 + t * rb.speed + i * 1.9) * h * rb.ampA +
          Math.sin(nx * 13.7 - t * rb.speed * 0.7 + i) * h * rb.ampA * 0.42 +
          (N.noise2(nx * 2.1 + i * 4.3, t * 0.035) - 0.5) * h * 0.075;
        if (x === -20) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = grad;
      ctx.lineWidth = h * rb.width;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    /* 少量竖直光帘 */
    for (var k = 0; k < 12; k++) {
      var fx = (k / 12 + 0.02) * w;
      var ph = N.noise2(k * 0.37, 1.2);
      var len = h * (0.05 + 0.08 * ph);
      var y0 = h * 0.14 + Math.sin(t * 0.05 + k) * h * 0.012;
      var vg = ctx.createLinearGradient(0, y0, 0, y0 + len);
      vg.addColorStop(0, 'rgba(120, 226, 208, 0)');
      vg.addColorStop(0.5, 'rgba(120, 226, 208, ' + (0.022 + 0.02 * ph) + ')');
      vg.addColorStop(1, 'rgba(120, 226, 208, 0)');
      ctx.fillStyle = vg;
      ctx.fillRect(fx, y0, 1.2, len);
    }

    ctx.filter = 'none';
    ctx.globalCompositeOperation = 'source-over';
  };

  Scene.prototype.buildStars = function () {
    var rnd = N.mulberry32(61129);
    var count = Math.round(180 * clamp(this.w / 1920, 0.7, 1.2));
    this.stars = [];
    for (var i = 0; i < count; i++) {
      this.stars.push({
        x: rnd() * this.w,
        y: rnd() * this.h * 0.64,
        r: 0.4 + rnd() * 1.15,
        a: 0.18 + rnd() * 0.62,
        phase: rnd() * TAU,
        speed: 0.3 + rnd() * 1.1,
        big: rnd() > 0.93
      });
    }
  };

  Scene.prototype.buildSnow = function () {
    var count = Math.round(900 * this.quality * clamp(this.w / 1920, 0.75, 1.25));
    var rnd = N.mulberry32(778921);
    this.snow = [];
    var i;
    for (i = 0; i < count; i++) {
      var z = rnd();
      var near = rnd() < 0.16;
      this.snow.push({
        x: rnd() * this.w,
        y: rnd() * this.h,
        z: near ? 0.82 + rnd() * 0.18 : z,
        r: (near ? 0.9 + rnd() * 1.1 : 0.28 + z * 1.0),
        fall: 14 + (near ? 44 : z * 40) + rnd() * 10,
        vx: 0,
        vy: 0,
        phase: rnd() * TAU,
        spin: (rnd() - 0.5) * 0.8,
        alpha: near ? 0.38 + rnd() * 0.24 : 0.13 + z * 0.42
      });
    }
    this.snow.sort(function (a, b) { return a.z - b.z; });

    this.fg = [];
    for (i = 0; i < 30; i++) {
      this.fg.push({
        x: rnd() * this.w,
        y: rnd() * this.h,
        z: 0.85 + rnd() * 0.15,
        size: 2.0 + rnd() * 7.0,
        fall: 48 + rnd() * 40,
        vx: 0, vy: 0,
        phase: rnd() * TAU,
        alpha: 0.045 + rnd() * 0.09,
        crystal: rnd() > 0.78 ? this.crystalSprites[(rnd() * this.crystalSprites.length) | 0] : null,
        rot: rnd() * TAU,
        spin: (rnd() - 0.5) * 0.4
      });
    }
  };

  Scene.prototype.setPointer = function (x, y) {
    var p = this.pointer;
    if (p.active) {
      p.vx = x - p.x;
      p.vy = y - p.y;
    }
    p.px = p.x; p.py = p.y;
    p.x = x; p.y = y;
    p.active = true;
  };

  Scene.prototype.releasePointer = function () {
    this.pointer.active = false;
    this.pointer.vx = 0;
    this.pointer.vy = 0;
  };

  /* 点击时的一次风脉冲 */
  Scene.prototype.pulse = function (x, y) {
    var r = 240, r2 = r * r;
    var i, s, dx, dy, d, f;
    for (i = 0; i < this.snow.length; i++) {
      s = this.snow[i];
      dx = s.x - x; dy = s.y - y;
      var d2 = dx * dx + dy * dy;
      if (d2 < r2) {
        d = Math.sqrt(d2) || 0.001;
        f = (1 - d / r) * (120 + s.z * 160);
        s.vx += (dx / d) * f;
        s.vy += (dy / d) * f * 0.55;
      }
    }
    for (i = 0; i < this.fg.length; i++) {
      s = this.fg[i];
      dx = s.x - x; dy = s.y - y;
      var df2 = dx * dx + dy * dy;
      if (df2 < r2) {
        d = Math.sqrt(df2) || 0.001;
        f = (1 - d / r) * 130;
        s.vx += (dx / d) * f;
        s.vy += (dy / d) * f * 0.5;
      }
    }
  };

  Scene.prototype.update = function (dt, pointer) {
    if (this.frozen) return;
    dt = Math.min(0.05, dt || 0.016);
    this.time += dt;
    var t = this.time;
    var w = this.w, h = this.h;

    var gust = Math.sin(t * 0.27) * 0.5 + Math.sin(t * 0.11 + 1.7) * 0.3;
    var wind = (N.noise2(t * 0.055, 3.7) - 0.45) * 150 + gust * 42;

    var p = pointer || this.pointer;
    var pr = 230;
    var pr2 = pr * pr;
    var i, s;

    for (i = 0; i < this.snow.length; i++) {
      s = this.snow[i];
      var drift = (N.noise2(s.x * 0.0016 + t * 0.02, s.y * 0.0016) - 0.5) * (26 + s.z * 40);
      var fx = wind * (0.35 + s.z * 0.9) + drift;
      var fy = s.fall * (0.55 + s.z * 0.6);

      if (p.active) {
        var dx = s.x - p.x, dy = s.y - p.y;
        var d2 = dx * dx + dy * dy;
        if (d2 < pr2) {
          var d = Math.sqrt(d2) || 0.001;
          var f = (1 - d / pr) * (0.6 + s.z);
          var tangential = 190 * f;
          s.vx += ((-dy / d) * tangential + (-dx / d) * 34 * f) * dt;
          s.vy += ((dx / d) * tangential + (-dy / d) * 26 * f) * dt;
        }
      }

      s.vx *= 0.965;
      s.vy *= 0.965;
      s.x += (fx + s.vx) * dt;
      s.y += (fy + s.vy) * dt;
      s.phase += s.spin * dt * 2;

      if (s.y > h + 20) {
        s.y = -20;
        s.x = Math.random() * w;
        s.vx = s.vy = 0;
      }
      if (s.y < -40) s.y = h + 10;
      if (s.x < -30) s.x = w + 20;
      if (s.x > w + 30) s.x = -20;
    }

    for (i = 0; i < this.fg.length; i++) {
      s = this.fg[i];
      var fx2 = wind * (0.8 + s.z * 0.5) + (N.noise2(s.x * 0.002 + 4.2, t * 0.04) - 0.5) * 55;
      var fy2 = s.fall * (0.7 + s.z * 0.4);
      if (p.active) {
        var dx2 = s.x - p.x, dy2 = s.y - p.y;
        var dd2 = dx2 * dx2 + dy2 * dy2;
        if (dd2 < pr2) {
          var dd = Math.sqrt(dd2) || 0.001;
          var ff = (1 - dd / pr);
          s.vx += (-dy2 / dd) * 150 * ff * dt;
          s.vy += (dx2 / dd) * 150 * ff * dt;
        }
      }
      s.vx *= 0.97;
      s.vy *= 0.97;
      s.x += (fx2 + s.vx) * dt;
      s.y += (fy2 + s.vy) * dt;
      s.rot += s.spin * dt;
      s.phase += dt;
      if (s.y > h + 60) { s.y = -80; s.x = Math.random() * w; }
      if (s.x < -80) s.x = w + 60;
      if (s.x > w + 80) s.x = -60;
    }
  };

  Scene.prototype.drawStars = function (ctx, t) {
    for (var i = 0; i < this.stars.length; i++) {
      var s = this.stars[i];
      var tw = 0.55 + 0.45 * Math.sin(t * s.speed + s.phase);
      var a = s.a * tw;
      if (s.big) {
        ctx.strokeStyle = 'rgba(228, 244, 255, ' + (a * 0.7) + ')';
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(s.x - s.r * 2.6, s.y);
        ctx.lineTo(s.x + s.r * 2.6, s.y);
        ctx.moveTo(s.x, s.y - s.r * 2.6);
        ctx.lineTo(s.x, s.y + s.r * 2.6);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(232, 246, 255, ' + a + ')';
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, TAU);
      ctx.fill();
    }
  };

  Scene.prototype.drawSnow = function (ctx) {
    var i, s, size;
    for (i = 0; i < this.snow.length; i++) {
      s = this.snow[i];
      size = s.r * (3.4 + s.z * 3.4);
      ctx.globalAlpha = s.alpha * (0.55 + s.z * 0.45);
      ctx.drawImage(this.dotSprite, s.x - size / 2, s.y - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
  };

  Scene.prototype.drawForeground = function (ctx) {
    var i, s, size;
    for (i = 0; i < this.fg.length; i++) {
      s = this.fg[i];
      if (s.crystal) {
        size = s.size * 4.0;
        ctx.save();
        ctx.globalAlpha = s.alpha * 1.5;
        ctx.translate(s.x, s.y);
        ctx.rotate(s.rot);
        ctx.drawImage(s.crystal, -size / 2, -size / 2, size, size);
        ctx.restore();
      } else {
        size = s.size * 2.4;
        ctx.globalAlpha = s.alpha * 0.7;
        ctx.drawImage(this.bokehSprite, s.x - size / 2, s.y - size / 2, size, size);
      }
    }
    ctx.globalAlpha = 1;
  };

  Scene.prototype.drawCabinLight = function (ctx, t) {
    var c = this.cabin;
    if (!c) return;
    var s = c.s;
    var wx = c.x - 50 * s;
    var wy = c.y - 128 * s;
    var pulse = 0.78 + 0.22 * Math.sin(t * 1.15) + 0.05 * Math.sin(t * 3.7);
    var r = 225 * s;
    var g = ctx.createRadialGradient(wx, wy, 0, wx, wy, r);
    g.addColorStop(0, 'rgba(255, 203, 132, ' + (0.24 * pulse) + ')');
    g.addColorStop(0.28, 'rgba(238, 168, 96, ' + (0.085 * pulse) + ')');
    g.addColorStop(1, 'rgba(230, 150, 80, 0)');
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(wx, wy, r, 0, TAU);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';

    /* 炊烟 */
    for (var i = 0; i < 3; i++) {
      var ph = (t * 0.10 + i * 0.33) % 1;
      var sy = c.y - 428 * s - ph * 150 * s;
      var sx = c.x + 217 * s + Math.sin(ph * 4 + i) * 16 * s + ph * 24 * s;
      var sr = (6 + ph * 18) * s * 10;
      var a = (1 - ph) * 0.085;
      var sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr);
      sg.addColorStop(0, 'rgba(210, 225, 235, ' + a + ')');
      sg.addColorStop(1, 'rgba(210, 225, 235, 0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, TAU);
      ctx.fill();
    }
  };

  Scene.prototype.drawAurora = function (ctx, t) {
    if (!this.auroraCanvas) return;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.86;
    ctx.drawImage(this.auroraCanvas, 0, 0, this.w, this.h);
    ctx.restore();
  };

  Scene.prototype.render = function (dt, force) {
    if (!this.frozen || force) {
      if (this.time - this.auroraClock > 0.075) {
        this.auroraClock = this.time;
        this.renderAurora(this.time);
      }
    }

    var ctx = this.bgCtx;
    var w = this.w, h = this.h;
    ctx.clearRect(0, 0, w, h);
    if (this.skyLayer) ctx.drawImage(this.skyLayer, 0, 0, w, h);
    this.drawStars(ctx, this.time);
    this.drawAurora(ctx, this.time);
    if (this.ridgeLayer) ctx.drawImage(this.ridgeLayer, 0, 0, w, h);
    this.drawCabinLight(ctx, this.time);
    this.drawSnow(ctx);

    var fctx = this.fxCtx;
    fctx.clearRect(0, 0, w, h);
    this.drawForeground(fctx);
  };

  Scene.prototype.setQuality = function (q) {
    q = N.clamp(q, 0.5, 1);
    if (Math.abs(q - this.quality) < 0.08) return;
    this.quality = q;
    this.buildSnow();
  };

  W.Scene = Scene;
})(window);