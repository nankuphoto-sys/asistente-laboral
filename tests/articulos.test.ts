import { describe, expect, it } from "vitest";
import { extraerArticulos, leerEncabezado, limpiar, pareceDerogado } from "../src/articulos.js";

// Fragmento con las mismas rarezas del HTML real del Senado: etiquetas mal anidadas (<B><A>...</A></B>
// sin cerrar el párrafo de forma limpia), cajas de notas vacías, artículos con y sin clase "bookmarkaj".
const HTML = `
<p class="centrado"><a class="bookmarkaj" name="CAPITULO IV-7-1">CAPITULO IV. </A></p>
<p class="centrado"><span class="b_aj">VACACIONES ANUALES REMUNERADAS.</span></p>
<p><a class="bookmarkaj" name="186">ARTICULO 186. DURACION.</A> </p>
<p>1. Los trabajadores que hubieren prestado sus servicios durante un a&ntilde;o tienen derecho a quince (15) d&iacute;as.</p>
<div><a class="caja_vja_encabezado" href="javascript:insRow25()">Notas de Vigencia</a></div>
<table id="Table25" class="caja_vja_v"></table>
<p>2. El {empleador} tiene que dar a conocer la fecha.</p>
<p><B><A name="179">ART&Iacute;CULO 179. <span class="i_aj">REMUNERACI&Oacute;N EN D&Iacute;AS DE DESCANSO.</span></A> </B>&lt;Art&iacute;culo modificado por el art&iacute;culo 14 de la Ley 2466 de 2025.&gt; Texto del 179.</p>
<p><B><A name="4">ART&Iacute;CULO 4o. <span class="i_aj">EMPLEADOS P&Uacute;BLICOS.</span></A></B> Texto del 4.</p>
<p><a class="bookmarkaj" name="167A">ART&Iacute;CULO. L&Iacute;MITE DEL TRABAJO SUPLEMENTARIO.</A> &lt;167A&gt; En ning&uacute;n caso las horas extras podr&aacute;n exceder de dos horas diarias.</p>
<p><a class="bookmarkaj" name="438">ARTICULOS 438. INICIACION DE LABORES.</A> &lt;Art&iacute;culo derogado por el art&iacute;culo 116 de la Ley 50 de 1990.&gt; </p>
`;

describe("extraerArticulos", () => {
  const articulos = extraerArticulos(HTML, "http://ejemplo/pr006.html");
  const por = (n: string) => articulos.find((a) => a.numero === n)!;

  it("encuentra todos los artículos, con y sin la clase bookmarkaj", () => {
    expect(articulos.map((a) => a.numero)).toEqual(["186", "179", "4", "167-A", "438"]);
  });

  it("toma el número del enlace cuando el encabezado no lo trae (name=\"167A\")", () => {
    expect(por("167-A")).toMatchObject({
      titulo: "LÍMITE DEL TRABAJO SUPLEMENTARIO",
      texto: "En ningún caso las horas extras podrán exceder de dos horas diarias.",
    });
  });

  it("junta los párrafos del artículo, uno por línea, sin las notas ni las llaves", () => {
    expect(por("186").texto).toBe(
      "1. Los trabajadores que hubieren prestado sus servicios durante un año tienen derecho a quince (15) días.\n" +
        "2. El empleador tiene que dar a conocer la fecha.",
    );
  });

  it("no mete el artículo siguiente dentro del anterior", () => {
    expect(por("186").texto).not.toContain("179");
  });

  it("guarda el capítulo como sección y arma la URL", () => {
    expect(por("186").seccion).toBe("CAPITULO IV. VACACIONES ANUALES REMUNERADAS.");
    expect(por("186").url).toBe("http://ejemplo/pr006.html#186");
  });

  it("separa título y texto aunque el enlace del Senado se cierre tarde", () => {
    expect(por("179").titulo).toBe("REMUNERACIÓN EN DÍAS DE DESCANSO");
    expect(por("179").texto).toContain("Ley 2466 de 2025");
  });

  it("marca los derogados", () => {
    expect(por("438").derogado).toBe(true);
    expect(por("186").derogado).toBe(false);
  });
});

describe("leerEncabezado", () => {
  it("entiende ordinales, plurales y números con letra", () => {
    expect(leerEncabezado("ARTÍCULO 1o. OBJETO.")).toMatchObject({ numero: "1", titulo: "OBJETO" });
    expect(leerEncabezado("ARTICULOS 438. INICIACION DE LABORES.")).toMatchObject({ numero: "438" });
    expect(leerEncabezado("ARTICULO <185-A>. LABORES AGROPECUARIAS.")).toMatchObject({
      numero: "185-A",
      titulo: "LABORES AGROPECUARIAS",
    });
  });

  it("devuelve null si no es un artículo", () => {
    expect(leerEncabezado("CAPITULO IV.")).toBeNull();
  });
});

describe("limpiar y pareceDerogado", () => {
  it("limpia llaves y espacios", () => {
    expect(limpiar("  El {empleador}   debe ")).toBe("El empleador debe");
  });

  it("solo marca derogado cuando el texto lo dice al inicio o es solo la nota", () => {
    expect(pareceDerogado("<Artículo derogado por el artículo 116 de la Ley 50 de 1990.>")).toBe(true);
    expect(pareceDerogado("1. El numeral 3 fue derogado por la ley X, el resto sigue vigente.")).toBe(false);
  });
});
