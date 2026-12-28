/* Визуальные эффекты: небо, 3D-звезда, частицы, появление блоков.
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

  /* ---------- Золотая звезда (WebGL без библиотек) ---------- */
  const holder = document.querySelector(".hero-star");
  const canvas = document.getElementById("star3d");
  let drawStar = null;

  function buildStar() {
    const gl = canvas.getContext("webgl", { alpha: true, antialias: true });
    if (!gl) return null;

    // Контур: пятиконечная звезда со сглаженными углами
    const EDGE = 26, N = EDGE * 10;
    let pts = [];
    for (let i = 0; i < 10; i++) {
      const at = (k) => { const a = Math.PI / 2 + (k * Math.PI) / 5, r = k % 2 ? 0.53 : 1.08; return [Math.cos(a) * r, Math.sin(a) * r]; };
      const A = at(i), B = at(i + 1);
      for (let j = 0; j < EDGE; j++) pts.push([A[0] + ((B[0] - A[0]) * j) / EDGE, A[1] + ((B[1] - A[1]) * j) / EDGE]);
    }
    for (let pass = 0; pass < 26; pass++) {
      pts = pts.map((p, i) => {
        const a = pts[(i + N - 1) % N], b = pts[(i + 1) % N];
        return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4];
      });
    }

    // Выпуклая поверхность: высота падает от центра к краю
    const RINGS = 26, HEIGHT = 0.4, P = 1.25, Q = 0.62;
    const data = [], index = [];
    for (const side of [1, -1]) {
      const base = data.length / 6;
      for (let k = 0; k <= RINGS; k++) {
        const s = 1 - (1 - k / RINGS) ** 1.7; // чаще кольца у края
        const inner = Math.max(1e-4, 1 - s ** P);
        const z = k === RINGS ? 0 : HEIGHT * inner ** Q;
        const dz = -HEIGHT * Q * inner ** (Q - 1) * P * Math.max(s, 0.02) ** (P - 1);
        for (let i = 0; i <= N; i++) {
          const p = pts[i % N], a = pts[(i + N - 1) % N], b = pts[(i + 1) % N];
          const tx = (b[0] - a[0]) / 2, ty = (b[1] - a[1]) / 2;
          let nx = -dz * ty, ny = dz * tx, nz = p[0] * ty - p[1] * tx;
          const l = Math.hypot(nx, ny, nz) || 1;
          data.push(p[0] * s, p[1] * s, z * side, nx / l, ny / l, (nz / l) * side);
        }
      }
      for (let k = 0; k < RINGS; k++) for (let i = 0; i < N; i++) {
        const a = base + k * (N + 1) + i, b = a + N + 1;
        index.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }

    const vs = `attribute vec3 p,n; uniform vec3 rot; uniform float s; varying vec3 vn,vp;
      mat3 rx(float a){float c=cos(a),d=sin(a);return mat3(1,0,0,0,c,d,0,-d,c);}
      mat3 ry(float a){float c=cos(a),d=sin(a);return mat3(c,0,-d,0,1,0,d,0,c);}
      mat3 rz(float a){float c=cos(a),d=sin(a);return mat3(c,d,0,-d,c,0,0,0,1);}
      void main(){ mat3 m=rx(rot.x)*ry(rot.y)*rz(rot.z); vn=m*n; vp=m*p;
        float w=1.0-vp.z*.22; gl_Position=vec4(vp.xy*s,-vp.z*.5*w,w); }`;
    // «Студийный свет»: несколько мягких источников отражаются в золоте
    const fs = `precision mediump float; varying vec3 vn,vp;
      float box(vec3 r,vec3 d,float a,float b){return smoothstep(a,b,dot(r,normalize(d)));}
      void main(){ vec3 n=normalize(vn), v=normalize(vec3(-vp.xy*.22,1.0)); vec3 r=reflect(-v,n);
        float l=.16+.34*smoothstep(-.7,1.,r.y);
        l+=1.25*box(r,vec3(-.55,.75,.55),.62,.97);
        l+=.75*box(r,vec3(.85,.25,.5),.80,.96);
        l+=.45*smoothstep(.16,.0,abs(r.x*.7-r.y*.5+.12))*smoothstep(-.1,.5,r.z);
        l+=.30*box(r,vec3(.1,-.8,.6),.7,1.);
        vec3 deep=vec3(.42,.15,.01), gold=vec3(1.,.63,.10), hi=vec3(1.,.93,.66);
        vec3 c=mix(deep,gold,smoothstep(.08,.62,l)); c=mix(c,hi,smoothstep(.75,1.7,l));
        float f=pow(1.-max(dot(n,v),0.),3.);
        c+=vec3(.16,.32,1.)*f*.75*smoothstep(.3,-.8,n.y+n.x*.3);
        c+=vec3(1.,.75,.3)*f*.35;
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
    ["p", "n"].forEach((name, i) => {
      const loc = gl.getAttribLocation(prog, name);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 24, i * 12);
    });
    gl.enable(gl.DEPTH_TEST);
    const uRot = gl.getUniformLocation(prog, "rot"), uS = gl.getUniformLocation(prog, "s");

    return (t) => {
      const px = Math.round(canvas.clientWidth * Math.min(devicePixelRatio || 1, 2));
      if (canvas.width !== px) { canvas.width = canvas.height = px; gl.viewport(0, 0, px, px); }
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform3f(uRot, 0.16 + Math.sin(t * 0.7) * 0.1 + pointer.sy * 0.28 + spin * 0.2,
        -0.38 + Math.sin(t * 0.5) * 0.34 + pointer.sx * 0.45 + spin * 6.283, 0.16 + Math.sin(t * 0.4) * 0.05);
      gl.uniform1f(uS, 0.74);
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
