/* ============================================================
   crystal.js — 参数化六重对称雪晶生长模型
   温度 / 过饱和度 → 形态权重 → 分形分枝 → 离屏冰晶贴图
   注：为视觉与交互表达服务，并非分子尺度的物理模拟
   ============================================================ */
(function (global) {
  'use strict';

  var W = global.Winter = global.Winter || {};
  var N = W.Noise;
  var TAU = Math.PI * 2;
  var DEG = Math.PI / 180;

  var HABITS = [
    { cn: '六棱板晶', en: 'HEXAGONAL PLATE', code: 'P·I' },
    { cn: '扇状板晶', en: 'SECTORED PLATE', code: 'P·II' },
    { cn: '星状板晶', en: 'STELLAR PLATE', code: 'P·III' },
    { cn: '星状枝晶', en: 'STELLAR DENDRITE', code: 'D·I' },
    { cn: '蕨状枝晶', en: 'FERN DENDRITE', code: 'D·II' },
    { cn: '六棱柱晶', en: 'HEXAGONAL COLUMN', code: 'C·I' }
  ];

  function gauss(x, mu, sigma) {
    var d = (x - mu) / sigma;
    return Math.exp(-0.5 * d * d);
  }

  /* 温度—过饱和度 → 连续形态权重 */
  function morphology(temp, hum) {
    var t = N.clamp(temp, -25, 0);
    var h = N.clamp(hum, 0, 1);

    var dend = gauss(t, -15, 4.6) * 0.90 + gauss(t, -11, 2.4) * 0.15;
    var fern = gauss(t, -19.8, 2.2) * 0.90;
    var sect = gauss(t, -6.2, 2.6) * 0.85;
    var plate = gauss(t, -2.2, 1.9) * 0.95 + gauss(t, -23.4, 1.6) * 0.85;
    var needle = gauss(t, -4.6, 1.4) * 0.90;

    var humBias = 0.40 + 0.60 * h;
    var branch = N.clamp((dend * 0.95 + fern * 0.80 + sect * 0.48 + needle * 0.12) * humBias, 0, 0.88);
    var density = N.clamp(0.14 + 0.80 * branch, 0, 0.86);
    var plateAmt = N.clamp(plate * (1.10 - 0.68 * branch) + 0.08 * (1 - h), 0, 1);

    return {
      dend: dend,
      fern: fern,
      sect: sect,
      plate: plate,
      needle: needle,
      branch: branch,
      density: density,
      plateAmt: plateAmt
    };
  }

  function habitIndex(temp, hum) {
    var idx;
    if (temp >= -3.8) idx = 0;
    else if (temp >= -8.2) idx = 1;
    else if (temp >= -12.2) idx = 2;
    else if (temp >= -17.6) idx = 3;
    else if (temp >= -21.8) idx = 4;
    else idx = 5;

    if (hum >= 0.82 && idx < 3) idx = 3;
    if (hum <= 0.30 && idx === 3) idx = 2;
    return idx;
  }

  function transform(u, v, k) {
    var a = -Math.PI / 2 + k * Math.PI / 3;
    var ca = Math.cos(a), sa = Math.sin(a);
    return { x: u * ca - v * sa, y: u * sa + v * ca };
  }

  /* ---------- 生成一枚雪晶的矢量数据 ---------- */
  function generate(opts) {
    opts = opts || {};
    var temp = typeof opts.temp === 'number' ? opts.temp : -15;
    var hum = typeof opts.hum === 'number' ? opts.hum : 0.72;
    var seed = (opts.seed | 0) || 1;

    var m = morphology(temp, hum);
    var habit = HABITS[habitIndex(temp, hum)];
    var rnd = N.mulberry32((seed ^ 0x9E3779B9) >>> 0);

    var plateAmt = m.plateAmt;
    var coreR = 0.135 + 0.150 * plateAmt;
    var armEnd = 0.950 - 0.245 * plateAmt - 0.14 * m.needle;
    if (armEnd < coreR + 0.18) armEnd = coreR + 0.18;

    var baseW = 0.0165 + 0.0060 * plateAmt + 0.0035 * (1 - m.branch);
    var phase = rnd() * TAU;
    var nPts = 24;
    var pts = [];
    var i, t;

    for (i = 0; i <= nPts; i++) {
      t = i / nPts;
      var r = coreR + (armEnd - coreR) * t;
      var wob = (Math.sin(t * 7.2 + phase) * 0.0048 + Math.sin(t * 18.5 + phase * 1.7) * 0.0018) * (0.35 + m.branch);
      var w = N.lerp(baseW, 0.0026, Math.pow(t, 0.72));
      pts.push({ u: r, v: wob, w: w });
    }

    /* 局部坐标（沿臂为 u，垂直为 v）的线段 */
    var localSegs = [];
    var localTips = [];
    var localPlates = [];

    function seg(u1, v1, u2, v2, w1, w2) {
      localSegs.push({ u1: u1, v1: v1, u2: u2, v2: v2, w1: w1, w2: w2 });
    }

    for (i = 0; i < nPts; i++) {
      seg(pts[i].u, pts[i].v, pts[i + 1].u, pts[i + 1].v, pts[i].w, pts[i + 1].w);
    }

    /* 侧枝（含二级分枝） */
    function buildBranch(u0, v0, angle, len, wStart, level, allowChildren, bend) {
      if (len < 0.008) return;
      var steps = level === 0 ? 7 : 4;
      var stepLen = len / steps;
      var u = u0, v = v0, a = angle;
      bend = bend || 0;
      for (var s = 0; s < steps; s++) {
        a += bend + (rnd() - 0.5) * 0.05;
        var u1 = u + Math.cos(a) * stepLen;
        var v1 = v + Math.sin(a) * stepLen;
        var f0 = s / steps, f1 = (s + 1) / steps;
        seg(u, v, u1, v1,
          N.lerp(wStart, wStart * 0.22, f0),
          N.lerp(wStart, wStart * 0.22, f1));

        /* 细小的羽状刺，让枝条像霜一样有毛边 */
        if (allowChildren && s > 0 && s < steps - 1 && rnd() < 0.48) {
          var tw = len * (0.075 + 0.10 * rnd());
          var ta = a + (rnd() < 0.5 ? -1 : 1) * (Math.PI / 3 + (rnd() - 0.5) * 0.25);
          seg(u1, v1,
            u1 + Math.cos(ta) * tw, v1 + Math.sin(ta) * tw,
            wStart * 0.32, wStart * 0.10);
        }

        if (allowChildren && s === 3 && rnd() < 0.72 * m.branch) {
          buildBranch(u1, v1, a + (rnd() < 0.5 ? -1 : 1) * Math.PI / 3,
            len * 0.46, wStart * 0.66, 1, false, 0);
        }
        if (allowChildren && s === 5 && rnd() < 0.34 * m.branch) {
          buildBranch(u1, v1, a + (rnd() < 0.5 ? -1 : 1) * Math.PI / 3,
            len * 0.30, wStart * 0.50, 1, false, 0);
        }
        u = u1; v = v1;
      }

      /* 枝端的双叉，让边缘呈蕾丝状 */
      if (allowChildren) {
        for (var fk = -1; fk <= 1; fk += 2) {
          var fa = a + fk * 0.42;
          seg(u, v,
            u + Math.cos(fa) * len * 0.20,
            v + Math.sin(fa) * len * 0.20,
            wStart * 0.24, wStart * 0.07);
        }
      }
      localTips.push({ u: u, v: v, r: 0.007 + 0.006 * rnd() });
    }

    var sideChance = 0.58 + 0.30 * m.density;
    var sideToggle = rnd() < 0.5 ? 1 : -1;
    for (i = 4; i < nPts - 1; i++) {
      t = i / nPts;
      if (rnd() > sideChance) continue;
      var dir = (i % 2 === 0 ? 1 : -1) * sideToggle;
      var len = (0.085 + 0.165 * m.branch) *
        (1 - 0.52 * t) *
        (0.55 + 0.75 * rnd()) *
        (1 - 0.28 * m.needle);
      var wa = (48 + 22 * rnd()) * DEG * dir;
      buildBranch(
        pts[i].u, pts[i].v,
        wa + (rnd() - 0.5) * 0.06,
        len,
        Math.max(0.0048, pts[i].w * 0.88),
        0,
        true,
        -0.032 * dir
      );

      /* 少量向另一侧伸展的短枝，避免过于规整 */
      if (rnd() < 0.22 * m.density) {
        buildBranch(
          pts[i].u, pts[i].v,
          -wa + (rnd() - 0.5) * 0.08,
          len * 0.58,
          Math.max(0.0032, pts[i].w * 0.55),
          0,
          true,
          0.032 * dir
        );
      }
    }

    /* 主臂端部的六角小片 */
    localPlates.push({
      u: armEnd, v: pts[nPts].v,
      r: 0.014 + 0.024 * plateAmt + 0.007 * m.needle,
      rot: 0,
      alpha: 0.9
    });
    localTips.push({ u: armEnd, v: pts[nPts].v, r: 0.014 + 0.018 * plateAmt });

    /* 复制为六重对称 */
    var segments = [];
    var tips = [];
    var plates = [];

    for (var k = 0; k < 6; k++) {
      var armAngle = -Math.PI / 2 + k * Math.PI / 3;

      for (i = 0; i < localSegs.length; i++) {
        var sgs = localSegs[i];
        var a1 = transform(sgs.u1, sgs.v1, k);
        var a2 = transform(sgs.u2, sgs.v2, k);
        segments.push({
          x1: a1.x, y1: a1.y, x2: a2.x, y2: a2.y,
          w1: sgs.w1, w2: sgs.w2
        });
      }
      for (i = 0; i < localTips.length; i++) {
        var tp = localTips[i];
        var pw = transform(tp.u, tp.v, k);
        tips.push({ x: pw.x, y: pw.y, r: tp.r });
      }
      for (i = 0; i < localPlates.length; i++) {
        var lp = localPlates[i];
        var pp = transform(lp.u, lp.v, k);
        plates.push({ x: pp.x, y: pp.y, r: lp.r, rot: armAngle, alpha: lp.alpha, rings: 0 });
      }
    }

    /* 副臂：在六条主臂之间补出 30° 方向的短枝，
       让轮廓更接近十二点的星状雪晶，而不是一棵树 */
    var secRnd = N.mulberry32((seed ^ 0x51ED270B) >>> 0);
    var secTwigs = [];
    for (var sj = 0; sj < 7; sj++) {
      secTwigs.push({
        t: 0.16 + sj * 0.10,
        side: sj % 2 ? 1 : -1,
        len: 0.024 + secRnd() * 0.042,
        ang: (56 + secRnd() * 12) * DEG
      });
    }
    for (var sk2 = 0; sk2 < 6; sk2++) {
      var secA = -Math.PI / 2 + (30 + sk2 * 60) * DEG;
      var secR0 = coreR * 0.92;
      var secR1 = 0.545 + 0.055 * (1 - plateAmt);
      var secN = 10;
      var prevP = null;
      for (var si2 = 0; si2 <= secN; si2++) {
        var st2 = si2 / secN;
        var sr2 = secR0 + (secR1 - secR0) * st2;
        var swob = Math.sin(st2 * 7.5 + sk2 * 1.3) * 0.004;
        var spx = Math.cos(secA) * sr2 - Math.sin(secA) * swob;
        var spy = Math.sin(secA) * sr2 + Math.cos(secA) * swob;
        if (prevP) {
          segments.push({
            x1: prevP.x, y1: prevP.y, x2: spx, y2: spy,
            w1: N.lerp(0.0082, 0.0018, (si2 - 1) / secN),
            w2: N.lerp(0.0082, 0.0018, st2)
          });
        }
        prevP = { x: spx, y: spy };
      }
      for (var sti = 0; sti < secTwigs.length; sti++) {
        var tw2 = secTwigs[sti];
        var tr2 = secR0 + (secR1 - secR0) * tw2.t;
        var tx2 = Math.cos(secA) * tr2;
        var ty2 = Math.sin(secA) * tr2;
        var ta2 = secA + tw2.side * tw2.ang;
        segments.push({
          x1: tx2, y1: ty2,
          x2: tx2 + Math.cos(ta2) * tw2.len,
          y2: ty2 + Math.sin(ta2) * tw2.len,
          w1: 0.0030, w2: 0.0011
        });
      }
      tips.push({
        x: Math.cos(secA) * secR1,
        y: Math.sin(secA) * secR1,
        r: 0.009
      });
      plates.push({
        x: Math.cos(secA) * secR1,
        y: Math.sin(secA) * secR1,
        r: 0.010, rot: secA, alpha: 0.55, rings: 0
      });
    }

    /* 中央核片（六边形，顶点对着六条臂） */
    plates.unshift({
      x: 0, y: 0, r: coreR * 0.54, rot: -Math.PI / 2,
      alpha: 1.6, rings: 0
    });
    plates.unshift({
      x: 0, y: 0, r: coreR * 1.02, rot: -Math.PI / 2,
      alpha: 1, rings: plateAmt > 0.22 ? 2 : 1
    });
    plates.unshift({
      x: 0, y: 0, r: coreR * (1.08 + 0.30 * (1 - plateAmt)), rot: -Math.PI / 2,
      alpha: 0.30, rings: 1
    });
    if (plateAmt > 0.34) {
      plates.unshift({
        x: 0, y: 0, r: coreR * 1.46, rot: -Math.PI / 2,
        alpha: 0.72, rings: 1
      });
    }
    if (plateAmt > 0.62) {
      plates.unshift({
        x: 0, y: 0, r: coreR * 1.92, rot: -Math.PI / 2,
        alpha: 0.38, rings: 0
      });
    }

    /* 板晶的 30° 扇骨，增加晶面层次 */
    if (plateAmt > 0.28) {
      for (k = 0; k < 6; k++) {
        var ra = -Math.PI / 2 + 30 * DEG + k * 60 * DEG;
        var r0 = coreR * 0.42;
        var r1 = coreR * (1.15 + 0.65 * plateAmt);
        for (var q = 0; q < 3; q++) {
          var qa = ra + (rnd() - 0.5) * 0.03;
          var qr0 = r0 + (r1 - r0) * (q / 3);
          var qr1 = r0 + (r1 - r0) * ((q + 1) / 3);
          segments.push({
            x1: Math.cos(qa) * qr0, y1: Math.sin(qa) * qr0,
            x2: Math.cos(qa) * qr1, y2: Math.sin(qa) * qr1,
            w1: 0.0028, w2: 0.0018
          });
        }
      }
    }

    var generation = 5 + Math.round(hum * 3 + m.dend * 2.2 + plateAmt);
    if (generation > 12) generation = 12;

    return {
      temp: temp,
      hum: hum,
      seed: seed,
      morph: m,
      habit: habit,
      generation: generation,
      coreR: coreR,
      armEnd: armEnd,
      segments: segments,
      plates: plates,
      tips: tips,
      radius: 1
    };
  }

  /* ---------- 贴图绘制 ---------- */
  var WIDTH_BUCKETS = [0.0015, 0.0024, 0.0036, 0.0052, 0.0072, 0.0100, 0.0145, 0.0200];

  function groupSegments(segments) {
    var groups = [];
    for (var i = 0; i < WIDTH_BUCKETS.length; i++) groups.push([]);
    for (var j = 0; j < segments.length; j++) {
      var s = segments[j];
      var w = (s.w1 + s.w2) * 0.5;
      var best = 0, bestD = Infinity;
      for (var b = 0; b < WIDTH_BUCKETS.length; b++) {
        var d = Math.abs(WIDTH_BUCKETS[b] - w);
        if (d < bestD) { bestD = d; best = b; }
      }
      groups[best].push(s);
    }
    return groups;
  }

  function hexPath(ctx, x, y, r, rot) {
    ctx.beginPath();
    for (var i = 0; i < 6; i++) {
      var a = rot + i * Math.PI / 3;
      var px = x + Math.cos(a) * r;
      var py = y + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  function paint(spec, size, opts) {
    opts = opts || {};
    var ink = !!opts.ink;
    size = size || 1024;
    var canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    var ctx = canvas.getContext('2d');
    if (!ctx) return canvas;

    var cx = size / 2;
    var R = size * 0.395;
    ctx.translate(cx, cx);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    /* 冰片填充 */
    var plateGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 0.95);
    if (ink) {
      plateGrad.addColorStop(0, 'rgba(31, 111, 139, 0.13)');
      plateGrad.addColorStop(0.40, 'rgba(31, 111, 139, 0.08)');
      plateGrad.addColorStop(1, 'rgba(31, 111, 139, 0.02)');
    } else {
      plateGrad.addColorStop(0, 'rgba(255, 248, 238, 0.30)');
      plateGrad.addColorStop(0.40, 'rgba(214, 243, 255, 0.22)');
      plateGrad.addColorStop(1, 'rgba(150, 210, 236, 0.06)');
    }

    /* 中央星形冰面：把六条臂连成一片晶体 */
    if (spec.coreR) {
      var cr = spec.coreR;
      ctx.beginPath();
      for (var sk = 0; sk < 12; sk++) {
        var sa = -Math.PI / 2 + sk * Math.PI / 6;
        var sr = (sk % 2 === 0 ? cr * 2.30 : cr * 1.42) * R;
        var sx0 = Math.cos(sa) * sr;
        var sy0 = Math.sin(sa) * sr;
        if (sk === 0) ctx.moveTo(sx0, sy0);
        else ctx.lineTo(sx0, sy0);
      }
      ctx.closePath();
      var sg = ctx.createRadialGradient(0, 0, 0, 0, 0, cr * 2.3 * R);
      if (ink) {
        sg.addColorStop(0, 'rgba(31, 111, 139, 0.07)');
        sg.addColorStop(0.55, 'rgba(31, 111, 139, 0.035)');
        sg.addColorStop(1, 'rgba(31, 111, 139, 0.008)');
      } else {
        sg.addColorStop(0, 'rgba(228, 248, 255, 0.12)');
        sg.addColorStop(0.55, 'rgba(190, 232, 250, 0.05)');
        sg.addColorStop(1, 'rgba(150, 210, 236, 0.015)');
      }
      ctx.fillStyle = sg;
      ctx.fill();
    }

    for (var pi = 0; pi < spec.plates.length; pi++) {
      var p = spec.plates[pi];
      hexPath(ctx, p.x * R, p.y * R, p.r * R, p.rot);
      ctx.fillStyle = plateGrad;
      ctx.fill();
      ctx.strokeStyle = ink
        ? 'rgba(31, 77, 96, ' + Math.min(0.8, 0.6 * p.alpha) + ')'
        : 'rgba(232, 250, 255, ' + Math.min(1, 0.55 * p.alpha) + ')';
      ctx.lineWidth = Math.max(0.7, size * 0.0009);
      ctx.stroke();

      var rings = p.rings || 0;
      for (var ri = 1; ri <= rings; ri++) {
        var rr = p.r * R * (1 - ri * 0.24);
        hexPath(ctx, p.x * R, p.y * R, rr, p.rot);
        ctx.strokeStyle = ink ? 'rgba(31, 77, 96, 0.22)' : 'rgba(220, 247, 255, 0.22)';
        ctx.lineWidth = Math.max(0.5, size * 0.0006);
        ctx.stroke();
      }
    }

    /* 按线宽分组，减少描边次数 */
    var groups = groupSegments(spec.segments);
    var passes = ink ? [
      { scale: 1.25, color: 'rgba(31, 111, 139, 0.18)', min: 0.8 },
      { scale: 1.0, color: 'rgba(28, 58, 74, 0.92)', min: 0.62 },
      { scale: 0.36, color: 'rgba(18, 39, 51, 0.85)', min: 0.5 }
    ] : [
      { scale: 1.9, color: 'rgba(112, 190, 224, 0.15)', min: 1.0 },
      { scale: 1.0, color: 'rgba(226, 247, 255, 0.95)', min: 0.72 },
      { scale: 0.38, color: 'rgba(255, 255, 255, 0.65)', min: 0.55 }
    ];

    for (var pass = 0; pass < passes.length; pass++) {
      var ps = passes[pass];
      for (var gi = 0; gi < groups.length; gi++) {
        var group = groups[gi];
        if (!group.length) continue;
        var lw = Math.max(ps.min, WIDTH_BUCKETS[gi] * R * ps.scale);
        ctx.beginPath();
        for (var s = 0; s < group.length; s++) {
          var sg = group[s];
          ctx.moveTo(sg.x1 * R, sg.y1 * R);
          ctx.lineTo(sg.x2 * R, sg.y2 * R);
        }
        ctx.lineWidth = lw;
        ctx.strokeStyle = ps.color;
        ctx.stroke();
      }
    }

    /* 中心暖—边缘冷的冰色渐变 */
    if (ink) {
      /* 墨线版不做颜色叠加 */
    } else {
    ctx.globalCompositeOperation = 'source-atop';
    var tint = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
    tint.addColorStop(0, 'rgba(255, 243, 226, 0.10)');
    tint.addColorStop(0.45, 'rgba(205, 242, 255, 0.03)');
    tint.addColorStop(0.82, 'rgba(120, 190, 222, 0.22)');
    tint.addColorStop(1, 'rgba(82, 158, 196, 0.46)');
    ctx.fillStyle = tint;
    ctx.fillRect(-cx, -cx, size, size);
    ctx.globalCompositeOperation = 'source-over';
    }

    /* 中心核的亮度 */
    if (!ink) {
    ctx.globalCompositeOperation = 'lighter';
    var nucleus = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 0.12);
    nucleus.addColorStop(0, 'rgba(255, 252, 242, 0.28)');
    nucleus.addColorStop(0.45, 'rgba(214, 246, 255, 0.10)');
    nucleus.addColorStop(1, 'rgba(190, 235, 255, 0)');
    ctx.fillStyle = nucleus;
    ctx.fillRect(-cx, -cx, size, size);
    ctx.globalCompositeOperation = 'source-over';
    }

    /* 晶尖星芒（主臂画十字，所有枝尖留一点微光） */
    for (var ti = 0; ti < spec.tips.length; ti++) {
      var tp = spec.tips[ti];
      var tx = tp.x * R, ty = tp.y * R;
      ctx.fillStyle = ink ? 'rgba(24, 48, 62, 0.85)' : 'rgba(255, 255, 255, 0.72)';
      ctx.beginPath();
      ctx.arc(tx, ty, Math.max(0.6, tp.r * R * 0.16), 0, TAU);
      ctx.fill();
      if (tp.r < 0.012) continue;
      ctx.strokeStyle = ink ? 'rgba(24, 48, 62, 0.7)' : 'rgba(244, 253, 255, 0.62)';
      var len = Math.max(2.0, tp.r * R * 1.05);
      ctx.lineWidth = Math.max(0.5, size * 0.0006);
      ctx.beginPath();
      ctx.moveTo(tx - len, ty); ctx.lineTo(tx + len, ty);
      ctx.moveTo(tx, ty - len); ctx.lineTo(tx, ty + len);
      ctx.stroke();
    }

    if (ink) return canvas;

    /* 外发光：模糊一层冰蓝后叠加 */
    var out = document.createElement('canvas');
    out.width = size;
    out.height = size;
    var octx = out.getContext('2d');
    if (!octx) return canvas;

    var glow = document.createElement('canvas');
    glow.width = size;
    glow.height = size;
    var gctx = glow.getContext('2d');
    var canFilter = false;
    try {
      gctx.filter = 'blur(' + Math.max(6, size * 0.014) + 'px)';
      canFilter = gctx.filter && gctx.filter !== 'none';
    } catch (e) { canFilter = false; }

    if (canFilter) {
      gctx.drawImage(canvas, 0, 0);
    } else {
      gctx.globalAlpha = 0.65;
      gctx.drawImage(canvas, 0, 0);
      gctx.globalAlpha = 1;
    }
    gctx.filter = 'none';
    gctx.globalCompositeOperation = 'source-in';
    gctx.fillStyle = 'rgba(96, 188, 229, 0.62)';
    gctx.fillRect(0, 0, size, size);

    octx.drawImage(glow, 0, 0);
    octx.globalCompositeOperation = 'lighter';
    octx.drawImage(glow, 0, 0);
    octx.globalCompositeOperation = 'source-over';
    octx.drawImage(canvas, 0, 0);

    return out;
  }

  /* 供界面使用的简易封装 */
  function build(opts) {
    var spec = generate(opts);
    spec.sprite = paint(spec, (opts && opts.paintSize) || 1024);
    return spec;
  }

  function thumbnail(temp, hum, seed, px) {
    var spec = generate({ temp: temp, hum: hum, seed: seed });
    var size = px || 360;
    var sprite = paint(spec, size);
    var c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    var cc = c.getContext('2d');
    cc.drawImage(sprite, 0, 0);
    return c.toDataURL('image/png');
  }

  function figure(temp, hum, seed, size) {
    var spec = generate({ temp: temp, hum: hum, seed: seed });
    return paint(spec, size || 1400, { ink: true });
  }

  W.Crystal = {
    generate: generate,
    paint: paint,
    figure: figure,
    build: build,
    thumbnail: thumbnail,
    morphology: morphology,
    HABITS: HABITS
  };
})(window);