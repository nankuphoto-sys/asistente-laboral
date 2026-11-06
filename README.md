# Asistente laboral (RAG)

Asistente que responde preguntas sobre el **Código Sustantivo del Trabajo de Colombia** en lenguaje cotidiano y **cita el artículo exacto** de donde sale cada afirmación. Si la respuesta no está en el Código, lo dice en vez de inventarla.

```
$ npm run preguntar -- "¿Cuánto me deben pagar de más por trabajar un domingo?"

Trabajar un domingo (día de descanso obligatorio o festivo) se paga con un recargo del 100% sobre el salario
ordinario, en proporción a las horas que trabaje (art. 179). Sin embargo, el empleador puede aplicar el recargo
de forma gradual: 80% desde el 1 de julio de 2025, 90% desde el 1 de julio de 2026 y 100% pleno desde el
1 de julio de 2027 (art. 179). [...]

Fuentes:
  - Art. 179 (REMUNERACIÓN EN DÍAS DE DESCANSO OBLIGATORIO): "El trabajo en día de descanso obligatorio, o días
    de fiesta se remunera con un recargo del ciento por ciento (100%) sobre el salario ordinario [...]"
    http://www.secretariasenado.gov.co/senado/basedoc/codigo_sustantivo_trabajo_pr006.html#179
```

```
$ npm run preguntar -- "¿Qué porcentaje de mi salario cotizo a pensión?"

No lo encuentro en el Código Sustantivo del Trabajo. [...] no fijan el porcentaje de cotización.
```

Información general, no asesoría legal.

## Cómo funciona

```
                    INDEXAR (una vez)                                     PREGUNTAR
Senado (HTML) ─> 502 artículos ─> 597 fragmentos ─> bge-m3 (Ollama) ─>  pgvector
                                                                          │
pregunta ─> bge-m3 ─> 6 artículos más cercanos ─> Claude responde citando ─> verificación de citas en código
```

- **Datos:** el texto oficial publicado por la Secretaría del Senado, incluida la reforma laboral de la **Ley 2466 de 2025**.
- **Fragmentos:** la mayoría de los artículos cabe en uno solo; los largos se parten en ~1.200 caracteres respetando párrafos, con solapamiento y con el encabezado del artículo en cada pedazo, para que un fragmento suelto siga diciendo de qué trata.
- **Embeddings locales:** `bge-m3` (multilingüe) corriendo en Ollama. Sin costo por llamada; indexar todo el Código tarda unos 10 segundos con GPU.
- **Base vectorial:** PostgreSQL 16 con `pgvector` (índice HNSW, distancia coseno) en Docker.
- **Respuesta:** Claude con salida estructurada (`suficiente`, `respuesta`, `citas`). Solo puede usar los artículos recuperados.
- **Verificación:** cada cita debe aparecer literalmente (y completa: mínimo 5 palabras, no una palabra suelta) en el artículo que dice citar, y ese artículo debe estar entre los entregados. Si no, se descarta y se avisa. Además se revisan los "(art. N)" escritos en el texto de la respuesta: si nombra un artículo que ninguna cita verificada respalda, se avisa. **Límite:** el código comprueba que las citas existan, no que el razonamiento del modelo sea correcto.

## Requisitos

- Node.js 20 o superior
- [Docker Desktop](https://www.docker.com/products/docker-desktop/)
- [Ollama](https://ollama.com) con el modelo de embeddings: `ollama pull bge-m3`
- Una API key de Anthropic ([console.anthropic.com](https://console.anthropic.com/settings/keys))

## Instalación

```bash
npm install
cp .env.example .env      # pon tu ANTHROPIC_API_KEY
docker compose up -d      # PostgreSQL + pgvector en localhost:5434
npm run indexar           # fragmenta, calcula embeddings y llena la base (~10 s con GPU)
npm run preguntar -- "¿Cuántos días de vacaciones me tocan?"
```

`datos/articulos.json` ya viene en el repositorio. Para actualizarlo desde el Senado: `npm run descargar`, `npm run preparar` y `npm run indexar`. El sitio del Senado solo responde por HTTP (sin cifrar): revisa con `git diff datos/articulos.json` que los cambios sean los esperados antes de reindexar. Si cambias el modelo de embeddings o `datos/articulos.json` sin reindexar, `preguntar` y `evaluar` se detienen con un aviso en vez de dar resultados sin sentido.

## Evaluación

```bash
npm test                                 # 40 pruebas sin IA ni base de datos
npm run check                            # typecheck + pruebas (lo que corre la CI)
npm run evaluar -- --solo-recuperacion   # compara las 3 búsquedas (sin costo de API)
npm run evaluar                          # además, respuestas con Claude
```

`casos/preguntas.json`: 22 preguntas escritas como las haría un trabajador ("¿me pueden pagar las vacaciones en plata?"), cada una con el artículo que la responde, y 4 preguntas que **no** están en el Código (cotización a pensión, pasaporte, impuesto de renta, vacaciones en España).

### Recuperación: ¿qué búsqueda funciona mejor?

| Búsqueda | Artículo correcto entre los 6 | Artículo correcto en 1.er lugar |
| --- | --- | --- |
| **Por significado (vectores)** | **100 % (22/22)** | **86 %** |
| Por palabras (texto completo de Postgres) | 59 % (13/22) | 27 % |
| Híbrida (las dos, fusionadas con Reciprocal Rank Fusion) | 91 % (20/22) | 68 % |

Se esperaba que la búsqueda híbrida ganara. No pasó, y la razón es útil: **la gente no habla como la ley**. "Que me paguen las vacaciones *en plata*" y "*compensación en dinero* de las vacaciones" casi no comparten palabras; los embeddings capturan que significan lo mismo, la búsqueda por palabras no.

Antes de concluir se mejoró la búsqueda por palabras: Postgres no pondera por rareza como BM25 (IDF), y palabras como "trabajo" o "salario", que aparecen en cientos de artículos, dominaban el ranking. Ahora se descartan las palabras de la pregunta que aparecen en más del 10 % de los fragmentos (dato del propio índice, `ts_stat`). Eso subió la híbrida de 45 % a 68 % en primer lugar, pero no alcanzó a los vectores. Por eso el modo por defecto es `vector`; la híbrida queda disponible con `--modo=hibrido` (sirve, por ejemplo, para términos jurídicos exactos). El umbral del 10 % se eligió mirando estas mismas 22 preguntas, así que la cifra de la híbrida (68 %) está ajustada sobre el propio conjunto de prueba y es optimista; la conclusión (los vectores ganan) no depende de ese ajuste, pero habría que confirmarla con preguntas nuevas.

### Respuestas (búsqueda por vectores + Claude)

| | Resultado |
| --- | --- |
| Preguntas del Código respondidas citando un artículo correcto, con la cita verificada | **22/22** |
| Preguntas fuera del Código en las que dijo "no lo encuentro" | **4/4** |
| Citas rechazadas por la verificación | 0 |

### Lo que encontró la evaluación (y se corrigió)

- **Artículos invisibles.** Una cita a "art. 167A" fue rechazada. No era un error del modelo: 6 artículos agregados recientemente (59-A, 81-A, 103-C, 163-A, 167-A, 241-A) usan un formato distinto en el HTML del Senado (`<a name="167A">ARTÍCULO. LÍMITE DEL...`) y el parser los estaba pegando al artículo anterior. Se corrigió el parser y se agregó la prueba.
- **La reforma laboral casi queda afuera.** Los 19 artículos modificados por la Ley 2466 de 2025 usan otra marca HTML (`<A name="46">` sin clase) y al principio no se extraían. Sin esa corrección el asistente habría respondido con la ley vieja sobre contratos a término fijo, trabajo dominical y licencia de maternidad.
- **El HTML anida mal las etiquetas.** Un parser de árbol metía el resto de la página dentro de cada párrafo (el artículo 186 salía con 12.000 caracteres en vez de 433). Ahora se corta párrafo por párrafo.

**Con cautela:** son 26 preguntas escritas por la misma persona que construyó el asistente. El Código cambia; el texto es el publicado por el Senado en la fecha de la descarga.

## Estructura

```
src/
  descargar.ts    baja el Código desde el Senado (HTML, con reintentos y huellas SHA-256)
  articulos.ts    parser del HTML: número, título, sección y texto de cada artículo
  preparar.ts     HTML -> datos/articulos.json (valida que el corpus esté completo)
  fragmentos.ts   parte los artículos largos para indexarlos
  embeddings.ts   embeddings locales con Ollama (bge-m3)
  db.ts           esquema de pgvector + texto completo, y comprobación de que el índice corresponde al modelo y a los datos
  datos.ts        lee datos/articulos.json y calcula su huella
  errores.ts      mensajes de error útiles (conexión, API key)
  indexar.ts      llena la base en una transacción (si falla, queda el índice anterior)
  buscar.ts       búsqueda por vector, por texto e híbrida (RRF)
  responder.ts    pide la respuesta a Claude y verifica las citas
  preguntar.ts    comando para una pregunta
  evaluar.ts      evaluación de recuperación y respuestas
datos/            502 artículos ya procesados
casos/            preguntas de evaluación con su artículo esperado
tests/            pruebas con Vitest
```

## Configuración

| Variable | Para qué | Por defecto |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | Clave de la API de Anthropic | (obligatoria para preguntar) |
| `ANTHROPIC_MODEL` | Modelo de Claude | `claude-sonnet-5-5` |
| `DATABASE_URL` | PostgreSQL con pgvector | `postgresql://laboral:laboral@localhost:5434/laboral` |
| `OLLAMA_URL` | Servidor de Ollama | `http://localhost:11434` |
| `EMBEDDINGS_MODEL` | Modelo de embeddings | `bge-m3` |
