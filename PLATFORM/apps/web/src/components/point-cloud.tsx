"use client";

import { useEffect, useRef } from "react";
import { buildCloud, STRIDE, type Cloud, type ModelName } from "@/lib/models";

const VERT = `
attribute vec4 a;   // x, y (kırpma uzayı), boyut, parlaklık
attribute vec2 b;   // ısı, vurgu
varying vec3 v;
void main(){ gl_Position=vec4(a.xy,0.,1.); gl_PointSize=a.z; v=vec3(a.w,b); }`;
const FRAG = `
precision mediump float;
varying vec3 v;
uniform vec3 base, tint, hot; uniform float glow;
void main(){
  float d=length(gl_PointCoord-.5)*2.;
  float heat=v.y;
  // Soğuk nokta: net disk. Isınınca: parlak çekirdek ve yumuşak hale
  float core=smoothstep(1.,.72,d*mix(1.,2.6,heat));
  float halo=pow(max(0.,1.-d),2.4)*heat;
  vec3 c=mix(mix(base,tint,v.z),hot,min(1.,heat*1.35));
  float al=clamp(core*mix(v.x,1.,heat)+halo*.6,0.,1.);
  gl_FragColor=vec4(c*al, al*mix(1.,.45*glow+1.-glow,heat));
}`;

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];

/**
 * Noktalardan oluşan 3B model. Fare (ya da parmak) yaklaşınca noktalar ısınır, parlar ve yüzeyden hafifçe kalkar;
 * uzaklaşınca yavaşça söner. Tıklayınca ışık halkası yayılır, sürükleyince model döner.
 * Model değişince noktalar yeni biçime uçar. Az hareket tercihinde model durur, yalnızca parlama kalır.
 */
export function PointCloud({ models, active, count = 9000, tone = "dark", label, turn = 0, scale = 1, sway = true, className }: {
  models: ModelName[];
  active: number;
  count?: number;
  /** Zeminin tonu */
  tone?: "dark" | "light";
  label: string;
  /** Başlangıç açısı (radyan) */
  turn?: number;
  scale?: number;
  sway?: boolean;
  className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const want = useRef(active);
  want.current = active;
  const toneRef = useRef(tone);
  toneRef.current = tone;
  const key = models.join();

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const gl = el.getContext("webgl", { alpha: true, antialias: false, premultipliedAlpha: true });
    if (!gl) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const names = key.split(",") as ModelName[];
    // Zayıf cihazda ve küçük ekranda daha az nokta
    const n = Math.round(count * (window.innerWidth < 720 || (navigator.hardwareConcurrency ?? 8) <= 2 ? 0.6 : 1));
    const clouds = new Map<number, Cloud>();
    const cloud = (i: number) => {
      let c = clouds.get(i);
      if (!c) clouds.set(i, (c = buildCloud(names[i]!, n)));
      return c.data;
    };

    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);
    const out = new Float32Array(n * 6);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, out.byteLength, gl.DYNAMIC_DRAW);
    const la = gl.getAttribLocation(prog, "a");
    const lb = gl.getAttribLocation(prog, "b");
    gl.enableVertexAttribArray(la);
    gl.enableVertexAttribArray(lb);
    gl.vertexAttribPointer(la, 4, gl.FLOAT, false, 24, 0);
    gl.vertexAttribPointer(lb, 2, gl.FLOAT, false, 24, 16);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const u = (k: string) => gl.getUniformLocation(prog, k);

    const heat = new Float32Array(n);
    const lag = new Float32Array(n);
    const spread = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      lag[i] = Math.random();
      for (let k = 0; k < 3; k++) spread[i * 3 + k] = (Math.random() - 0.5) * 1.5;
    }

    let W = 0;
    let H = 0;
    let dpr = 1;
    const size = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = el.clientWidth;
      H = el.clientHeight;
      el.width = Math.max(1, Math.round(W * dpr));
      el.height = Math.max(1, Math.round(H * dpr));
      gl.viewport(0, 0, el.width, el.height);
    };
    size();

    let from = want.current;
    let to = want.current;
    let m = calm ? 1 : 0;
    let intro = !calm;
    const mouse = { x: -9999, y: -9999, on: false };
    let yaw = turn;
    let pitch = 0.16;
    let aimYaw = 0;
    let aimPitch = 0;
    let spin = 0;
    let dragging: { x: number; id: number } | null = null;
    let wave = { x: 0, y: 0, t: 9 };
    let raf = 0;
    let last = performance.now();
    let seen = false;
    let clock = 0;

    const draw = (now: number) => {
      raf = 0;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      clock += dt;
      if (to !== want.current && m >= (names.length === 2 ? 0 : 0.55)) {
        // Yarıda yön değişirse en yakın uçtan devam
        from = to;
        to = want.current;
        m = names.length === 2 && m < 1 ? 1 - m : 0;
        intro = false;
      }
      m = calm ? 1 : Math.min(1, m + dt / 1.5);
      wave.t += dt;
      if (!dragging && !calm) {
        spin *= Math.pow(0.05, dt);
        aimYaw += ((mouse.on ? (mouse.x / W - 0.5) * 0.7 : 0) - aimYaw) * Math.min(1, dt * 3);
        aimPitch += ((mouse.on ? (mouse.y / H - 0.5) * 0.35 : 0) - aimPitch) * Math.min(1, dt * 3);
      }
      const ry = yaw + spin + aimYaw + (sway && !calm ? Math.sin(clock * 0.45) * 0.38 : 0);
      const rx = pitch + aimPitch;
      const cy = Math.cos(ry), sy = Math.sin(ry), cx = Math.cos(rx), sx = Math.sin(rx);
      const A = cloud(from);
      const B = cloud(to);
      const unit = Math.min(W, H) * 0.42 * scale;
      const near = Math.max(70, Math.min(W, H) * 0.17);
      const pt = Math.max(1.7, Math.min(2.7, unit / 105)) * dpr;
      const cool = Math.pow(0.16, dt);
      const ring = wave.t * 620;
      const dark = toneRef.current === "dark";

      for (let i = 0; i < n; i++) {
        const j = i * STRIDE;
        const w = names.length === 2 ? 0.12 : 0.45;
        let t = Math.max(0, Math.min(1, (m - lag[i]! * w) / (1 - w)));
        t = t * t * (3 - 2 * t);
        const air = names.length === 2 && !intro ? 0 : Math.sin(Math.PI * t);
        const s = i * 3;
        let x: number, y: number, z: number, nx: number, ny: number, nz: number;
        if (intro) {
          const o = 1 - t;
          x = B[j]! + spread[s]! * o * 1.6; y = B[j + 1]! + spread[s + 1]! * o * 1.6; z = B[j + 2]! + spread[s + 2]! * o * 1.6;
          nx = B[j + 3]!; ny = B[j + 4]!; nz = B[j + 5]!;
        } else {
          const q = 1 - t;
          x = A[j]! * q + B[j]! * t + spread[s]! * air * 0.55;
          y = A[j + 1]! * q + B[j + 1]! * t + spread[s + 1]! * air * 0.55;
          z = A[j + 2]! * q + B[j + 2]! * t + spread[s + 2]! * air * 0.55;
          nx = A[j + 3]! * q + B[j + 3]! * t; ny = A[j + 4]! * q + B[j + 4]! * t; nz = A[j + 5]! * q + B[j + 5]! * t;
        }
        // Isınan nokta yüzeyden kalkar
        const h0 = heat[i]!;
        x += nx * h0 * 0.055; y += ny * h0 * 0.055; z += nz * h0 * 0.055;
        const X = x * cy + z * sy, Z1 = -x * sy + z * cy;
        const Y = y * cx - Z1 * sx, Z = y * sx + Z1 * cx;
        const NX = nx * cy + nz * sy, NZ1 = -nx * sy + nz * cy;
        const NY = ny * cx - NZ1 * sx, NZ = ny * sx + NZ1 * cx;
        const f = 3.6 / (3.6 - Z);
        const px = W / 2 + X * f * unit, py = H / 2 - Y * f * unit;

        const dx = px - mouse.x, dy = py - mouse.y;
        const d = Math.sqrt(dx * dx + dy * dy);
        let add = d < near ? (1 - d / near) * (NZ > -0.1 ? 1 : 0.25) : 0;
        if (wave.t < 1.3) {
          const wd = Math.abs(Math.hypot(px - wave.x, py - wave.y) - ring);
          if (wd < 42) add = Math.max(add, (1 - wd / 42) * (1 - wave.t / 1.3));
        }
        const h = Math.max(h0 * cool, add * add * (0.75 + 0.25 * Math.sin(clock * 9 + i)));
        heat[i] = h;

        // Işık sol üst önden; arkaya bakan noktalar soluk kalır ki biçim okunsun
        const lit = Math.max(0, NX * -0.42 + NY * 0.62 + NZ * 0.66);
        const face = NZ > 0 ? 1 : 0.16 + 0.1 * Math.max(0, 1 + NZ * 3);
        const o = i * 6;
        out[o] = (px / W) * 2 - 1;
        out[o + 1] = 1 - (py / H) * 2;
        out[o + 2] = pt * f * (0.85 + (dark ? lit : 1 - lit) * 0.45) * (1 + h * 4.2);
        out[o + 3] = Math.min(1, (dark ? 0.34 + lit * 0.85 : 0.95 - lit * 0.5) * face * (0.75 + 0.25 * f));
        out[o + 4] = h;
        out[o + 5] = A[j + 6]! * (1 - t) + B[j + 6]! * t;
      }
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform3fv(u("base"), rgb(dark ? "#dfe6e4" : "#161718"));
      gl.uniform3fv(u("tint"), rgb(dark ? "#ffc81a" : "#d79a00"));
      gl.uniform3fv(u("hot"), rgb(dark ? "#ffe07a" : "#ffb400"));
      gl.uniform1f(u("glow"), dark ? 1 : 0);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, out);
      gl.drawArrays(gl.POINTS, 0, n);
      if (seen) raf = requestAnimationFrame(draw);
    };
    const wake = () => {
      if (!raf && seen) {
        last = performance.now();
        raf = requestAnimationFrame(draw);
      }
    };

    const at = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const move = (e: PointerEvent) => {
      const p = at(e);
      mouse.x = p.x;
      mouse.y = p.y;
      mouse.on = p.x > -80 && p.y > -80 && p.x < W + 80 && p.y < H + 80;
      if (dragging && e.pointerId === dragging.id) {
        yaw += (e.clientX - dragging.x) * 0.009;
        dragging.x = e.clientX;
      }
    };
    const down = (e: PointerEvent) => {
      const p = at(e);
      wave = { x: p.x, y: p.y, t: 0 };
      dragging = { x: e.clientX, id: e.pointerId };
      el.setPointerCapture(e.pointerId);
      move(e);
    };
    const up = (e: PointerEvent) => {
      dragging = null;
      if (e.pointerType !== "mouse") {
        mouse.x = mouse.y = -9999;
        mouse.on = false;
      }
    };
    window.addEventListener("pointermove", move, { passive: true });
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    const ro = new ResizeObserver(size);
    ro.observe(el);
    // Ekranda değilken çizim durur
    const io = new IntersectionObserver(([x]) => {
      seen = !!x?.isIntersecting;
      wake();
    });
    io.observe(el);
    return () => {
      seen = false;
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      window.removeEventListener("pointermove", move);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
    };
  }, [key, count, turn, scale, sway]);

  return <canvas ref={canvas} className={className} role="img" aria-label={label} />;
}
