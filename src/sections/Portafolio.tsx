import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { PROYECTOS, type Proyecto } from "../data/contenido";
import { Revelar, TituloSube } from "../components/Revelar";
import { irA, reduceMovimiento } from "../lib/scroll";

/**
 * Portada fija del proyecto: nada de iframes (cargaban lento, a veces nunca, y gastaban batería).
 * Si el proyecto trae `imagen`, se muestra la captura; si no (o si falla), una portada diseñada con su nombre y color.
 * El contenido va dentro de `.ventana-par`, que se desliza un poco al hacer scroll (parallax).
 */
function Vista({ p }: { p: Proyecto }) {
  const [fallo, setFallo] = useState(false);
  const dominio = p.url.replace(/^https?:\/\//, "").replace(/\/$/, "");
  const conImagen = Boolean(p.imagen) && !fallo;

  return (
    <div className="ventana" style={{ "--tono": p.color } as React.CSSProperties}>
      <div className="ventana-chrome" aria-hidden="true">
        <i /><i /><i /><span>{dominio}</span>
      </div>

      <div className="ventana-par">
        {conImagen ? (
          <img
            className="ventana-img"
            src={p.imagen}
            alt={`Captura del sitio de ${p.nombre}`}
            width={1600}
            height={1040}
            loading="lazy"
            decoding="async"
            draggable={false}
            onError={() => setFallo(true)}
          />
        ) : (
          <div className="portada" aria-hidden="true">
            <span className="portada-letra">{p.nombre.charAt(0)}</span>
            <div className="portada-nav"><b /><i /><i /><i /><em /></div>
            <div className="portada-cuerpo">
              <strong className="portada-nombre">{p.nombre}</strong>
              <span className="portada-linea" />
              <span className="portada-linea corta" />
            </div>
            <div className="portada-grid"><i /><i /><i /></div>
          </div>
        )}
      </div>

      <a className="ventana-velo" href={p.url} target="_blank" rel="noopener noreferrer" aria-label={`Abrir ${p.nombre} en una pestaña nueva`} draggable={false}>
        <span className="btn btn-primario btn-chico">Visitar sitio <ArrowUpRight /></span>
      </a>
    </div>
  );
}

const dos = (n: number) => String(n).padStart(2, "0");

export function Portafolio() {
  const pista = useRef<HTMLDivElement>(null);
  const [actual, setActual] = useState(0);
  const total = PROYECTOS.length + 1; // proyectos + la tarjeta "tu negocio"

  /**
   * Animación ligada al scroll: por cada diapositiva calculamos qué tan lejos está del centro
   * y lo mandamos a CSS en dos variables:
   *   --d  (0 a 1)   distancia al centro → escala y opacidad
   *   --s  (-1 a 1)  lado (izq/der)       → inclinación 3D y parallax de la imagen
   * Sin librerías extra y con un solo requestAnimationFrame por tick de scroll.
   */
  const actualizar = useCallback(() => {
    const el = pista.current;
    if (!el) return;
    const caja = el.getBoundingClientRect();
    const centro = caja.left + caja.width / 2;
    const quieto = reduceMovimiento();
    let mejor = 0;
    let menor = Infinity;

    const diapos = el.querySelectorAll<HTMLElement>(".diapo");
    diapos.forEach((d, i) => {
      const r = d.getBoundingClientRect();
      const dif = r.left + r.width / 2 - centro;
      const norm = Math.max(-1, Math.min(1, dif / (r.width * 0.9)));
      d.style.setProperty("--d", quieto ? "0" : Math.abs(norm).toFixed(3));
      d.style.setProperty("--s", quieto ? "0" : norm.toFixed(3));
      if (Math.abs(dif) < menor) { menor = Math.abs(dif); mejor = i; }
    });

    const max = el.scrollWidth - el.clientWidth;
    el.parentElement?.style.setProperty("--prog", max > 0 ? (el.scrollLeft / max).toFixed(4) : "0");
    setActual((a) => (a === mejor ? a : mejor));
  }, []);

  useEffect(() => {
    const el = pista.current;
    if (!el) return;
    let raf = 0;
    const tick = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(actualizar);
    };
    tick();
    el.addEventListener("scroll", tick, { passive: true });
    window.addEventListener("resize", tick);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("scroll", tick);
      window.removeEventListener("resize", tick);
    };
  }, [actualizar]);

  const irAlIndice = useCallback((i: number) => {
    const el = pista.current;
    if (!el) return;
    const d = el.querySelectorAll<HTMLElement>(".diapo")[Math.max(0, Math.min(total - 1, i))];
    if (!d) return;
    el.scrollTo({
      left: d.offsetLeft - (el.clientWidth - d.clientWidth) / 2,
      behavior: reduceMovimiento() ? "auto" : "smooth",
    });
  }, [total]);

  // Arrastrar con el mouse (en pantallas táctiles ya funciona el deslizar nativo).
  const arrastre = useRef({ activo: false, x: 0, inicio: 0, movido: false });
  const alBajar = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    const el = pista.current;
    if (!el) return;
    arrastre.current = { activo: true, x: e.clientX, inicio: el.scrollLeft, movido: false };
  };
  const alMover = (e: React.PointerEvent<HTMLDivElement>) => {
    const a = arrastre.current;
    const el = pista.current;
    if (!a.activo || !el) return;
    const dx = e.clientX - a.x;
    if (!a.movido && Math.abs(dx) > 6) {
      a.movido = true;
      el.classList.add("arrastrando");
    }
    if (a.movido) el.scrollLeft = a.inicio - dx;
  };
  const alSoltar = () => {
    const el = pista.current;
    if (!arrastre.current.activo) return;
    arrastre.current.activo = false;
    el?.classList.remove("arrastrando");
    // El click que llega justo después de arrastrar no debe abrir ningún enlace.
    if (arrastre.current.movido) setTimeout(() => { arrastre.current.movido = false; }, 0);
  };
  const frenarClic = (e: React.MouseEvent) => {
    if (arrastre.current.movido) { e.preventDefault(); e.stopPropagation(); }
  };

  const alTeclear = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowRight") { e.preventDefault(); irAlIndice(actual + 1); }
    if (e.key === "ArrowLeft") { e.preventDefault(); irAlIndice(actual - 1); }
  };

  return (
    <section className="seccion" id="portafolio" aria-labelledby="port-titulo">
      <div className="contenedor">
        <div className="cabecera">
          <TituloSube id="port-titulo" lineas={["No te lo contamos,", "te lo enseñamos."]} />
          <Revelar retraso={0.15}>
            <p>Proyectos reales, en línea y funcionando. Desliza, arrastra o usa las flechas y pruébalos tú mismo.</p>
          </Revelar>
        </div>
      </div>

      <Revelar retraso={0.1} distancia={60}>
        <div className="carrusel">
          <div
            ref={pista}
            className="carrusel-pista"
            role="region"
            aria-roledescription="carrusel"
            aria-label="Proyectos del portafolio"
            tabIndex={0}
            onKeyDown={alTeclear}
            onPointerDown={alBajar}
            onPointerMove={alMover}
            onPointerUp={alSoltar}
            onPointerCancel={alSoltar}
            onPointerLeave={alSoltar}
            onClickCapture={frenarClic}
          >
            {PROYECTOS.map((p, i) => (
              <div className="diapo" key={p.id} role="group" aria-roledescription="diapositiva" aria-label={`${i + 1} de ${total}`}>
                <article className="proyecto vidrio">
                  <Vista p={p} />
                  <div className="proyecto-info">
                    <span className="proyecto-num" aria-hidden="true">{dos(i + 1)}</span>
                    <span className="tipo" style={{ color: p.color }}>{p.tipo}</span>
                    <h3>{p.nombre}</h3>
                    <p>{p.descripcion}</p>
                    <div className="tags">{p.etiquetas.map((t) => <span key={t}>{t}</span>)}</div>
                    <div className="proyecto-acc">
                      <a className="btn btn-fantasma btn-chico" href={p.url} target="_blank" rel="noopener noreferrer" draggable={false}>
                        Ver sitio en vivo <ArrowUpRight />
                      </a>
                    </div>
                  </div>
                </article>
              </div>
            ))}

            {/* Última diapositiva: el siguiente lugar del portafolio */}
            <div className="diapo" role="group" aria-roledescription="diapositiva" aria-label={`${total} de ${total}`}>
              <div className="vacio">
                <div className="vacio-ico">
                  <Plus />
                </div>
                <div>
                  <h3>Este espacio es para tu negocio.</h3>
                  <p>Tu página podría ser el siguiente proyecto que enseñemos aquí.</p>
                </div>
                <button className="btn btn-primario" onClick={() => irA("#contacto")}>
                  Quiero ser el siguiente
                </button>
              </div>
            </div>
          </div>

          <div className="contenedor carrusel-ctrl">
            <div className="carrusel-barra" aria-hidden="true"><i /></div>
            <span className="carrusel-cuenta" aria-live="polite">
              <b>{dos(actual + 1)}</b> / {dos(total)}
            </span>
            <div className="carrusel-flechas">
              <button className="flecha" onClick={() => irAlIndice(actual - 1)} disabled={actual === 0} aria-label="Proyecto anterior">
                <ChevronLeft />
              </button>
              <button className="flecha" onClick={() => irAlIndice(actual + 1)} disabled={actual === total - 1} aria-label="Siguiente proyecto">
                <ChevronRight />
              </button>
            </div>
          </div>
        </div>
      </Revelar>
    </section>
  );
}
