/* ============================================================
   noise.js — 确定性随机数、值噪声与分形噪声
   零依赖；供雪晶生成、山脊、风场与极光共用
   ============================================================ */
(function (global) {
  'use strict';

  var Winter = global.Winter = global.Winter || {};

  /* mulberry32：轻量、可播种、跨平台一致的 PRNG */
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(t) {
    return t * t * (3 - 2 * t);
  }

  function map(v, a, b, c, d) {
    return c + (d - c) * ((v - a) / (b - a));
  }

  /* 2D 值噪声：返回 0..1 */
  var perm = new Uint8Array(512);
  (function buildPerm() {
    var p = new Uint8Array(256);
    var i, j, tmp;
    for (i = 0; i < 256; i++) p[i] = i;
    var rnd = mulberry32(20261125);
    for (i = 255; i > 0; i--) {
      j = (rnd() * (i + 1)) | 0;
      tmp = p[i]; p[i] = p[j]; p[j] = tmp;
    }
    for (i = 0; i < 512; i++) perm[i] = p[i & 255];
  })();

  var GRAD_X = new Float32Array(256);
  var GRAD_Y = new Float32Array(256);
  (function buildGrad() {
    var rnd = mulberry32(99173);
    for (var i = 0; i < 256; i++) {
      var a = rnd() * Math.PI * 2;
      GRAD_X[i] = Math.cos(a);
      GRAD_Y[i] = Math.sin(a);
    }
  })();

  function fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }

  function dotGrad(ix, iy, x, y) {
    var h = perm[(perm[ix & 255] + (iy & 255)) & 255];
    return GRAD_X[h] * (x - ix) + GRAD_Y[h] * (y - iy);
  }

  /* 梯度噪声（Perlin 风格），约 -1..1 */
  function perlin2(x, y) {
    var xi = Math.floor(x), yi = Math.floor(y);
    var xf = x - xi, yf = y - yi;
    var u = fade(xf), v = fade(yf);
    var n00 = dotGrad(xi, yi, x, y);
    var n10 = dotGrad(xi + 1, yi, x, y);
    var n01 = dotGrad(xi, yi + 1, x, y);
    var n11 = dotGrad(xi + 1, yi + 1, x, y);
    return lerp(lerp(n00, n10, u), lerp(n01, n11, u), v) * 1.414;
  }

  function noise2(x, y) { return perlin2(x, y) * 0.5 + 0.5; }

  function fbm2(x, y, octaves, lacunarity, gain) {
    octaves = octaves || 4;
    lacunarity = lacunarity || 2.0;
    gain = gain || 0.5;
    var amp = 1, freq = 1, sum = 0, norm = 0;
    for (var i = 0; i < octaves; i++) {
      sum += perlin2(x * freq, y * freq) * amp;
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return sum / norm;
  }

  /* 1D 值噪声，供山脊线使用 */
  function noise1(x) {
    var xi = Math.floor(x);
    var xf = x - xi;
    var a = perm[xi & 255] / 255;
    var b = perm[(xi + 1) & 255] / 255;
    return lerp(a, b, smoothstep(xf));
  }

  function fbm1(x, octaves, gain) {
    octaves = octaves || 4;
    gain = gain || 0.5;
    var amp = 1, freq = 1, sum = 0, norm = 0;
    for (var i = 0; i < octaves; i++) {
      sum += noise1(x * freq) * amp;
      norm += amp;
      amp *= gain;
      freq *= 2;
    }
    return sum / norm;
  }

  function hash2(x, y, seed) {
    var h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
    h = (h ^ (h >>> 13)) | 0;
    h = Math.imul(h, 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  Winter.Noise = {
    mulberry32: mulberry32,
    clamp: clamp,
    lerp: lerp,
    smoothstep: smoothstep,
    map: map,
    noise2: noise2,
    fbm2: fbm2,
    noise1: noise1,
    fbm1: fbm1,
    hash2: hash2
  };
})(window);