import "dotenv/config";
import { MODO_POR_DEFECTO, MODOS, type Modo } from "./buscar.js";
import { conectar, verificarIndice } from "./db.js";
import { leerArticulos } from "./datos.js";
import { describirError } from "./errores.js";
import { responder } from "./responder.js";

const args = process.argv.slice(2);
const modoArg = args.find((a) => a.startsWith("--modo="))?.slice(7) as Modo | undefined;
const pregunta = args.filter((a) => !a.startsWith("--")).join(" ").trim();

if (!pregunta) {
  console.error('Uso: npm run preguntar -- "¿Cuántos días de vacaciones me tocan?" [--modo=vector|hibrido|texto]');
  process.exit(1);
}
if (modoArg && !MODOS.includes(modoArg)) {
  console.error(`Modo no válido. Usa uno de: ${MODOS.join(", ")}`);
  process.exit(1);
}
if (!process.env.ANTHROPIC_API_KEY) {
  console.error("Falta ANTHROPIC_API_KEY. Copia .env.example como .env y pon tu clave.");
  process.exit(1);
}

const { articulos, huella } = await leerArticulos();
const todos = new Map(articulos.map((a) => [a.numero, a]));
const pool = conectar();

try {
  await verificarIndice(pool, articulos, huella);
  const inicio = Date.now();
  const r = await responder(pool, todos, pregunta, modoArg ?? MODO_POR_DEFECTO);
  const segundos = ((Date.now() - inicio) / 1000).toFixed(1);

  console.log(r.suficiente ? r.respuesta : `No lo encuentro en el Código Sustantivo del Trabajo. ${r.respuesta}`);
  if (r.citas.length) {
    console.log("\nFuentes:");
    for (const c of r.citas) console.log(`  - Art. ${c.articulo}${c.titulo ? ` (${c.titulo})` : ""}: "${c.fragmento}"\n    ${c.url}`);
  }
  if (r.citas_rechazadas.length) {
    console.log(`\n(Se descartaron ${r.citas_rechazadas.length} cita(s) que no aparecen completas en el artículo indicado.)`);
  }
  if (r.sin_respaldo) console.log("\nAviso: ninguna cita de esta respuesta se pudo verificar; tómala con cautela.");
  else if (r.suficiente && r.referencias_sin_respaldo.length) {
    console.log(
      `\nAviso: la respuesta menciona el/los art. ${r.referencias_sin_respaldo.join(", ")} sin una cita verificada que lo respalde; revísalo en el Código.`,
    );
  }
  console.log(`\nArtículos consultados: ${r.articulos_consultados.join(", ")} · ${segundos} s`);
  console.log("Información general, no es asesoría legal. Texto del Código según la Secretaría del Senado.");
} catch (error) {
  console.error(`No se pudo responder: ${describirError(error)}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
