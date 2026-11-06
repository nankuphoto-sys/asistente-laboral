import "dotenv/config";
import { readFile } from "node:fs/promises";
import { buscarArticulos, MODO_POR_DEFECTO, MODOS } from "./buscar.js";
import { conectar, verificarIndice } from "./db.js";
import { leerArticulos } from "./datos.js";
import { describirError } from "./errores.js";
import { crearModelo, responder } from "./responder.js";

/**
 * Evaluación en dos partes:
 * 1. Recuperación (sin costo de API): ¿el artículo correcto queda entre los 6 que llegan al modelo?
 *    Se compara búsqueda por vector, por texto e híbrida.
 * 2. Respuesta (con Claude, en el modo por defecto): ¿responde citando un artículo correcto, verificado?
 *    ¿Se niega a responder lo que no está en el Código?
 * Uso: npm run evaluar            (recuperación + respuestas)
 *      npm run evaluar -- --solo-recuperacion
 */
interface Caso {
  pregunta: string;
  articulos?: string[];
  fuera_de_alcance?: boolean;
}

const soloRecuperacion = process.argv.includes("--solo-recuperacion");
const casos: Caso[] = JSON.parse(await readFile("casos/preguntas.json", "utf8"));
const dentro = casos.filter((c) => !c.fuera_de_alcance);
const fuera = casos.filter((c) => c.fuera_de_alcance);
const { articulos, huella } = await leerArticulos();
const todos = new Map(articulos.map((a) => [a.numero, a]));
const pct = (n: number, d: number) => `${Math.round((n / d) * 100)} %`;
const pool = conectar();

try {
  await verificarIndice(pool, articulos, huella);
  console.log(`Recuperación: ¿el artículo correcto queda entre los 6 primeros? (${dentro.length} preguntas)\n`);
  const filas: string[] = [];
  for (const modo of MODOS) {
    let aciertos = 0;
    let primero = 0;
    const fallos: string[] = [];
    for (const c of dentro) {
      const encontrados = await buscarArticulos(pool, c.pregunta, modo);
      if (encontrados.some((n) => c.articulos!.includes(n))) aciertos++;
      else fallos.push(`"${c.pregunta}" (esperaba ${c.articulos!.join("/")}, trajo ${encontrados.join(", ")})`);
      if (c.articulos!.includes(encontrados[0])) primero++;
    }
    filas.push(`| ${modo} | ${pct(aciertos, dentro.length)} (${aciertos}/${dentro.length}) | ${pct(primero, dentro.length)} |`);
    for (const f of fallos) console.log(`  [${modo}] no encontró: ${f}`);
  }
  console.log("\n| Búsqueda | Artículo correcto entre los 6 | Artículo correcto en 1.er lugar |");
  console.log("| --- | --- | --- |");
  for (const f of filas) console.log(f);

  if (!soloRecuperacion) {
    if (!process.env.ANTHROPIC_API_KEY) throw new Error("Falta ANTHROPIC_API_KEY en .env");
    console.log(`\nRespuestas (búsqueda ${MODO_POR_DEFECTO} + Claude), ${casos.length} preguntas:\n`);
    const modelo = crearModelo();
    let correctas = 0;
    let negativasCorrectas = 0;
    let rechazadas = 0;
    let sinRespaldo = 0;
    let referenciasSueltas = 0;
    for (const c of casos) {
      const r = await responder(pool, todos, c.pregunta, MODO_POR_DEFECTO, modelo);
      rechazadas += r.citas_rechazadas.length;
      if (r.sin_respaldo) sinRespaldo++;
      if (r.suficiente && r.referencias_sin_respaldo.length) referenciasSueltas++;
      let ok: boolean;
      if (c.fuera_de_alcance) {
        ok = !r.suficiente;
        if (ok) negativasCorrectas++;
      } else {
        ok = r.suficiente && r.citas.some((cita) => c.articulos!.includes(cita.articulo));
        if (ok) correctas++;
      }
      const citadas = [...new Set(r.citas.map((x) => x.articulo))].join(", ") || "—";
      console.log(`${ok ? "✔" : "✘"} ${c.pregunta}  → ${r.suficiente ? `cita ${citadas}` : "no lo encuentra"}`);
      for (const x of r.citas_rechazadas) console.log(`    · cita rechazada (art. ${x.articulo}): "${x.fragmento.slice(0, 80)}"`);
    }
    console.log(`\nDentro del Código: ${correctas}/${dentro.length} respondidas citando un artículo correcto y verificado.`);
    console.log(`Fuera del Código: ${negativasCorrectas}/${fuera.length} se negó a responder (lo correcto).`);
    console.log(`Citas rechazadas por la verificación: ${rechazadas}. Respuestas sin ninguna cita válida: ${sinRespaldo}.`);
    console.log(`Respuestas que mencionan un artículo sin cita verificada: ${referenciasSueltas}.`);
  }
} catch (error) {
  console.error(describirError(error));
  process.exitCode = 1;
} finally {
  await pool.end();
}
