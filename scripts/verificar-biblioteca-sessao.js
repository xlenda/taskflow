// Portao de copy da biblioteca gravada da sessao (constants/sessionLibrary.js, lote 1 da spec 9): contagem e teto de
// cada segmento, pt e en, soma por idioma <= 6.150 (x 12 combinacoes = 73.800 caracteres de ElevenLabs; as pausas
// contam), ids de arquivo, aberturas distintas, frases proibidas e pausas validas.
// Uso: node scripts/verificar-biblioteca-sessao.js
const fs = require('fs');
const Module = require('module');
const path = require('path');
const { isDeepStrictEqual } = require('util');
const { transformSync } = require('@babel/core');

const root = path.join(__dirname, '..');

// Babel nos arquivos do projeto (ESM).
function load(relative) {
  const originalJs = Module._extensions['.js'];
  Module._extensions['.js'] = (loaded, filename) => {
    if (!filename.startsWith(root) || filename.includes(`${path.sep}node_modules${path.sep}`)) {
      originalJs(loaded, filename);
      return;
    }
    const code = transformSync(fs.readFileSync(filename, 'utf8').replace(/\r\n/g, '\n'), {
      filename,
      presets: ['babel-preset-expo'],
      sourceType: 'module',
    }).code;
    loaded._compile(code, filename);
  };
  try {
    return require(path.join(root, relative));
  } finally {
    Module._extensions['.js'] = originalJs;
  }
}

// Fixos aqui de proposito: subir um teto muda a conta paga da gravacao (spec 9), entao muda nos dois lugares.
const LIMITS = { abertura: 600, viagem: 850, encerramento: 300, respiro: 250, ponte_cena: 70, ponte_afirmacoes: 70, repita: 40 };
const COUNTS = { abertura: 3, viagem: 3, encerramento: 3, respiro: 2, ponte_cena: 2, ponte_afirmacoes: 2, repita: 3 };
const MAX_PER_COMBO = 6150;
const LANGS = ['pt', 'en'];
const FORBIDDEN =
  /\bcur[ae]r?\b|doença|emagre|garantid|guarantee|\bheal|R\$|US\$|\$\d|universo (vai|te)|já é (seu|sua)|está a caminho|on its way|will come true|registr(e|ar) (o )?(seu )?dia|silêncio por um minuto/i;
// pedido do dono: nada de cliche de autoajuda
const CLICHE = /univers[eo]|vibraç|vibration|abundância|abundance|melhor versão|best version|luz interior|inner light|brilhar|\bshine/i;
const BREAK = /<break time="(\d+(?:\.\d+)?)s" \/>/g;

const {
  SESSION_LIBRARY,
  SESSION_LIBRARY_COUNTS,
  SESSION_LIBRARY_LIMITS,
  SESSION_LIBRARY_MAX_CHARS_PER_COMBO,
  libraryClipId,
} = load('constants/sessionLibrary.js');

const problems = [];
const fail = (text) => problems.push(text);

if (!isDeepStrictEqual(SESSION_LIBRARY_LIMITS, LIMITS)) fail(`SESSION_LIBRARY_LIMITS fora do lote 1: ${JSON.stringify(SESSION_LIBRARY_LIMITS)}`);
if (!isDeepStrictEqual(SESSION_LIBRARY_COUNTS, COUNTS)) fail(`SESSION_LIBRARY_COUNTS fora do lote 1: ${JSON.stringify(SESSION_LIBRARY_COUNTS)}`);
if (SESSION_LIBRARY_MAX_CHARS_PER_COMBO !== MAX_PER_COMBO) fail(`SESSION_LIBRARY_MAX_CHARS_PER_COMBO = ${SESSION_LIBRARY_MAX_CHARS_PER_COMBO} (esperado ${MAX_PER_COMBO})`);
if (!isDeepStrictEqual(Object.keys(SESSION_LIBRARY || {}).sort(), Object.keys(COUNTS).sort())) {
  fail(`segmentos da biblioteca: ${Object.keys(SESSION_LIBRARY || {}).join(', ')}`);
}

const firstWords = (text) => (text.replace(BREAK, ' ').toLowerCase().match(/[\p{L}\p{N}'’]+/gu) || []).slice(0, 4).join(' ');
const totals = { pt: 0, en: 0 };
const ids = new Set();
let clipCount = 0;

for (const [segment, count] of Object.entries(COUNTS)) {
  const clips = SESSION_LIBRARY?.[segment];
  if (!Array.isArray(clips) || clips.length !== count) {
    fail(`${segment}: esperava ${count} clipes, achei ${Array.isArray(clips) ? clips.length : 'nenhum'}`);
    continue;
  }
  const openings = { pt: new Map(), en: new Map() };
  clips.forEach((clip, index) => {
    clipCount += 1;
    const id = libraryClipId(segment, index);
    if (!/^[a-z0-9_]+$/.test(id)) fail(`id invalido: ${id}`);
    if (ids.has(id)) fail(`id repetido: ${id}`);
    ids.add(id);
    for (const lang of LANGS) {
      const where = `${id}.${lang}`;
      const text = clip?.[lang];
      if (typeof text !== 'string' || !text.trim()) {
        fail(`${where}: vazio`);
        continue;
      }
      totals[lang] += text.length;
      if (text.length > LIMITS[segment]) fail(`${where}: ${text.length} caracteres (teto ${LIMITS[segment]})`);
      const forbidden = FORBIDDEN.exec(text);
      if (forbidden) fail(`${where}: frase proibida "${forbidden[0]}"`);
      const cliche = CLICHE.exec(text);
      if (cliche) fail(`${where}: cliche "${cliche[0]}"`);
      const breaks = [...text.matchAll(BREAK)];
      if (breaks.length !== (text.match(/<break/g) || []).length) fail(`${where}: <break fora do formato <break time="Xs" />`);
      for (const [tag, seconds] of breaks) {
        if (Number(seconds) < 0.5 || Number(seconds) > 3) fail(`${where}: ${tag} fora de 0.5s a 3.0s`);
      }
      const opening = firstWords(text);
      if (openings[lang].has(opening)) fail(`${where}: comeca igual a ${openings[lang].get(opening)} ("${opening}")`);
      openings[lang].set(opening, where);
    }
  });
}

for (const lang of LANGS) {
  if (totals[lang] > MAX_PER_COMBO) fail(`${lang}: soma ${totals[lang]} caracteres (teto ${MAX_PER_COMBO})`);
}

if (problems.length) {
  console.error(`biblioteca da sessao: ${problems.length} problema(s)`);
  problems.forEach((problem) => console.error(`- ${problem}`));
  process.exit(1);
}
console.log(`biblioteca da sessao: ok (${clipCount} clipes por idioma, pt ${totals.pt} / en ${totals.en} caracteres, teto ${MAX_PER_COMBO})`);
