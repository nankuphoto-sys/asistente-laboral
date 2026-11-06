import { parse } from "node-html-parser";

/** Un artículo del Código Sustantivo del Trabajo, ya limpio. */
export interface Articulo {
  /** Número tal como lo publica el Senado: "186", "185-A". */
  numero: string;
  /** Título del artículo: "DURACION". */
  titulo: string;
  /** Parte, título y capítulo donde está: "CAPITULO IV. VACACIONES ANUALES REMUNERADAS." */
  seccion: string;
  texto: string;
  /** El texto dice que fue derogado. */
  derogado: boolean;
  url: string;
}

/** Nombre del enlace de un artículo: "186", "185-A" o, en algunos agregados recientes, "167A". */
const NUMERO_ARTICULO = /^\d+-?[A-Z]?$/;

/**
 * Forma única de escribir el número de un artículo: "art. 167A", "Artículo 167 - a" y "167-A" -> "167-A".
 * La usan el parser, la búsqueda y la verificación de citas.
 */
export function normalizarNumero(n: string): string {
  const sinPrefijo = n.replace(/^\s*art(?:[ií]culos?|s?\.)?\s*/i, "").trim().toUpperCase();
  return sinPrefijo.replace(/^(\d+)\s*-?\s*([A-Z])$/, "$1-$2");
}
const DIVISION = /^(PARTE|TITULO|CAPITULO)/i;

/** Texto plano: entidades decodificadas, sin las llaves que usa el Senado para términos ajustados ({empleador}), espacios simples. */
export function limpiar(texto: string): string {
  return texto
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ") // \s ya cubre el espacio duro (U+00A0)
    .trim();
}

/**
 * Separa "ARTICULO <185-A>. LABORES AGROPECUARIAS. Texto..." en número, título y el resto.
 * El título termina en el primer punto (o donde empieza una nota "<...>"); en algunas páginas
 * el enlace del Senado se cierra tarde y trae parte del texto, por eso se devuelve "resto".
 */
export function leerEncabezado(
  encabezado: string,
  nombreEnlace = "",
): { numero: string; titulo: string; resto: string } | null {
  const limpio = limpiar(encabezado);
  // "1o", "2º": el Senado escribe con ordinal los primeros artículos; algunos derogados dicen "ARTICULOS".
  // La letra sin guion ("167A") nunca es "o": "4o" es el ordinal del artículo 4, no el "4-O".
  const m = limpio.match(/^ART[IÍ]CULOS?\s*<?\s*(\d+(?:-[A-Z]|[A-NP-Z](?![a-z]))?)\s*[oº°]?\s*>?\s*[.\-–]?\s*(.*)$/i);
  // Algunos artículos agregados hace poco no traen el número en el encabezado ("ARTÍCULO. LÍMITE DEL...");
  // en ese caso el número sale del nombre del enlace (name="167A").
  const sinNumero = !m && NUMERO_ARTICULO.test(nombreEnlace) ? limpio.match(/^ART[IÍ]CULOS?\s*\.?\s*(.*)$/i) : null;
  if (!m && !sinNumero) return null;
  const numero = normalizarNumero(m ? m[1] : nombreEnlace);
  const cola = m ? m[2] : sinNumero![1];
  const corte = cola.search(/\.(\s|$)|<|\(/);
  const titulo = (corte === -1 ? cola : cola.slice(0, corte)).trim();
  const resto = (corte === -1 ? "" : cola.slice(corte).replace(/^\.\s*/, "")).trim();
  return { numero, titulo, resto };
}

/** Indicio de que el artículo ya no está vigente, según su propio texto. */
export function pareceDerogado(texto: string): boolean {
  const t = texto.trim();
  // "<Artículo derogado por ...>" sin más texto, o un texto que empieza diciendo que fue derogado.
  return /^<?\s*(art[ií]culo\s+)?derogad[oa]/i.test(t) || /^<[^>]*derogad[oa][^>]*>$/i.test(t);
}

/**
 * Extrae los artículos de una página del Código publicada por la Secretaría del Senado.
 * Cada artículo empieza en un <a class="bookmarkaj" name="186">; todo párrafo siguiente
 * le pertenece hasta el próximo artículo. Los encabezados centrados (PARTE, TITULO,
 * CAPITULO) se guardan como contexto en "seccion".
 */
export function extraerArticulos(html: string, urlPagina: string): Articulo[] {
  const articulos: Articulo[] = [];
  let actual: (Articulo & { partes: string[] }) | null = null;
  const divisiones: Record<string, string> = {};
  let esperandoNombreDe: string | null = null;

  const cerrar = () => {
    if (!actual) return;
    const texto = actual.partes.map(limpiar).filter(Boolean).join("\n"); // un párrafo por línea
    articulos.push({
      numero: actual.numero,
      titulo: actual.titulo,
      seccion: actual.seccion,
      texto,
      derogado: pareceDerogado(texto),
      url: actual.url,
    });
    actual = null;
  };

  // El HTML del Senado anida mal las etiquetas: un parser de árbol mete el resto de la página
  // dentro de un párrafo. Por eso se corta párrafo por párrafo y solo se parsea cada fragmento.
  for (const [, atributos, interior] of html.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi)) {
    const p = parse(interior);
    // Los artículos modificados recientemente (p. ej. por la Ley 2466 de 2025) usan <A name="46"> sin la clase bookmarkaj.
    const marca = p.querySelectorAll("a[name]").find((a) => NUMERO_ARTICULO.test(a.getAttribute("name") ?? "") || DIVISION.test(limpiar(a.text))) ?? null;
    const nombre = marca?.getAttribute("name") ?? "";

    if (/class\s*=\s*"?centrado/i.test(atributos)) {
      const texto = limpiar(p.text);
      if (marca && DIVISION.test(texto)) {
        const tipo = texto.match(DIVISION)![1].toUpperCase();
        divisiones[tipo] = texto;
        // Una división nueva borra las de menor nivel.
        if (tipo === "PARTE") { delete divisiones.TITULO; delete divisiones.CAPITULO; }
        if (tipo === "TITULO") delete divisiones.CAPITULO;
        esperandoNombreDe = tipo;
      } else if (esperandoNombreDe && texto) {
        divisiones[esperandoNombreDe] = `${divisiones[esperandoNombreDe]} ${texto}`;
        esperandoNombreDe = null;
      }
      continue;
    }

    if (marca && NUMERO_ARTICULO.test(nombre)) {
      const encabezado = leerEncabezado(marca.text, nombre);
      if (!encabezado) continue;
      cerrar();
      const despues = limpiar(p.text.slice(p.text.indexOf(marca.text) + marca.text.length));
      // Los artículos sin número en el encabezado lo repiten al inicio del texto: "<167A>".
      const resto = limpiar(`${encabezado.resto} ${despues}`).replace(/^<\s*\d+-?[A-Z]?\s*>\s*/i, "");
      actual = {
        numero: encabezado.numero,
        titulo: encabezado.titulo,
        seccion: ["PARTE", "TITULO", "CAPITULO"].map((t) => divisiones[t]).filter(Boolean).join(" · "),
        texto: "",
        derogado: false,
        url: `${urlPagina}#${nombre}`,
        partes: resto ? [resto] : [],
      };
      continue;
    }

    if (actual) {
      const texto = limpiar(p.text);
      if (texto) actual.partes.push(texto);
    }
  }
  cerrar();
  return articulos;
}

/** Revisa que el resultado del parser sea creíble antes de guardarlo; un corpus incompleto no debe pasar en silencio. */
export const MINIMO_ARTICULOS = 450;

export function validarArticulos(articulos: Articulo[]): { errores: string[]; avisos: string[] } {
  const errores: string[] = [];
  const avisos: string[] = [];
  if (articulos.length < MINIMO_ARTICULOS) {
    errores.push(`Solo ${articulos.length} artículos (se esperan al menos ${MINIMO_ARTICULOS}): la descarga parece incompleta.`);
  }
  const vacios = articulos.filter((a) => !a.texto.trim()).map((a) => a.numero);
  if (vacios.length) errores.push(`Artículos sin texto: ${vacios.join(", ")}.`);

  const enteros = new Set(articulos.map((a) => parseInt(a.numero, 10)).filter(Number.isFinite));
  const maximo = Math.max(0, ...enteros);
  const faltan: number[] = [];
  for (let n = 1; n <= maximo; n++) if (!enteros.has(n)) faltan.push(n);
  if (faltan.length) avisos.push(`Faltan números en la secuencia (1-${maximo}): ${faltan.slice(0, 20).join(", ")}${faltan.length > 20 ? "..." : ""}.`);
  return { errores, avisos };
}
