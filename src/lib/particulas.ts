import { reduceMovimiento } from "./scroll";

/**
 * Particle Reveal para la pantalla de carga.
 * El logo (isotipo con su sombreado) y el texto real de la marca se rasterizan en un canvas aparte, se muestrean
 * los píxeles visibles y cada uno se vuelve un rombo diminuto. Todo se dibuja en UNA sola llamada de WebGL.
 *
 * Mecánica (según la especificación):
 *  - Cada punto arranca a 6–161 px de su destino, en una dirección con semilla fija, y ese desfase se multiplica
 *    por max(0, 1 − t/1.65)². En 1.65 s la nube se contrae y se ilumina hasta formar la marca.
 *  - Se guardan las últimas 8 muestras del puntero. Dentro de un radio de 23–58 px los puntos se empujan hacia fuera
 *    con un ligero giro tangencial y caída cuadrática; cada toque se apaga en 720 ms. Los puntos lejanos no se mueven.
 *  - Cuando el ensamble y los empujones terminan, se dejan de pedir cuadros.
 *  - Sin WebGL o con "reducir movimiento" no se hace nada: queda el logo y el texto estáticos del HTML.
 */

const ENSAMBLE = 1.65; // s que tarda la nube en formar la marca
const REPOSO = 0.6; // s extra que se deja la marca ya formada antes de quitar la pantalla de carga
const DECAE = 0.72; // s que dura cada empujón del puntero
const ALFA_MIN = 56; // de 255: píxeles menos opacos que esto no cuentan
const MUESTRAS = 8;
const Q = 2; // se rasteriza al doble para que el texto pequeño quede nítido
const FLOATS = 10; // dx, dy, 4 semillas, r, g, b, tamaño

export type Particulas = { activo: boolean; terminado: Promise<void>; destruir: () => void };

const limitar = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const espera = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Generador pseudoaleatorio con semilla (mulberry32): mismo punto → mismos números siempre. */
function semilla(a: number) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cargarImagen(src: string) {
  return new Promise<HTMLImageElement>((ok, mal) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => mal(new Error("logo"));
    img.src = src;
  });
}

const fuenteTitulo = '"Bricolage Grotesque", "Onest", system-ui, sans-serif';
const fuenteTexto = '"Onest", system-ui, -apple-system, "Segoe UI", sans-serif';

type Texto = { txt: string; font: (px: number) => string; color: string; esp: number; tam: number; punto: number };

/**
 * Arma la marca (logo + "tomate" + "desarrollo web" + eslogan), la rasteriza y devuelve un punto por píxel visible.
 * Exportada por si quieres probar el muestreo aparte.
 */
export function muestrear(w: number, h: number, img: HTMLImageElement) {
  const medir = document.createElement("canvas").getContext("2d")!;

  const disponer = (escala: number) => {
    const S = limitar(Math.min(w * 0.4, h * 0.3), 110, 230) * escala; // lado del logo
    const T = S * 0.46; // tamaño del título
    const textos: Texto[] = [
      { txt: "tomate", font: (px) => `800 ${px}px ${fuenteTitulo}`, color: "#E1D4C2", esp: 0, tam: T, punto: 2.0 },
      { txt: "desarrollo web", font: (px) => `500 ${px}px ${fuenteTexto}`, color: "#BEB5A9", esp: 0.14, tam: T * 0.36, punto: 1.7 },
      { txt: "Tu marca en cada click", font: (px) => `500 ${px}px ${fuenteTexto}`, color: "#C9A45C", esp: 0.05, tam: T * 0.31, punto: 1.6 },
    ];
    const g = [S * 0.04, T * 0.16, T * 0.36]; // separaciones entre bloques

    const info = textos.map((t) => {
      medir.font = t.font(t.tam);
      const m = medir.measureText(t.txt);
      const asc = m.actualBoundingBoxAscent || t.tam * 0.8;
      const desc = m.actualBoundingBoxDescent || t.tam * 0.2;
      let ancho = m.width;
      if (t.esp) {
        ancho = 0;
        for (const c of t.txt) ancho += medir.measureText(c).width + t.esp * t.tam;
        ancho -= t.esp * t.tam;
      }
      return { ...t, asc, desc, ancho };
    });

    let y = S + g[0];
    const filas = info.map((t, i) => {
      const fila = { ...t, top: y };
      y += t.asc + t.desc + (g[i + 1] ?? 0);
      return fila;
    });
    const bw = Math.ceil(Math.max(S, ...info.map((t) => t.ancho))) + 8;
    const bh = Math.ceil(y) + 4;
    return { S, filas, bw, bh };
  };

  let d = disponer(1);
  if (d.bw > w * 0.9) d = disponer((w * 0.9) / d.bw); // pantallas muy angostas: se encoge la marca completa

  const { S, filas, bw, bh } = d;
  const W = bw * Q;
  const H = bh * Q;
  const lienzo = document.createElement("canvas");
  lienzo.width = W;
  lienzo.height = H;
  const ctx = lienzo.getContext("2d", { willReadFrequently: true })!;
  ctx.scale(Q, Q);
  ctx.drawImage(img, (bw - S) / 2, 0, S, S);
  ctx.textBaseline = "alphabetic";
  for (const f of filas) {
    ctx.font = f.font(f.tam);
    ctx.fillStyle = f.color;
    let x = (bw - f.ancho) / 2;
    const base = f.top + f.asc;
    if (!f.esp) ctx.fillText(f.txt, x, base);
    else
      for (const c of f.txt) {
        ctx.fillText(c, x, base);
        x += ctx.measureText(c).width + f.esp * f.tam;
      }
  }
  const px = ctx.getImageData(0, 0, W, H).data;

  const ox = (w - bw) / 2;
  const oy = (h - bh) / 2 - h * 0.015;
  const capas = [
    { x: (bw - S) / 2, y: 0, w: S, h: S, paso: 4, punto: 2.6, salto: 0.8 },
    ...filas.map((f) => ({ x: (bw - f.ancho) / 2, y: f.top, w: f.ancho, h: f.asc + f.desc, paso: 2, punto: f.punto, salto: 0 })),
  ];

  const lista: number[] = [];
  capas.forEach((c, k) => {
    const x0 = Math.max(0, Math.floor((c.x - 2) * Q));
    const x1 = Math.min(W, Math.ceil((c.x + c.w + 2) * Q));
    const y0 = Math.max(0, Math.floor((c.y - 2) * Q));
    const y1 = Math.min(H, Math.ceil((c.y + c.h + 2) * Q));
    for (let y = y0; y < y1; y += c.paso) {
      for (let x = x0; x < x1; x += c.paso) {
        const i = (y * W + x) * 4;
        if (px[i + 3] < ALFA_MIN) continue;
        const r = semilla((x * 73856093) ^ (y * 19349663) ^ (k * 83492791));
        const jx = c.salto ? (r() - 0.5) * 2 * c.salto : 0;
        const jy = c.salto ? (r() - 0.5) * 2 * c.salto : 0;
        lista.push(
          ox + x / Q + jx, oy + y / Q + jy,
          r(), r(), r(), r(),
          px[i] / 255, px[i + 1] / 255, px[i + 2] / 255,
          c.punto
        );
      }
    }
  });
  return { datos: new Float32Array(lista), total: lista.length / FLOATS };
}

const VERT = `
precision highp float;
attribute vec2 aDest;
attribute vec4 aSeed;
attribute vec3 aCol;
attribute float aSize;
uniform vec2 uRes;
uniform float uT;
uniform float uDpr;
uniform float uR;
uniform vec4 uPtr[${MUESTRAS}];
varying vec3 vCol;
varying float vA;
varying float vRot;
varying float vAsp;
void main() {
  float prog = clamp(uT / ${ENSAMBLE.toFixed(2)}, 0.0, 1.0);
  float k = max(0.0, 1.0 - uT / ${ENSAMBLE.toFixed(2)});
  k *= k;
  float ang = aSeed.x * 6.2831853;
  float rad = 6.0 + aSeed.y * 155.0;
  vec2 p = aDest + vec2(cos(ang), sin(ang)) * rad * k;

  for (int i = 0; i < ${MUESTRAS}; i++) {
    vec4 s = uPtr[i];
    float edad = uT - s.z;
    if (edad >= 0.0 && edad < ${DECAE.toFixed(2)}) {
      vec2 d = aDest - s.xy;
      float dist = length(d);
      if (dist < uR) {
        float f = 1.0 - dist / uR;
        f *= f;
        float dec = 1.0 - edad / ${DECAE.toFixed(2)};
        vec2 dir = d / max(dist, 0.001);
        vec2 tang = vec2(-dir.y, dir.x);
        p += (dir + tang * 0.35) * f * dec * uR * 0.75;
      }
    }
  }

  float luz = smoothstep(0.0, 1.0, prog);
  vCol = aCol * (0.35 + 0.65 * luz);
  vA = 0.45 + 0.55 * luz;
  vRot = (aSeed.z - 0.5) * 0.9;
  vAsp = 0.8 + 0.5 * fract(aSeed.z * 7.13);
  gl_Position = vec4(p.x / uRes.x * 2.0 - 1.0, 1.0 - p.y / uRes.y * 2.0, 0.0, 1.0);
  gl_PointSize = max(2.0, aSize * uDpr * (0.85 + 0.45 * aSeed.w));
}`;

const FRAG = `
precision mediump float;
varying vec3 vCol;
varying float vA;
varying float vRot;
varying float vAsp;
void main() {
  vec2 c = (gl_PointCoord - 0.5) * 2.5;
  float cs = cos(vRot);
  float sn = sin(vRot);
  vec2 q = vec2(cs * c.x + sn * c.y, -sn * c.x + cs * c.y);
  float d = abs(q.x) * vAsp + abs(q.y) / vAsp;
  float a = 1.0 - smoothstep(0.78, 1.0, d);
  if (a <= 0.01) discard;
  gl_FragColor = vec4(vCol * vA * a, vA * a);
}`;

function compilar(gl: WebGLRenderingContext, tipo: number, fuente: string) {
  const s = gl.createShader(tipo)!;
  gl.shaderSource(s, fuente);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader");
  return s;
}

export function iniciarParticulas(splash: HTMLElement): Particulas {
  let resolverFin!: () => void;
  const terminado = new Promise<void>((r) => (resolverFin = r));

  // Sin animación: queda el logo y el texto reales del HTML. Se espera lo mismo que antes (0.7 s).
  const sinParticulas = (): Particulas => {
    splash.classList.add("s-fallback");
    setTimeout(resolverFin, 700);
    return { activo: false, terminado, destruir() {} };
  };

  if (typeof window === "undefined" || reduceMovimiento()) return sinParticulas();

  const canvas = document.createElement("canvas");
  canvas.className = "s-canvas";
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false }) as WebGLRenderingContext | null;
  if (!gl) return sinParticulas();

  let vivo = true;
  let raf = 0;
  let t0 = 0;
  let corriendo = false;
  let ultimoToque = -10;
  let ux = -999;
  let uy = -999;
  let ut = -10;
  let sig = 0;
  let total = 0;
  let timerFin = 0;
  let timerResize = 0;
  const ptr = new Float32Array(MUESTRAS * 4);
  for (let i = 0; i < MUESTRAS; i++) ptr[i * 4 + 2] = -10;

  const programa = gl.createProgram()!;
  const buffer = gl.createBuffer()!;
  let loc: Record<string, number | WebGLUniformLocation | null> = {};

  const ahora = () => Math.max(0, (performance.now() - t0) / 1000);

  const dibujar = (t: number) => {
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(loc.uT as WebGLUniformLocation, t);
    gl.uniform4fv(loc.uPtr as WebGLUniformLocation, ptr);
    gl.drawArrays(gl.POINTS, 0, total);
  };

  const bucle = () => {
    raf = 0;
    if (!vivo) return;
    const t = ahora();
    dibujar(t);
    // Se sigue pidiendo cuadros solo mientras la nube se arma o queda algún empujón sin apagar.
    if (t < ENSAMBLE || t - ultimoToque < DECAE + 0.05) raf = requestAnimationFrame(bucle);
    else corriendo = false;
  };
  const despertar = () => {
    if (corriendo || !vivo) return;
    corriendo = true;
    raf = requestAnimationFrame(bucle);
  };

  const cargarPuntos = (img: HTMLImageElement) => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(loc.uRes as WebGLUniformLocation, w, h);
    gl.uniform1f(loc.uDpr as WebGLUniformLocation, dpr);
    gl.uniform1f(loc.uR as WebGLUniformLocation, limitar(Math.min(w, h) * 0.085, 23, 58));
    const { datos, total: n } = muestrear(w, h, img);
    total = n;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, datos, gl.STATIC_DRAW);
    const B = FLOATS * 4;
    const atributo = (nombre: string, tam: number, desde: number) => {
      const a = gl.getAttribLocation(programa, nombre);
      gl.enableVertexAttribArray(a);
      gl.vertexAttribPointer(a, tam, gl.FLOAT, false, B, desde * 4);
    };
    atributo("aDest", 2, 0);
    atributo("aSeed", 4, 2);
    atributo("aCol", 3, 6);
    atributo("aSize", 1, 9);
  };

  const alMover = (e: PointerEvent) => {
    if (!vivo) return;
    const t = ahora();
    if (Math.hypot(e.clientX - ux, e.clientY - uy) < 5 && t - ut < 0.03) return;
    ux = e.clientX;
    uy = e.clientY;
    ut = t;
    ptr[sig * 4] = e.clientX;
    ptr[sig * 4 + 1] = e.clientY;
    ptr[sig * 4 + 2] = t;
    sig = (sig + 1) % MUESTRAS;
    ultimoToque = t;
    despertar();
  };

  const caer = () => {
    // Algo falló: se quita el canvas y se deja el logo y el texto estáticos.
    vivo = false;
    cancelAnimationFrame(raf);
    splash.classList.add("s-fallback");
    canvas.remove();
    clearTimeout(timerFin);
    setTimeout(resolverFin, 700);
  };

  let imagen: HTMLImageElement | null = null;
  const alRedimensionar = () => {
    clearTimeout(timerResize);
    timerResize = window.setTimeout(() => {
      if (!vivo || !imagen) return;
      try {
        cargarPuntos(imagen);
        despertar();
        dibujar(ahora());
      } catch {
        caer();
      }
    }, 150);
  };

  const arrancar = (img: HTMLImageElement) => {
    gl.attachShader(programa, compilar(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(programa, compilar(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(programa);
    if (!gl.getProgramParameter(programa, gl.LINK_STATUS)) throw new Error("programa");
    gl.useProgram(programa);
    loc = { uRes: gl.getUniformLocation(programa, "uRes"), uT: gl.getUniformLocation(programa, "uT"), uDpr: gl.getUniformLocation(programa, "uDpr"), uR: gl.getUniformLocation(programa, "uR"), uPtr: gl.getUniformLocation(programa, "uPtr") };
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);

    imagen = img;
    cargarPuntos(img);
    splash.style.touchAction = "none";
    splash.insertBefore(canvas, splash.firstChild);
    splash.addEventListener("pointermove", alMover, { passive: true });
    splash.addEventListener("pointerdown", alMover, { passive: true });
    window.addEventListener("resize", alRedimensionar);
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); caer(); });

    t0 = performance.now();
    corriendo = true;
    raf = requestAnimationFrame(bucle);
    timerFin = window.setTimeout(resolverFin, (ENSAMBLE + REPOSO) * 1000);
  };

  // Se espera a que el logo y las fuentes estén listas para que el texto de partículas use la tipografía real.
  const fuentes = Promise.race([
    Promise.all([document.fonts?.load(`800 48px "Bricolage Grotesque"`), document.fonts?.load(`500 20px "Onest"`)]),
    espera(900),
  ]).catch(() => undefined);

  Promise.all([cargarImagen("/icon-512.png"), fuentes])
    .then(([img]) => {
      if (vivo) arrancar(img);
    })
    .catch(caer);

  return {
    activo: true,
    terminado,
    destruir() {
      if (!vivo && !canvas.isConnected) return;
      vivo = false;
      cancelAnimationFrame(raf);
      clearTimeout(timerFin);
      clearTimeout(timerResize);
      splash.removeEventListener("pointermove", alMover);
      splash.removeEventListener("pointerdown", alMover);
      window.removeEventListener("resize", alRedimensionar);
      canvas.remove();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
