// Genera la maqueta visual del informe (pagina.html) y su póster (poster.html)
// a partir de results/. Las celdas sin datos salen como «pendiente»: nada se inventa.
// Uso: node docs/diseno-informe/generar.mjs
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const resultados = join(aqui, '..', '..', 'results');

const BRAZOS = [
  { id: 'A', nombre: 'Adaptado a pi', detalle: 'GGUF Q8, llama.cpp', color: '#7B3FC4', series: ['resuelve-pi-adapted-22', 'resuelve-pi-adapted-golf'],
    tag: 'qwen3.8-pi-adapted:q8_0', formato: 'GGUF', motor: 'llama.cpp (Ollama)', cuant: 'Q8_0, 8 bits', disco: '28,6 GB', muestreo: 'temperature 0.8, top_p 1', origen: 'harness-hub/Qwen3.8-27B-pi-adapted-GGUF (Hugging Face), importado tal cual', modelfile: null, exp: ['resuelve-pi-adapted-22', 'resuelve-pi-adapted-golf'] },
  { id: 'B', nombre: 'Original', detalle: 'GGUF Q8, llama.cpp', color: '#009C8A', series: ['resuelve-base-q8-22', 'resuelve-base-q8-golf'],
    tag: 'qwen3.8-base:q8_0', formato: 'GGUF', motor: 'llama.cpp (Ollama)', cuant: 'Q8_0, 8 bits', disco: '28,6 GB', muestreo: 'temperature 0.8, top_p 1', origen: 'Qwen3.8-27B-Q8_0.gguf, importado con Modelfile', modelfile: 'Modelfile.original-q8', exp: ['resuelve-base-q8-22', 'resuelve-base-q8-golf'] },
  { id: 'D', nombre: 'Original en 4 bits', detalle: 'GGUF Q4_K_M, llama.cpp', color: '#2F6FDE', series: ['resuelve-gguf-q4km-22', 'resuelve-gguf-q4km-golf'],
    tag: 'qwen3.8-gguf-q4km:27b', formato: 'GGUF', motor: 'llama.cpp (Ollama)', cuant: 'Q4_K_M, unos 4 bits', disco: '19,4 GB', muestreo: 'temperature 0.8, top_p 1, top_k 20, min_p 0, presence_penalty 0, repeat_penalty 1', origen: 'Qwen3.8-27B-Q4_K_M.gguf, importado con Modelfile', modelfile: 'Modelfile.original-q4km', exp: ['resuelve-gguf-q4km-22', 'resuelve-gguf-q4km-golf'] },
  { id: 'C', nombre: 'Original en MLX', detalle: 'nvfp4, MLX', color: '#C26E00', series: ['resuelve-mlx262-22', 'resuelve-mlx262-golf'],
    tag: 'qwen3.8-mlx-262k:27b', formato: 'MLX', motor: 'MLX (Ollama)', cuant: 'nvfp4, 4 bits', disco: '18 GB', muestreo: 'temperature 0.8, top_p 1, top_k 20, min_p 0, presence_penalty 0, repeat_penalty 1', origen: 'qwen3.8:27b-mlx de Ollama, con contexto 262144', modelfile: 'Modelfile.original-mlx', exp: ['resuelve-mlx262-22', 'resuelve-mlx262-golf'] },
];
const TAREAS = Array.from({ length: 32 }, (_, i) => String(i + 1).padStart(2, '0'));

function leer(serie, tarea) {
  const base = join(resultados, serie, 'runs', 'codegolf-js', tarea);
  if (!existsSync(base)) return [];
  return readdirSync(base).filter((d) => /^r\d+$/.test(d)).sort((a, b) => a.slice(1) - b.slice(1)).flatMap((r) => {
    const f = join(base, r, 'bare', 'record.json');
    if (!existsSync(f)) return [];
    const j = JSON.parse(readFileSync(f, 'utf8'));
    return [{ tin: j.metrics?.tokensOut ?? 0, ms: j.metrics?.modelMs ?? 0, rep: r, pasa: !!j.finalPass, fin: j.end, min: Math.round(j.wallMs / 60000), wall: j.wallMs ?? 0, bytes: j.bestBytes ?? null }];
  });
}
for (const b of BRAZOS) {
  b.runs = {};
  for (const t of TAREAS) b.runs[t] = BRAZOS_LEER(b, t);
  b.primera = TAREAS.map((t) => b.runs[t][0] ?? null);
  b.hechas = b.primera.filter(Boolean).length;
  b.ok = b.primera.filter((x) => x?.pasa).length;
}
function BRAZOS_LEER(b, t) { return b.series.flatMap((s) => leer(s, t)); }

for (const b of BRAZOS) {
  const todas = TAREAS.flatMap((t) => b.runs[t]);
  const ms = todas.reduce((a, r) => a + r.ms, 0), tk = todas.reduce((a, r) => a + r.tin, 0);
  b.tps = ms ? Math.round((tk / ms) * 1000 * 10) / 10 : null;
}
const CATALOGO = TAREAS.map((t) => {
  const d = join(aqui, '..', '..', 'data', 'suites', 'codegolf-js', 'tasks', t);
  const nombre = JSON.parse(readFileSync(join(d, 'task.json'), 'utf8')).name;
  const casos = readFileSync(join(d, 'tests.jsonl'), 'utf8').split('\n').filter(Boolean).length;
  return { t, nombre, casos };
});
const wilson = (k, n) => {
  const z = 1.96, p = k / n, d = 1 + z * z / n;
  const c = (p + z * z / (2 * n)) / d, m = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d;
  return [Math.max(0, c - m), Math.min(1, c + m)];
};
const binom = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return r; };
const pExacto = (b, c) => { const n = b + c; if (!n) return 1; const m = Math.min(b, c); let s = 0; for (let k = 0; k <= m; k++) s += binom(n, k); return Math.min(1, 2 * s / 2 ** n); };

const por = Object.fromEntries(BRAZOS.map((b) => [b.id, b]));
function par(x, y) {
  const A = por[x], B = por[y];
  if (A.hechas < 32 || B.hechas < 32) return { listo: false, hechasA: A.hechas, hechasB: B.hechas };
  let soloA = 0, soloB = 0;
  TAREAS.forEach((_, i) => { const a = A.primera[i].pasa, b = B.primera[i].pasa; if (a && !b) soloA++; if (b && !a) soloB++; });
  return { listo: true, soloA, soloB, p: pExacto(soloA, soloB) };
}
const PARES = [
  { titulo: 'Adaptación', pregunta: 'Mismo modelo, motor y bits; cambia el adaptador.', x: 'A', y: 'B' },
  { titulo: 'Cuantización', pregunta: 'Mismo modelo y motor; de 8 a 4 bits.', x: 'B', y: 'D' },
  { titulo: 'Motor y formato', pregunta: 'A 4 bits; cambian motor y tipo de cuantización.', x: 'D', y: 'C' },
].map((p) => ({ ...p, ...par(p.x, p.y) }));

// --- Tiempos: lo más claro del informe -------------------------------------------
const mediana = (v) => { const o = [...v].sort((a, b) => a - b); return o.length % 2 ? o[o.length >> 1] : (o[o.length / 2 - 1] + o[o.length / 2]) / 2; };
const coma = (n, d = 1) => n.toFixed(d).replace('.', ',');
const TIEMPOS = (() => {
  const por = Object.fromEntries(BRAZOS.map((b) => [b.id, { b, completo: b.hechas === 32, h: b.primera.reduce((a, r) => a + (r?.wall ?? 0), 0) / 3.6e6, med: mediana(b.primera.map((r) => (r?.wall ?? 0) / 6e4)) }]));
  const contra = (x, y) => { // más rápido x que y, tarea a tarea
    let rapido = 0, lento = 0;
    const cocientes = [];
    TAREAS.forEach((_, i) => { const a = por[x].b.primera[i]?.wall, c = por[y].b.primera[i]?.wall; if (a < c) rapido++; else if (a > c) lento++; cocientes.push(a / c); });
    return { rapido, lento, p: pExacto(rapido, lento), veces: 1 / mediana(cocientes) };
  };
  return { por, AB: contra('A', 'B'), CB: contra('C', 'B'), DB: contra('D', 'B') };
})();
function tiempos() {
  if (!Object.values(TIEMPOS.por).every((x) => x.completo)) return '<p class="ver pend">Tiempos: faltan ejecuciones.</p>';
  const filas = Object.values(TIEMPOS.por).sort((a, b) => a.h - b.h);
  const max = Math.max(...filas.map((f) => f.h));
  const pv = (p) => (p < 0.001 ? 'p &lt; 0,001' : `p = ${coma(p, 2)}`);
  const { AB, CB, DB } = TIEMPOS;
  return `<div class="tiempos"><p class="gran">Las 32 tareas, de <strong>${coma(TIEMPOS.por.B.h)} h</strong> a <strong>${coma(TIEMPOS.por.A.h)} h</strong>.</p>
  ${filas.map((f) => `<div class="tf" style="--k:${f.b.color}"><span class="tn"><b class="disco">${f.b.id}</b>${esc(f.b.nombre)}<small>${esc(f.b.detalle)}</small></span><span class="tb"><i style="width:${(f.h / max * 100).toFixed(1)}%"></i></span><span class="tv"><strong>${coma(f.h)} h</strong><small>mediana ${coma(f.med)} min por tarea</small></span></div>`).join('')}
  <p class="ver"><strong>En una tarea típica, el adaptado es ${coma(AB.veces)} veces más rápido que el original</strong> (más rápido en ${AB.rapido} de 32 tareas, ${pv(AB.p)}) y <strong>MLX, ${coma(CB.veces)}</strong> (${CB.rapido} de 32, ${pv(CB.p)}). La Q4_K_M no acelera: ${DB.rapido} de 32, ${pv(DB.p)}. La rapidez no viene de los bits.</p>
  <p class="lg">Tiempo de reloj de cada ejecución, de principio a fin, incluidas las herramientas del agente. Primera repetición de cada tarea. Los cortes por el límite de 90 min cuentan como 90.</p></div>`;
}

const ORIGEN = 'https://bjin.github.io/go-codegolf-benchmark/';
const num = (n, t) => `<div class="cabsec"><p class="n">${n}</p><h2>${t}</h2></div>`;
const hoy = new Date().toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// --- Componentes ---------------------------------------------------------
function tira() {
  const filas = BRAZOS.map((b) => {
    const celdas = TAREAS.map((t, i) => {
      const r = b.primera[i];
      const clase = !r ? 'pend' : r.pasa ? 'ok' : 'ko';
      const txt = !r ? 'pendiente' : `${r.pasa ? 'pasa' : 'falla'}${r.fin === 'sin_tiempo' ? ', sin tiempo' : ''}, ${r.min} min`;
      return `<i class="c ${clase}" style="--k:${b.color}" title="${esc(`${b.nombre}, tarea ${t}: ${txt}`)}"></i>`;
    }).join('');
    return `<div class="fila" style="--k:${b.color}">
      <div class="et"><b class="disco">${b.id}</b><span><strong>${esc(b.nombre)}</strong><small>${esc(b.detalle)}</small></span></div>
      <div class="celdas">${celdas}</div>
      <div class="tot">${b.hechas ? `<strong>${b.ok}</strong><small>de ${b.hechas}${b.hechas < 32 ? ' hechas' : ''}</small>` : '<small>pendiente</small>'}</div>
    </div>`;
  }).join('');
  const nums = TAREAS.map((t) => `<span><a href="#t${t}">${t}</a></span>`).join('');
  return `<div class="tira"><div class="fila reglas"><div class="et"></div><div class="celdas nums">${nums}</div><div class="tot"></div></div>${filas}</div>`;
}

function mancuerna(p) {
  const A = por[p.x], B = por[p.y];
  const pista = (b) => {
    if (b.hechas < 32) return `<div class="pista" style="--k:${b.color}"><span class="n">${b.id}</span><div class="eje"><em class="vacio">${b.hechas} de 32 hechas</em></div></div>`;
    const [lo, hi] = wilson(b.ok, 32);
    return `<div class="pista" style="--k:${b.color}"><span class="n">${b.id}</span><div class="eje"><u style="left:${lo * 100}%;width:${(hi - lo) * 100}%"></u><b style="left:${(b.ok / 32) * 100}%"></b><em style="left:${(b.ok / 32) * 100}%">${b.ok}</em></div></div>`;
  };
  const veredicto = p.listo
    ? `<p class="ver">${p.soloA} tareas solo con ${p.x}, ${p.soloB} solo con ${p.y}. ${p.p < 0.05 ? `<strong>Diferencia clara</strong> (p = ${p.p.toFixed(3).replace('.', ',')})` : `<strong>No distinguible</strong> (p = ${p.p.toFixed(2).replace('.', ',')})`}</p>`
    : `<p class="ver pend">Se decide cuando ${p.x} y ${p.y} tengan las 32 tareas.</p>`;
  return `<section class="par"><h3>${esc(p.titulo)}</h3><p class="preg">${esc(p.pregunta)}</p>${pista(A)}${pista(B)}<div class="escala"><span>0</span><span>16</span><span>32</span></div>${veredicto}</section>`;
}

function tarea22() {
  const filas = BRAZOS.map((b) => {
    const rs = b.runs['22'];
    const c = [0, 1, 2].map((i) => {
      const r = rs[i];
      if (!r) return `<i class="c pend" title="sin ejecutar"></i>`;
      return `<i class="c ${r.pasa ? 'ok' : 'ko'}" style="--k:${b.color}" title="${esc(`repetición ${i + 1}: ${r.pasa ? 'pasa' : 'falla'}, ${r.min} min${r.fin === 'sin_tiempo' ? ', sin tiempo' : ''}`)}"></i>`;
    }).join('');
    const mins = rs.map((r) => `${r.min} min${r.fin === 'sin_tiempo' ? ' (sin tiempo)' : ''}`).join(', ');
    return `<div class="f22" style="--k:${b.color}"><b class="disco">${b.id}</b><div class="tres">${c}</div><small>${mins || 'sin datos'}</small></div>`;
  }).join('');
  return `<section class="t22"><h3>La tarea 22: Hexadecimal 7-Segment Display</h3><p class="preg"><a href="${ORIGEN}#problems/22">Enunciado original</a>. La que separó a los modelos en las pruebas a mano. Tres repeticiones donde las hay; en los brazos de 4 bits, una.</p>${filas}</section>`;
}

function autores() {
  const barra = (t, a, b) => `<div class="au"><span>${t}</span><div class="bb"><i style="width:${a}%" class="g"></i><em>${String(a).replace('.', ',')} %</em></div><div class="bb"><i style="width:${b}%" class="n"></i><em>${String(b).replace('.', ',')} %</em></div></div>`;
  return `<section class="autores"><h3>Lo que miden los autores del LoRA</h3><p class="preg">Tareas de agente largas, BF16, razonamiento desactivado, un intento. No es lo que mido aquí.</p>
    ${barra('Terminal-Bench 2.1', 39.5, 55.8)}${barra('SWE-bench Pro, casos difíciles', 39.2, 64.7)}
    <p class="lg"><i class="g"></i> original <i class="n"></i> adaptado</p></section>`;
}

function seccionPruebas() {
  const filas = CATALOGO.map(({ t, nombre, casos }, i) => {
    const cel = BRAZOS.map((b) => { const r = b.primera[i]; return `<td><i class="c ${!r ? 'pend' : r.pasa ? 'ok' : 'ko'}" style="--k:${b.color}" title="${esc(`${b.nombre}: ${!r ? 'pendiente' : r.pasa ? 'pasa' : 'falla'}`)}"></i></td>`; }).join('');
    return `<tr id="t${t}"><td class="num">${t}</td><td><a href="${ORIGEN}#problems/${t}">${esc(nombre)}</a></td><td class="num"><a href="${ORIGEN}tests/${t}.jsonl" title="descargar los casos de prueba">${casos}</a></td><td class="ruta"><code>tasks/${t}</code></td>${cel}</tr>`;
  }).join('');
  return `<section class="sec" id="pruebas">${num("05","Las 32 pruebas")}
  <p class="preg">Cada prueba es un problema de programación de la <a href="https://bjin.github.io/go-codegolf-benchmark/#problems">lista original de Go code golf benchmark</a>, que se pide resolver en JavaScript. Cada título enlaza con el enunciado completo en esa lista (entrada <code>#problems/NN</code>), y cada número de casos con su archivo de pruebas. Aquí no se copian los enunciados. El modelo nunca ve los casos de prueba: el programa se comprueba al terminar contra ellos.</p>
  <p class="lg">${BRAZOS.map((b) => `<strong style="color:${b.color}">${b.id}</strong> ${esc(b.nombre)} (${esc(b.detalle)})`).join(' · ')}</p>
  <div class="tabla"><table class="pruebas"><thead><tr><th>Nº</th><th>Problema (enunciado en la lista original)</th><th>Casos</th><th>En el banco</th>${BRAZOS.map((b) => `<th style="color:${b.color}" title="${esc(`${b.id}: ${b.nombre} (${b.detalle})`)}"><abbr title="${esc(`${b.id}: ${b.nombre} (${b.detalle})`)}">${b.id}</abbr></th>`).join('')}</tr></thead><tbody>${filas}</tbody></table></div>
  <p class="lg">Casos: pruebas ocultas contra las que se corrige cada tarea, ${CATALOGO.reduce((a, c) => a + c.casos, 0)} en total. Una tarea pasa solo si pasa todos sus casos. Resultado de la primera repetición. «En el banco» es la carpeta bajo <code>data/suites/codegolf-js/</code> donde está la copia local de cada problema.</p></section>`;
}
function seccionFormatos() {
  const tarjetas = BRAZOS.map((b) => `<article class="fmt" style="--k:${b.color}"><header><b class="disco">${b.id}</b><strong>${esc(b.nombre)}</strong></header>
    <dl><dt>Formato</dt><dd>${b.formato}</dd><dt>Motor</dt><dd>${esc(b.motor)}</dd><dt>Cuantización</dt><dd>${esc(b.cuant)}</dd><dt>En disco</dt><dd>${b.disco}</dd><dt>Generación</dt><dd>${b.tps ? String(b.tps).replace('.', ',') + ' tokens/s (media de lo medido)' : 'pendiente'}</dd><dt>Muestreo</dt><dd>${esc(b.muestreo)}</dd><dt>Etiqueta</dt><dd><code>${esc(b.tag)}</code></dd></dl></article>`).join('');
  return `<section class="sec" id="formatos">${num("06","GGUF y MLX por dentro")}
  <p class="preg">Dos formas de empaquetar los mismos pesos. <strong>GGUF</strong> es el formato de llama.cpp: un solo archivo con la cuantización elegida (Q8_0 y Q4_K_M aquí). <strong>MLX</strong> es el formato de Apple, que corre solo en chips Apple con la memoria unificada; aquí va cuantizado en nvfp4, de 4 bits. Ollama ejecuta los dos.</p>
  <div class="fmts">${tarjetas}</div>
  <ul class="notas"><li><strong>El muestreo no es idéntico.</strong> A y B usan <code>top_p 1</code> sin <code>top_k</code>; C y D añaden <code>top_k 20</code> y <code>min_p 0</code>. Los cuatro comparten temperatura 0,8. Cualquier diferencia entre {A, B} y {C, D} puede venir del muestreo además del formato.</li><li><strong>MLX frente a GGUF no queda aislado.</strong> Ollama no importa el GGUF nvfp4, así que el brazo de 4 bits en GGUF es Q4_K_M: mismo ancho, distinto tipo de cuantización.</li><li><strong>La memoria cuenta.</strong> Con contexto 262144 el original Q8 ocupa 46 GB en la memoria de 64 GB; los de 4 bits dejan más margen.</li></ul></section>`;
}
function seccionPlataforma() {
  return `${num("07","Plataforma y código")}<div class="plat">
  <dl><dt>Máquina</dt><dd>Apple M1 Ultra, 64 GB de memoria unificada, macOS (Darwin 25.6)</dd><dt>Servidor de modelos</dt><dd>Ollama 0.40.21 con llama.cpp; contexto 262144, <code>-np 1</code>, <code>--flash-attn auto</code>, <code>-b 512</code></dd><dt>Arnés</dt><dd>pi 1.7.0, preset <code>bare</code>, razonamiento <code>medium</code></dd><dt>Banco</dt><dd>pi-here-bench, commit <code>e3a1e99</code>, Node 24.18.0</dd></dl>
  <dl><dt>Límites</dt><dd>5400 s por ejecución (tarea 22 incluida); 600 s por comando</dd><dt>Enunciado</dt><dd>«resuelve»: pide un programa correcto, no corto; sin respuesta automática</dd><dt>Una máquina</dt><dd>Sin repetir en otro equipo ni en Linux o NVIDIA; MLX solo existe en Apple</dd></dl></div>`;
}
function seccionCodigo() {
  const exp = BRAZOS.map((b) => `<tr><td><b class="disco" style="--k:${b.color}">${b.id}</b></td><td><code>${b.exp.map((e) => `experiments/${e}.json`).join('<br>')}</code></td><td>${b.modelfile ? `<code>docs/diseno-informe/modelfiles/${b.modelfile}</code>` : 'ninguno: modelo importado tal cual'}</td></tr>`).join('');
  return `<div class="sub-sec" id="codigo"><h3 class="sub">Código y cómo repetirlo</h3>
  <p class="preg">Todo está en <a href="https://github.com/fedeblock/pi-here-bench">github.com/fedeblock/pi-here-bench</a>. Los experimentos y los Modelfile de esta serie se añaden al repositorio al publicar.</p>
  <div class="tabla"><table class="pruebas"><thead><tr><th></th><th>Experimentos</th><th>Cómo se creó el modelo</th></tr></thead><tbody>${exp}</tbody></table></div>
  <pre><code># importar un modelo y lanzar una serie
ollama create qwen3.8-base:q8_0 -f modelfiles/Modelfile.original-q8
node bin/pi-here-bench.mjs run experiments/resuelve-base-q8-golf.json

# comparar las series
node bin/pi-here-bench.mjs compare resuelve-pi-adapted-golf resuelve-base-q8-golf \
  resuelve-gguf-q4km-golf resuelve-mlx262-golf --analyses capacidad,tiempo,tokens,fallos,configuracion</code></pre>
  <ul class="notas"><li><code>data/suites/codegolf-js/tasks/NN/task.json</code> y <code>tests.jsonl</code>: el enunciado y los casos ocultos de cada tarea.</li><li><code>src/codegolf/prompt.mjs</code>: el enunciado «resuelve»; nunca incluye los tests ni soluciones publicadas.</li><li><code>src/codegolf/grade.mjs</code> y <code>harness.js</code>: la corrección contra los casos.</li><li><code>results/&lt;serie&gt;/runs/codegolf-js/NN/rN/bare/</code>: el registro, la corrección y la sesión de cada ejecución.</li><li><code>~/.pi/agent/models.json</code>: cada modelo debe estar registrado en el proveedor <code>ollama</code> con su <code>contextWindow</code>.</li></ul></div>`;
}

const CSS = `
:root{--tinta:#111;--texto:#3D3D3D;--suave:#6B6B6B;--linea:#E3E3E3;--rojo:#E2231A;--amarillo:#FFE36B;--A:#7B3FC4;--B:#009C8A;--D:#2F6FDE;--C:#C26E00;--bodoni:'Bodoni Moda',Didot,'Bodoni 72',serif}
*{box-sizing:border-box;margin:0}
body{background:#fff;color:var(--tinta);font:17px/1.55 'Helvetica Neue',Helvetica,Arial,sans-serif}
a{color:inherit}a:hover{color:var(--rojo)}a:focus-visible{outline:2px solid var(--rojo);outline-offset:3px}
mark{background:linear-gradient(transparent 60%,var(--amarillo) 60%);color:inherit;padding:0 1px}
h1,h2,h3{font-family:var(--bodoni);font-weight:400}
h3{font-size:1.25em;line-height:1.2}
.etq{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--suave)}
.n{font-family:var(--bodoni);font-size:20px;color:var(--rojo)}
.cabsec{display:flex;flex-direction:column;gap:10px;margin-bottom:22px}.cabsec h2{font-size:40px;line-height:1.1}
.preg{color:var(--texto);font-size:.9em;margin:.3em 0 .9em;max-width:42ch}
small{color:var(--suave)}
code{font:.86em ui-monospace,'SF Mono',monospace;background:#F3F3F3;padding:.05em .3em}
.disco{display:inline-grid;place-items:center;width:1.5em;height:1.5em;background:var(--k);color:#fff;font:700 .78em 'Helvetica Neue',sans-serif;flex:none}
.tira{display:grid;gap:.45em;border-top:1px solid var(--tinta);padding-top:.8em}
.fila{display:grid;grid-template-columns:13em 1fr 5em;align-items:center;gap:1em}
.et{display:flex;gap:.7em;align-items:center}.et span{display:grid;line-height:1.2}.et small{font-size:.78em}
.celdas{display:grid;grid-template-columns:repeat(32,1fr);gap:3px}
.c{aspect-ratio:1;display:block}
.c.ok{background:var(--k)}
.c.ko{border:2px solid var(--k);background:#fff;position:relative}
.c.ko::after{content:"";position:absolute;left:25%;right:25%;top:calc(50% - 1px);height:2px;background:var(--k)}
.c.pend{background:repeating-linear-gradient(135deg,#D9D9D9 0 3px,#F4F4F4 3px 6px)}
.nums{font:.62em/1 ui-monospace,'SF Mono',monospace;color:var(--suave)}.nums span{text-align:center}.nums a{color:inherit;text-decoration:none}.nums a:hover{color:var(--rojo);text-decoration:underline}
.tot{text-align:right;line-height:1}.tot strong{font:400 2.4em var(--bodoni)}.tot small{display:block;font-size:.72em}
.leyenda{display:flex;gap:1.4em;flex-wrap:wrap;font-size:.8em;color:var(--suave);align-items:center;margin-top:.9em}
.leyenda .c{width:1.1em;display:inline-block;vertical-align:-.25em;margin-right:.35em;--k:var(--tinta)}
.pares{display:grid;grid-template-columns:repeat(3,1fr);gap:2em}
.par{border-top:1px solid var(--tinta);padding-top:.9em}
.pista{display:grid;grid-template-columns:1.6em 1fr;align-items:center;gap:.5em;margin:.35em 0;color:var(--k)}
.pista .n{font:700 .85em 'Helvetica Neue',sans-serif;color:var(--k)}
.eje{position:relative;height:1.7em;border-bottom:1px solid var(--linea)}
.eje u{position:absolute;top:calc(50% - 3px);height:6px;background:var(--k);opacity:.28}
.eje b{position:absolute;top:calc(50% - 7px);width:14px;height:14px;margin-left:-7px;border-radius:50%;background:var(--k);box-shadow:0 0 0 2px #fff}
.eje em{position:absolute;top:-.2em;margin-left:-.3em;font:700 .8em ui-monospace,monospace;font-style:normal;color:var(--tinta);transform:translateY(-100%);padding-bottom:.1em}
.eje .vacio{position:static;transform:none;font-weight:400;color:var(--suave)}
.escala{display:flex;justify-content:space-between;margin-left:2.1em;font:.65em ui-monospace,monospace;color:var(--suave)}
.ver{margin-top:.7em;font-size:.9em;color:var(--texto)}.ver strong{font-weight:400;background:linear-gradient(transparent 60%,var(--amarillo) 60%)}.ver.pend{color:var(--suave)}
.tiempos .gran{font:400 1.6em/1.2 var(--bodoni);margin:.2em 0 .8em}.tiempos .gran strong{font-weight:400;background:linear-gradient(transparent 62%,var(--amarillo) 62%)}
.tf{display:grid;grid-template-columns:15em 1fr 11em;gap:.9em;align-items:center;margin:.9em 0}.tf .tn{display:flex;align-items:center;gap:.5em;font-weight:700;flex-wrap:wrap}.tf .tn small{font-weight:400;color:var(--suave);flex-basis:100%;margin-left:2em;font-size:.78em}
.tf .tb{display:block;height:26px}.tf .tb i{display:block;height:100%;background:var(--k);border-radius:0 4px 4px 0}.tf .tv strong{font:700 1.15em ui-monospace,monospace}.tf .tv small{display:block;color:var(--suave);font-size:.75em}
@media(max-width:820px){.tf{grid-template-columns:1fr}}
.t22,.autores{border-top:1px solid var(--tinta);padding-top:.9em}
.t22 .f22{display:grid;grid-template-columns:1.8em 6.5em 1fr;gap:.6em;align-items:center;margin:.4em 0}
.tres{display:grid;grid-template-columns:repeat(3,1fr);gap:4px}
.autores .au{margin:.7em 0}.autores .au>span{font-size:.85em}
.bb{display:flex;align-items:center;gap:.5em;margin:.15em 0}.bb i{display:block;height:.9em}
.bb .g{background:#BDBDBD}.bb .n{background:var(--tinta)}.bb em{font:700 .8em ui-monospace,monospace;font-style:normal;color:var(--tinta)}
.lg{font-size:.8em;color:var(--suave)}.lg i{display:inline-block;width:.8em;height:.8em;margin:0 .3em 0 .8em;vertical-align:-.1em}
.lg .g{background:#BDBDBD}.lg .n{background:var(--tinta)}
.sec{border-top:1px solid var(--tinta);padding:32px 0 72px}
.sec>.preg{max-width:62ch;font-size:1em}
.sec a{text-decoration:none;border-bottom:2px solid var(--rojo)}.sec a:hover{color:var(--rojo)}
.tabla{overflow-x:auto;margin:1rem 0;border-top:1px solid var(--linea)}
table.pruebas{border-collapse:collapse;width:100%;font-size:.9em}.pruebas th{font:600 12px 'Helvetica Neue',sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--suave)}.pruebas th,.pruebas td{padding:.4rem .6rem;border-bottom:1px solid var(--linea);text-align:left}
.pruebas td.num{font-family:ui-monospace,monospace;color:var(--suave)}.pruebas td .c{width:1.1em;display:inline-block}.pruebas td.ruta code{background:none;padding:0;color:var(--suave)}.pruebas tr:target{background:#FFF6CC}
.pruebas td a{border-bottom-width:1px}
.fmts{display:grid;grid-template-columns:repeat(4,1fr);gap:1.5rem;margin:1rem 0}
.fmt{border-top:5px solid var(--k);padding-top:.8rem}.fmt header{display:flex;gap:.6em;align-items:center;margin-bottom:.6rem}
.fmt dl,.plat dl{display:grid;grid-template-columns:auto 1fr;gap:.25rem .8rem;font-size:.85em}.fmt dt,.plat dt{color:var(--suave)}.fmt dd,.plat dd{margin:0}
.plat{display:grid;grid-template-columns:1fr 1fr;gap:2rem;border-top:1px solid var(--linea);padding-top:1rem}
.notas{margin:1rem 0 0 1.2rem;max-width:75ch;font-size:.92em;color:var(--texto)}.notas li{margin:.4rem 0}
.sub{margin:2.5rem 0 .3rem;font-size:26px}
pre{white-space:pre-wrap;word-break:break-word;background:var(--tinta);color:#EDEDED;padding:1rem 1.2rem;margin:1rem 0;font-size:.82em;overflow-x:auto}pre code{background:none;padding:0;color:inherit}
.boton{display:inline-flex;align-items:center;min-height:48px;padding:0 22px;background:var(--tinta);color:#fff;font-weight:700;text-decoration:none}.boton:hover{color:#fff;background:var(--rojo)}
`;

const CONDICIONES = 'pi · preset bare · razonamiento medio · contexto 262144 · enunciado «resuelve» · 32 problemas de codegolf-js · una máquina (M1 Ultra, 64 GB)';
const LEYENDA = `<div class="leyenda"><span><i class="c ok"></i>pasa</span><span><i class="c ko"></i>falla</span><span><i class="c pend"></i>pendiente</span><span>Primera repetición de cada tarea. Pasa o falla, no «cerca».</span></div>`;
const FUENTES = `<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Bodoni+Moda:ital,opsz,wght@0,6..96,400;0,6..96,500;1,6..96,400&amp;display=swap" rel="stylesheet">`;
const TITULAR = `¿Qué cambia cuando un modelo se adapta a <span style="font-style:italic">su arnés</span>?`;
const ok = (id) => BRAZOS.find((b) => b.id === id).ok;
const CONCLUSION = `<mark><strong>Lo que sí se distingue es el tiempo.</strong></mark> El adaptado y MLX terminan las 32 tareas en unas ${coma(TIEMPOS.por.A.h, 0)} horas; el original en Q8 necesita ${coma(TIEMPOS.por.B.h)}. En una tarea típica, el adaptado es <mark>${coma(TIEMPOS.AB.veces)} veces más rápido</mark> (más rápido en ${TIEMPOS.AB.rapido} de 32 tareas, p &lt; 0,001) y MLX <mark>${coma(TIEMPOS.CB.veces)} veces</mark> (${TIEMPOS.CB.rapido} de 32, p &lt; 0,001). Entre ellos no se distinguen. La Q4_K_M no acelera nada (${TIEMPOS.DB.rapido} de 32, p = ${coma(TIEMPOS.DB.p, 2)}): la rapidez no viene de los bits. <strong>Por acierto no hay un ganador.</strong> Con 32 problemas y una repetición, la adaptación (${ok('A')} frente a ${ok('B')}), la cuantización a 4 bits (${ok('D')}) y el motor MLX (${ok('C')}) quedan dentro del ruido; la mayor diferencia, Q8 frente a MLX, no llega a ser significativa. Hoy, elegir entre ellos es cuestión de tiempo y de memoria (de 18 a 28,6 GB), no de acierto; para afirmar algo más hace falta una muestra mayor y otras condiciones.`;
const LIM = `Que un modelo sea mejor en general. Son 32 funciones sueltas, una máquina, razonamiento medio y una repetición por tarea; con esa muestra solo se detectan diferencias de unas 6 a 8 tareas. La Q4_K_M no es nvfp4, así que la comparación de motor mezcla motor y tipo de cuantización, y el muestreo no es idéntico entre todas las versiones. Los autores del modelo miden otra cosa y no se contradicen ni se confirman.`;

// --- Póster (A3 vertical, imprimible) ---------------------------------------
const poster = `<!doctype html><html lang="es"><meta charset="utf-8"><title>Póster: adaptación, cuantización y motor</title>${FUENTES}
<style>${CSS}
@page{size:297mm 420mm;margin:0}
body{width:297mm;min-height:420mm;padding:14mm 16mm 12mm;font-size:13px;line-height:1.5;display:flex;flex-direction:column;gap:5mm}
.top{display:flex;justify-content:space-between;align-items:baseline;border-bottom:1px solid var(--tinta);padding-bottom:3mm}
.top a{font-size:19px;font-weight:700;text-decoration:none;letter-spacing:-.01em}
h1{font-size:62px;line-height:1.03;letter-spacing:-.015em;max-width:17em}
.intro{display:grid;grid-template-columns:repeat(12,1fr);gap:0 6mm;margin-top:2mm}
.intro p:first-child{grid-column:1/6;font:italic 400 21px/1.35 var(--bodoni)}.intro p:last-child{grid-column:7/13;font-size:15px;color:var(--texto)}
.bloque{border-top:1px solid var(--tinta);padding-top:2.5mm}.bloque .cabsec{margin-bottom:2.5mm;gap:2px}.bloque .cabsec h2{font-size:26px}
.fila{grid-template-columns:44mm 1fr 24mm}.hero .tira{border-top:0;padding-top:0;gap:1.5mm}.hero .fila{min-height:9mm}
.celdas{gap:1.1mm}.c.ko{border-width:.7mm}.c.ko::after{height:.7mm;top:calc(50% - .35mm)}
.tot strong{font-size:36px}.tot small{display:inline;margin-left:.3em}
.par,.t22,.autores{border-top:1px solid var(--linea)}
.fin{display:grid;grid-template-columns:1fr 1fr;gap:8mm}
.pie{display:grid;grid-template-columns:1.15fr 1fr;gap:10mm;margin-top:auto;border-top:1px solid var(--tinta);padding-top:4mm}
.lim{font-size:12px;color:var(--texto)}.lim strong{color:var(--tinta)}
.invita{background:var(--tinta);color:#fff;padding:5mm 6mm;font-size:13px}.invita h2{font-size:24px;line-height:1.1;margin-bottom:2mm;color:#fff}.invita a{color:#fff}
</style>
<div class="top"><a href="https://fedeblock.github.io">Federico Block</a><span class="etq">Laboratorio, IA local · ${hoy}</span></div>
<header><h1>${TITULAR}</h1>
<div class="intro"><p>Qwen3.8-27B en entorno local, sin llamadas externas.</p><p>Cuatro versiones del mismo modelo, los mismos 32 problemas y una pregunta por cada cambio: la adaptación, la cuantización y el motor.</p></div></header>
<section class="bloque hero">${num('01', 'Cada celda es una tarea')}${tira()}${LEYENDA}</section>
<section class="bloque">${num('02', 'El tiempo')}${tiempos()}</section>
<section class="bloque">${num('03', 'Tres preguntas')}<div class="pares">${PARES.map(mancuerna).join('')}</div></section>
<section class="bloque">${num('04', 'La tarea difícil y lo que miden los autores del LoRA')}<div class="fin">${tarea22()}${autores()}</div></section>
<section class="bloque"><div class="cabsec"><h2>Conclusión</h2></div><p class="lim">${CONCLUSION}</p></section>
<div class="pie"><div class="lim"><strong>Lo que no dice este póster.</strong> ${LIM}<br><br><strong>Los 32 problemas:</strong> enunciados, casos de prueba y soluciones de referencia en bjin.github.io/go-codegolf-benchmark (entradas #problems/01 a #problems/32).<br><br><span class="etq">${CONDICIONES}</span></div>
<div class="invita"><h2>Pruébalo con tus propios modelos y tareas</h2>Si trabajas con datos que no pueden salir de tu máquina, este banco mide si un modelo local resuelve de verdad lo que le pides. Código abierto: github.com/fedeblock/pi-here-bench</div></div>`;

// --- Página del informe (web, en el sistema de la gitpage) ------------------------
const tabla = `<table class="pruebas"><thead><tr><th>Tarea</th>${BRAZOS.map((b) => `<th title="${esc(`${b.id}: ${b.nombre} (${b.detalle})`)}"><abbr title="${esc(`${b.id}: ${b.nombre} (${b.detalle})`)}">${b.id}</abbr></th>`).join('')}</tr></thead><tbody>${TAREAS.map((t, i) => `<tr><td>${t}</td>${BRAZOS.map((b) => `<td>${b.primera[i] ? (b.primera[i].pasa ? 'pasa' : 'falla') : '—'}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const CONTACTO = `<section class="contacto"><h2>Pruébalo con tus propios modelos y tareas.</h2><div><p>Si trabajas con datos que no pueden salir de tu máquina, este banco mide si un modelo local resuelve de verdad lo que le pides. Es de código abierto.</p><a class="boton" href="https://github.com/fedeblock/pi-here-bench">Ver pi-here-bench en GitHub</a></div>
<p class="pie2"><span>Federico Block</span><span>Madrid</span></p></section>`;
const PAGINA_CSS = `header.cab,main{max-width:1200px;margin:0 auto;padding-left:40px;padding-right:40px}
header.cab{padding-top:26px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:12px 32px}
header.cab a.nom{font-size:19px;font-weight:700;text-decoration:none;letter-spacing:-.01em}
.hero0{padding:80px 0 72px;display:flex;flex-direction:column;gap:32px}
.hero0 h1{font-size:76px;line-height:1.05;letter-spacing:-.015em;max-width:15em}
.intro{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));column-gap:24px;row-gap:20px}
.intro p:first-child{grid-column:1/5;font:italic 400 22px/1.35 var(--bodoni)}.intro p:last-child{grid-column:6/13;font-size:19px;color:var(--texto)}
.cuerpo{overflow-x:auto}
.fin{display:grid;grid-template-columns:1fr 1fr;gap:32px}
.lim{max-width:70ch;color:var(--texto);font-size:16px}.lim strong{color:var(--tinta)}
.contacto{border-top:1px solid var(--tinta);padding:40px 0 56px;display:grid;grid-template-columns:repeat(12,minmax(0,1fr));column-gap:24px;row-gap:24px}
.contacto h2{grid-column:1/6;font-size:40px;line-height:1.1}.contacto div{grid-column:6/13;display:flex;flex-direction:column;gap:24px;align-items:flex-start;color:var(--texto);font-size:18px}
.pie2{grid-column:1/-1;margin-top:32px;padding-top:16px;border-top:1px solid var(--linea);display:flex;justify-content:space-between;flex-wrap:wrap;gap:12px;font-size:13px;color:var(--suave)}
details{margin:1.5rem 0}summary{cursor:pointer;color:var(--suave)}
@media(max-width:1000px){.fmts{grid-template-columns:repeat(2,1fr)}}
@media(max-width:820px){header.cab,main{padding-left:20px;padding-right:20px}.hero0 h1{font-size:44px}.cabsec h2,.contacto h2{font-size:32px}.pares,.fin,.plat{grid-template-columns:1fr}.intro p:first-child,.intro p:last-child,.contacto h2,.contacto div{grid-column:1/-1}.cuerpo .tira{min-width:720px}.fila{grid-template-columns:9em 1fr 3.5em}}
@media(max-width:620px){.fmts{grid-template-columns:1fr}}
`;
const pagina = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Qué cambia cuando un modelo se adapta a su arnés</title>${FUENTES}
<style>${CSS}
${PAGINA_CSS}</style>
<header class="cab"><a class="nom" href="https://fedeblock.github.io">Federico Block</a><span class="etq">Laboratorio, IA local</span></header>
<main>
<section class="hero0"><p class="etq">pi-here-bench · ${hoy}</p><h1>${TITULAR}</h1>
<div class="intro"><p>Qwen3.8-27B en entorno local, sin llamadas externas.</p><p>Cuatro versiones del mismo modelo, los mismos 32 problemas y una pregunta por cada cambio: la adaptación, la cuantización y el motor. Con una muestra de 32 problemas, lo que no se distingue se dice así.</p></div></section>
<section class="sec">${num('01', 'Cada celda es una tarea')}<div class="cuerpo">${tira()}</div>${LEYENDA}<p class="preg" style="margin-top:.8em">Pasa el ratón sobre una celda para ver su resultado y el tiempo. Cada número enlaza con su problema más abajo.</p></section>
<section class="sec">${num('02', 'El tiempo')}${tiempos()}</section>
<section class="sec">${num('03', 'Tres preguntas')}<div class="pares">${PARES.map(mancuerna).join('')}</div></section>
<section class="sec">${num('04', 'La tarea difícil y lo que miden los autores del LoRA')}<div class="fin">${tarea22()}${autores()}</div></section>
<section class="sec"><div class="cabsec"><h2>Conclusión</h2></div><p class="lim">${CONCLUSION}</p></section>
${seccionPruebas()}${seccionFormatos()}
<section class="sec" id="plataforma">${seccionPlataforma()}${seccionCodigo()}</section>
<section class="sec"><div class="cabsec"><h2>Lo que no dice este informe</h2></div><p class="lim">${LIM} <span class="etq" style="display:block;margin-top:1em">${CONDICIONES}</span></p><details><summary>Ver los datos como tabla</summary><div class="tabla">${tabla}</div></details></section>
${CONTACTO}
</main></html>`;


// --- Nota corta (el texto de docs/nota-gitpage-modelo-adaptado.md, con el mismo diseño y las gráficas) ---
const md = readFileSync(join(aqui, '..', 'nota-gitpage-modelo-adaptado.md'), 'utf8').split('## Texto propuesto (es)')[1].split('\n');
const en = (t) => esc(t).replace(/==([^=]+)==/g, '<mark>$1</mark>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
const campo = (nombre) => (md.find((l) => l.startsWith(`**${nombre}:**`)) ?? '').replace(`**${nombre}:**`, '').trim();
const secciones = []; // [{titulo, html}]
let actual = null, abierta = false, filas = [];
const cierraLista = () => { if (abierta) { actual.html += '</ul>'; abierta = false; } };
const cierraTabla = () => {
  if (!filas.length) return;
  const f = filas.filter((r) => !/^\|[\s|-]+\|$/.test(r)).map((r) => r.slice(1, -1).split('|').map((c) => c.trim()));
  actual.html += `<div class="tabla"><table class="pruebas">${f.map((r, i) => `<tr>${r.map((c) => `<${i ? 'td' : 'th'}>${en(c)}</${i ? 'td' : 'th'}>`).join('')}</tr>`).join('')}</table></div>`;
  filas = [];
};
for (const linea of md) {
  if (/^\*\*(Título|Entradilla|En breve):\*\*/.test(linea)) continue;
  const cab = /^\*\*([^*]+?)\*\*:?\s*(.*)$/.exec(linea);
  if (cab && (!cab[2] || cab[1].endsWith(':') || /^(Lo que mido yo|Cómo repetirlo)$/.test(cab[1]))) {
    cierraLista(); cierraTabla();
    actual = { titulo: cab[1].replace(/:$/, ''), html: cab[2] ? `<p class="preg">${en(cab[2][0].toUpperCase() + cab[2].slice(1))}</p>` : '' };
    secciones.push(actual);
    continue;
  }
  if (!actual) continue;
  if (linea.startsWith('|')) { cierraLista(); filas.push(linea); continue; }
  cierraTabla();
  if (linea.startsWith('- ')) { if (!abierta) { actual.html += '<ul class="notas">'; abierta = true; } actual.html += `<li>${en(linea.slice(2))}</li>`; }
  else if (linea.trim()) { cierraLista(); actual.html += `<p class="preg">${en(linea)}</p>`; }
}
cierraLista(); cierraTabla();
const lugar = (titulo) => (titulo.startsWith('Lo que mido yo') ? `<div class="cuerpo" style="margin-top:1.5rem">${tira().replaceAll('href="#t', 'href="informe-comparativo.html#t')}</div>${LEYENDA}` : titulo.startsWith('Lo que se ve') ? `<div class="pares" style="margin-top:1.5rem">${PARES.map(mancuerna).join('')}</div>` : '');
const notaHtml = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(campo('Título'))}</title>${FUENTES}
<style>${CSS}
${PAGINA_CSS}
.sec .notas{max-width:75ch}.sec .preg{max-width:75ch}
</style>
<header class="cab"><a class="nom" href="https://fedeblock.github.io">Federico Block</a><span class="etq">Laboratorio, IA local</span></header>
<main>
<section class="hero0"><p class="etq">pi-here-bench · ${hoy}</p><h1>${esc(campo('Título'))}</h1>
<div class="intro"><p>${en(campo('Entradilla').split('. ')[0] + '.')}</p><p>${en(campo('Entradilla').split('. ').slice(1).join('. '))}</p></div></section>
<section class="sec"><p class="etq" style="margin-bottom:1rem">En breve</p><p class="preg" style="font-size:20px;line-height:1.5;max-width:60ch;color:var(--tinta)">${en(campo('En breve'))}</p></section>
<section class="sec">${tiempos()}</section>
${secciones.map((x) => `<section class="sec"><div class="cabsec"><h2>${esc(x.titulo)}</h2></div>${x.html}${lugar(x.titulo)}</section>`).join('\n')}
<section class="sec"><p class="preg"><a href="informe-comparativo.html">Ver el informe completo, con las 32 tareas, los formatos y la plataforma</a>.</p></section>
${CONTACTO}
</main></html>`;
writeFileSync(join(aqui, 'nota.html'), notaHtml);
writeFileSync(join(aqui, 'index.html'), `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Informe: borradores</title>${FUENTES}<style>${CSS}main{max-width:44rem;margin:4rem auto;padding:0 1.5rem}li{margin:.8rem 0}</style><main><p class="etq">Vista previa local</p><h1 style="font-size:44px;margin:.4em 0 .6em">Qwen3.8 frente a sí mismo</h1><ul><li><a href="nota.html">La nota</a>: el texto corto, con las gráficas.</li><li><a href="pagina.html">La página del informe</a>: las cuatro series, las 32 tareas y la plataforma.</li><li><a href="poster.html">El póster</a>: una sola hoja A3 para imprimir.</li></ul></main></html>`);
writeFileSync(join(aqui, 'poster.html'), poster);
writeFileSync(join(aqui, 'pagina.html'), pagina);
console.log(BRAZOS.map((b) => `${b.id}: ${b.ok}/${b.hechas}`).join('  '));
