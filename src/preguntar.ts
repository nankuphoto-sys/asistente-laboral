import "dotenv/config";
import { readFile } from "node:fs/promises";
import type { Articulo } from "./articulos.js";
import { MODO_POR_DEFECTO, MODOS, type Modo } from "./buscar.js";
import { conectar } from "./db.js";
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

const articulos: Articulo[] = JSON.parse(await readFile("datos/articulos.json", "utf8"));
const todos = new Map(articulos.map((a) => [a.numero, a]));
const pool = conectar();

try {
  const inicio = Date.now();
  const r = await responder(pool, todos, pregunta, modoArg ?? MODO_POR_DEFECTO);
  const segundos = ((Date.now() - inicio) / 1000).toFixed(1);

  console.log(r.suficiente ? r.respuesta : `No lo encuentro en el Código Sustantivo del Trabajo. ${r.respuesta}`);
  if (r.citas.length) {
    console.log("\nFuentes:");
    for (const c of r.citas) console.log(`  - Art. ${c.articulo}${c.titulo ? ` (${c.titulo})` : ""}: "${c.fragmento}"\n    ${c.url}`);
  }
  if (r.citas_rechazadas.length) {
    console.log(`\n(Se descartaron ${r.citas_rechazadas.length} cita(s) que no aparecen en el artículo indicado.)`);
  }
  if (r.sin_respaldo) console.log("\nAviso: ninguna cita de esta respuesta se pudo verificar; tómala con cautela.");
  console.log(`\nArtículos consultados: ${r.articulos_consultados.join(", ")} · ${segundos} s`);
  console.log("Información general, no es asesoría legal. Texto del Código según la Secretaría del Senado.");
} catch (error) {
  const mensaje = error instanceof Error ? error.message : String(error);
  if (mensaje.includes("ECONNREFUSED")) console.error("No pude conectarme a la base. ¿Corriste docker compose up -d?");
  else if (mensaje.includes("401")) console.error("La API key no es válida. Revisa ANTHROPIC_API_KEY en tu archivo .env.");
  else console.error(`No se pudo responder: ${mensaje}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
