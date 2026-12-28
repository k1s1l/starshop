/* Визуальные эффекты: небо, 3D-фигуры, частицы, появление блоков.
   Файл можно удалить целиком: магазин продолжит работать. */
"use strict";

(() => {
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const small = matchMedia("(max-width: 760px)");
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 }; // sx/sy: сглаженное положение
  addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    pointer.x = (e.clientX / innerWidth) * 2 - 1;
    pointer.y = (e.clientY / innerHeight) * 2 - 1;
  }, { passive: true });

  /* ---------- Появление блоков ---------- */
  const blocks = document.querySelectorAll("[data-reveal]");
  if ("IntersectionObserver" in window && !calm.matches) {
    const io = new IntersectionObserver((list) => list.forEach((en) => {
      if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); }
    }), { threshold: 0.18 });
    blocks.forEach((b) => io.observe(b));
  } else blocks.forEach((b) => b.classList.add("in"));

  /* ---------- Карточки разделов наклоняются за курсором ---------- */
  if (matchMedia("(hover: hover)").matches && !calm.matches) document.querySelectorAll("[data-tilt]").forEach((card) => {
    card.addEventListener("pointermove", (e) => {
      const r = card.getBoundingClientRect();
      card.style.setProperty("--ry", `${((e.clientX - r.left) / r.width - 0.5) * 14}deg`);
      card.style.setProperty("--rx", `${(0.5 - (e.clientY - r.top) / r.height) * 12}deg`);
    });
    card.addEventListener("pointerleave", () => { card.style.setProperty("--rx", "0deg"); card.style.setProperty("--ry", "0deg"); });
  });

  /* ---------- Спрайт четырёхлучевой искры ---------- */
  function sprite(size, color, rays) {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d"), m = size / 2;
    const glow = g.createRadialGradient(m, m, 0, m, m, m);
    glow.addColorStop(0, "#fff"); glow.addColorStop(0.12, color); glow.addColorStop(rays ? 0.4 : 0.7, "transparent");
    g.globalAlpha = rays ? 0.55 : 1;
    g.fillStyle = glow; g.fillRect(0, 0, size, size);
    if (rays) {
      g.globalAlpha = 1; g.fillStyle = "#fff"; g.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4, r = i % 2 ? m * 0.09 : m * 0.95;
        g.lineTo(m + Math.cos(a) * r, m + Math.sin(a) * r);
      }
      g.fill();
    }
    return c;
  }

  /* ---------- Мерцающее небо ---------- */
  const sky = document.getElementById("sky"), sc = sky.getContext("2d");
  const dot = sprite(32, "#b9ccff", false), glint = sprite(64, "#ffd873", true);
  let W = 0, H = 0, stars = [];

  function sizeSky() {
    const w = innerWidth, h = innerHeight;
    // Адресная строка телефона меняет высоту при прокрутке, на это не реагируем
    if (w === W && Math.abs(h - H) < 140) return;
    W = w; H = h;
    const d = Math.min(devicePixelRatio || 1, 1.5);
    sky.width = W * d; sky.height = H * d;
    sc.setTransform(d, 0, 0, d, 0, 0);
    const count = Math.min(230, Math.round((W * H) / 6200));
    stars = Array.from({ length: count }, (_, i) => {
      const z = Math.random() ** 2;
      return { x: Math.random() * W, y: Math.random() * H, z, big: i % 19 === 0,
        r: 1.6 + z * 4.2, p: Math.random() * 6.28, v: 0.5 + Math.random() * 1.5 };
    });
    drawSky(0);
  }

  function drawSky(t) {
    sc.clearRect(0, 0, W, H);
    const scroll = calm.matches ? 0 : scrollY;
    for (const s of stars) {
      const depth = 0.03 + s.z * 0.16;
      const x = s.x - pointer.sx * depth * 120;
      const y = (((s.y - scroll * depth - pointer.sy * depth * 80) % H) + H) % H;
      const tw = 0.5 + 0.5 * Math.sin(s.p + t * s.v);
      sc.globalAlpha = s.big ? 0.15 + tw * 0.85 : 0.25 + tw * 0.65;
      const r = s.big ? 9 + tw * 9 : s.r;
      sc.drawImage(s.big ? glint : dot, x - r, y - r, r * 2, r * 2);
    }
    sc.globalAlpha = 1;
  }

  /* ---------- 3D-фигура раздела: звезда, кристалл или геймпад (WebGL без библиотек) ---------- */
  const holder = document.querySelector(".hero-star");
  const canvas = document.getElementById("star3d");
  let drawStar = null;

  function buildStar() {
    const gl = canvas.getContext("webgl", { alpha: true, antialias: true });
    if (!gl) return null;

    // Каждая вершина: положение (3), нормаль (3), материал (0 основной, 1 золотой)
    const data = [], index = [];
    const smooth = (poly, edge, passes) => {
      let pts = poly.flatMap((a, i) => {
        const b = poly[(i + 1) % poly.length];
        return Array.from({ length: edge }, (_, j) => [a[0] + ((b[0] - a[0]) * j) / edge, a[1] + ((b[1] - a[1]) * j) / edge]);
      });
      for (let k = 0; k < passes; k++) pts = pts.map((p, i) => {
        const a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length];
        return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4];
      });
      return pts;
    };
    // «Надувает» плоский контур: высота падает от центра к краю
    function inflate(pts, { rings = 26, h, p, q, x = 0, y = 0, z = 0, mat = 0, back = true }) {
      const N = pts.length;
      for (const side of back ? [1, -1] : [1]) {
        const base = data.length / 7;
        for (let k = 0; k <= rings; k++) {
          const s = 1 - (1 - k / rings) ** 1.7; // чаще кольца у края
          const inner = Math.max(1e-4, 1 - s ** p);
          const dz = -h * q * inner ** (q - 1) * p * Math.max(s, 0.02) ** (p - 1);
          for (let i = 0; i <= N; i++) {
            const c = pts[i % N], a = pts[(i + N - 1) % N], b = pts[(i + 1) % N];
            const tx = (b[0] - a[0]) / 2, ty = (b[1] - a[1]) / 2;
            const nx = -dz * ty, ny = dz * tx, nz = c[0] * ty - c[1] * tx, l = Math.hypot(nx, ny, nz) || 1;
            data.push(x + c[0] * s, y + c[1] * s, z + (k === rings ? 0 : h * inner ** q) * side, nx / l, ny / l, (nz / l) * side, mat);
          }
        }
        for (let k = 0; k < rings; k++) for (let i = 0; i < N; i++) {
          const a = base + k * (N + 1) + i, b = a + N + 1;
          index.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
    }
    const circle = (r) => Array.from({ length: 36 }, (_, i) => [Math.cos((i * Math.PI) / 18) * r, Math.sin((i * Math.PI) / 18) * r]);

    const shapes = {
      star() {
        const poly = Array.from({ length: 10 }, (_, k) => { const a = Math.PI / 2 + (k * Math.PI) / 5, r = k % 2 ? 0.53 : 1.08; return [Math.cos(a) * r, Math.sin(a) * r]; });
        inflate(smooth(poly, 26, 26), { h: 0.4, p: 1.25, q: 0.62 });
        return { size: 0.74, pitch: 0.16, yaw: -0.38, deep: [0.42, 0.15, 0.01], mid: [1, 0.63, 0.1], hi: [1, 0.93, 0.66], cut: 0 };
      },
      // Огранённый кристалл: каждая грань плоская
      gem() {
        const ring = (r, y, turn) => Array.from({ length: 8 }, (_, i) => { const a = ((i + turn) * Math.PI) / 4; return [Math.cos(a) * r, y, Math.sin(a) * r]; });
        const top = ring(0.6, 0.62, 0.5), girdle = ring(1.02, 0.24, 0), low = ring(0.54, -0.36, 0.5), tip = [0, -1.08, 0], cap = [0, 0.62, 0];
        const face = (a, b, c) => {
          const u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]);
          let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
          const out = n[0] * (a[0] + b[0] + c[0]) + n[1] * (a[1] + b[1] + c[1]) + n[2] * (a[2] + b[2] + c[2]) < 0 ? -1 : 1, l = Math.hypot(...n) * out;
          for (const p of [a, b, c]) { index.push(data.length / 7); data.push(...p, n[0] / l, n[1] / l, n[2] / l, 0); }
        };
        for (let i = 0; i < 8; i++) {
          const j = (i + 1) % 8;
          face(cap, top[i], top[j]);
          face(top[i], girdle[i], girdle[j]); face(top[i], girdle[j], top[j]);
          face(low[i], girdle[i], girdle[j]); face(low[i], girdle[j], low[j]);
          face(tip, low[i], low[j]);
        }
        return { size: 0.78, pitch: 0.24, yaw: 0.2, turn: 0.45, roll: 0.06, deep: [0.02, 0.1, 0.62], mid: [0.16, 0.45, 1], hi: [0.88, 0.96, 1], cut: 0.55 };
      },
      pad() {
        const half = [[0.34, 0.36], [0.7, 0.42], [1.0, 0.22], [1.15, -0.24], [1.12, -0.7], [0.88, -0.78], [0.58, -0.5], [0.3, -0.34]];
        const poly = [[0, 0.32], ...half, [0, -0.32], ...half.slice().reverse().map(([x, y]) => [-x, y])].reverse();
        inflate(smooth(poly, 12, 16), { h: 0.34, p: 3, q: 0.5, y: 0.14 });
        const small = { rings: 8, h: 0.09, p: 3, q: 0.5, z: 0.27, mat: 1, back: false };
        for (const [x, y] of [[0.6, 0.36], [0.6, 0.06], [0.45, 0.21], [0.75, 0.21]]) inflate(circle(0.082), { ...small, x, y });
        const a = 0.075, b = 0.21;
        inflate(smooth([[a, b], [-a, b], [-a, a], [-b, a], [-b, -a], [-a, -a], [-a, -b], [a, -b], [a, -a], [b, -a], [b, a], [a, a]], 6, 3), { ...small, x: -0.6, y: 0.21 });
        for (const x of [-0.26, 0.26]) inflate(circle(0.135), { ...small, h: 0.13, x, y: -0.05 });
        return { size: 0.74, pitch: -0.12, yaw: -0.3, deep: [0.16, 0.24, 0.62], mid: [0.62, 0.73, 1], hi: [1, 1, 1], cut: 0 };
      },
    };
    const look = (shapes[canvas.dataset.shape] || shapes.star)();

    const vs = `attribute vec3 p,n; attribute float k; uniform vec3 rot; uniform float s; varying vec3 vn,vp; varying float vk;
      mat3 rx(float a){float c=cos(a),d=sin(a);return mat3(1,0,0,0,c,d,0,-d,c);}
      mat3 ry(float a){float c=cos(a),d=sin(a);return mat3(c,0,-d,0,1,0,d,0,c);}
      mat3 rz(float a){float c=cos(a),d=sin(a);return mat3(c,d,0,-d,c,0,0,0,1);}
      void main(){ mat3 m=rx(rot.x)*ry(rot.y)*rz(rot.z); vn=m*n; vp=m*p; vk=k;
        float w=1.0-vp.z*.22; gl_Position=vec4(vp.xy*s,-vp.z*.5*w,w); }`;
    // «Студийный свет»: несколько мягких источников отражаются в золоте
    const fs = `precision mediump float; varying vec3 vn,vp; varying float vk; uniform vec3 uDeep,uMid,uHi; uniform float uCut;
      float box(vec3 r,vec3 d,float a,float b){return smoothstep(a,b,dot(r,normalize(d)));}
      void main(){ vec3 n=normalize(vn), v=normalize(vec3(-vp.xy*.22,1.0)); vec3 r=reflect(-v,n);
        float l=.16+.34*smoothstep(-.7,1.,r.y);
        l+=1.25*box(r,vec3(-.55,.75,.55),.62,.97);
        l+=.75*box(r,vec3(.85,.25,.5),.80,.96);
        l+=.45*smoothstep(.16,.0,abs(r.x*.7-r.y*.5+.12))*smoothstep(-.1,.5,r.z);
        l+=.30*box(r,vec3(.1,-.8,.6),.7,1.);
        l+=uCut*max(0.,sin(r.x*8.+1.)*sin(r.y*7.+r.z*5.));
        vec3 deep=mix(uDeep,vec3(.42,.15,.01),vk), gold=mix(uMid,vec3(1.,.63,.10),vk), hi=mix(uHi,vec3(1.,.93,.66),vk);
        vec3 c=mix(deep,gold,smoothstep(.08,.62,l)); c=mix(c,hi,smoothstep(.75,1.7,l));
        float f=pow(1.-max(dot(n,v),0.),3.);
        c+=vec3(.16,.32,1.)*f*.75*smoothstep(.3,-.8,n.y+n.x*.3);
        c+=gold*f*.4;
        gl_FragColor=vec4(c,1.); }`;
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src); gl.compileShader(sh); gl.attachShader(prog, sh);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(index), gl.STATIC_DRAW);
    [["p", 3, 0], ["n", 3, 12], ["k", 1, 24]].forEach(([name, size, offset]) => {
      const loc = gl.getAttribLocation(prog, name);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 28, offset);
    });
    gl.enable(gl.DEPTH_TEST);
    for (const [name, color] of [["uDeep", look.deep], ["uMid", look.mid], ["uHi", look.hi]]) gl.uniform3fv(gl.getUniformLocation(prog, name), color);
    gl.uniform1f(gl.getUniformLocation(prog, "uCut"), look.cut);
    const uRot = gl.getUniformLocation(prog, "rot"), uS = gl.getUniformLocation(prog, "s");

    return (t) => {
      const px = Math.round(canvas.clientWidth * Math.min(devicePixelRatio || 1, 2));
      if (canvas.width !== px) { canvas.width = canvas.height = px; gl.viewport(0, 0, px, px); }
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform3f(uRot, look.pitch + Math.sin(t * 0.7) * 0.1 + pointer.sy * 0.28 + spin * 0.2,
        look.yaw + (look.turn ? t * look.turn : Math.sin(t * 0.5) * 0.34) + pointer.sx * 0.45 + spin * 6.283, (look.roll ?? 0.16) + Math.sin(t * 0.4) * 0.05);
      gl.uniform1f(uS, look.size);
      gl.drawElements(gl.TRIANGLES, index.length, gl.UNSIGNED_SHORT, 0);
    };
  }

  let spin = 0; // оборот звезды при выборе пакета, от 1 к 0
  try { drawStar = buildStar(); } catch { drawStar = null; }
  if (drawStar) holder.classList.add("gl");
  canvas.addEventListener("webglcontextlost", () => { drawStar = null; holder.classList.remove("gl"); });

  let heroVisible = true;
  if ("IntersectionObserver" in window) new IntersectionObserver(([e]) => { heroVisible = e.isIntersecting; }).observe(holder);

  /* ---------- Разлёт звёзд при выборе пакета ---------- */
  const burst = document.getElementById("burst"), bc = burst.getContext("2d");
  let bits = [];
  const starPath = new Path2D("M0-10 2.900-3.800 9.500-3 4.600 1.600 5.900 8.300 0 5-5.900 8.300-4.600 1.600-9.500-3-2.900-3.800Z");

  window.starBurst = (el) => {
    if (calm.matches || !el) return;
    const r = el.getBoundingClientRect();
    burst.width = innerWidth; burst.height = innerHeight;
    spin = 1;
    const count = small.matches ? 22 : 36;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * 6.283, v = 140 + Math.random() * 380;
      bits.push({ x: r.left + r.width / 2 + Math.cos(a) * r.width * 0.35, y: r.top + r.height / 2 + Math.sin(a) * r.height * 0.35,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v - 120, a, w: (Math.random() - 0.5) * 9,
        s: 0.35 + Math.random() * 0.75, life: 1, d: 0.9 + Math.random() * 0.6,
        c: ["#ffc640", "#ffe9a8", "#ff9f1c", "#ffffff"][i % 4] });
    }
  };

  function drawBurst(dt) {
    if (!bits.length) return;
    bc.setTransform(1, 0, 0, 1, 0, 0);
    bc.clearRect(0, 0, burst.width, burst.height);
    bits = bits.filter((b) => (b.life -= dt * b.d) > 0);
    for (const b of bits) {
      b.vx *= 1 - 2.2 * dt; b.vy = b.vy * (1 - 2.2 * dt) + 420 * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.a += b.w * dt;
      const k = b.s * (0.4 + b.life * 0.6), c = Math.cos(b.a) * k, s = Math.sin(b.a) * k;
      bc.setTransform(c, s, -s, c, b.x, b.y);
      bc.globalAlpha = Math.min(1, b.life * 2);
      bc.fillStyle = b.c;
      bc.fill(starPath);
    }
    bc.globalAlpha = 1;
  }

  /* ---------- Общий цикл ---------- */
  let last = 0, skyAt = 0, running = false;
  function loop(now) {
    if (calm.matches || document.hidden) { running = false; return; }
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016), t = now / 1000;
    last = now;
    pointer.sx += (pointer.x - pointer.sx) * Math.min(1, dt * 4);
    pointer.sy += (pointer.y - pointer.sy) * Math.min(1, dt * 4);
    spin = spin > 0.002 ? spin * Math.exp(-dt * 3.2) : 0;
    if (now - skyAt > 32) { skyAt = now; drawSky(t); } // небу хватает 30 кадров в секунду
    if (heroVisible) {
      drawStar?.(t);
      holder.style.transform = `translate3d(${pointer.sx * -14}px, ${scrollY * 0.12 + Math.sin(t * 0.9) * 9}px, 0)`;
    }
    drawBurst(dt);
    requestAnimationFrame(loop);
  }
  function start() {
    if (calm.matches) { holder.style.transform = ""; drawSky(0); drawStar?.(0); bits = []; bc.clearRect(0, 0, burst.width, burst.height); return; }
    if (!running && !document.hidden) { running = true; last = performance.now(); requestAnimationFrame(loop); }
  }
  addEventListener("resize", () => { sizeSky(); if (calm.matches) start(); });
  document.addEventListener("visibilitychange", start);
  calm.addEventListener?.("change", () => { blocks.forEach((b) => b.classList.add("in")); start(); });
  sizeSky();
  start();
})();
