// Portão da cena viva: o renderizador canvas 2D que EXIBE a Cena-Âncora viva e GRAVA o vídeo compartilhado.
// Uso (cwd = C:\projetos\TaskFlow): node scripts/verificar-cena-viva.js
const assert = require('assert');
const fs = require('fs');
const Module = require('module');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');
const { transformSync } = require('@babel/core');

const root = path.join(__dirname, '..');

function load(relative) {
  const file = path.join(root, relative);
  const code = transformSync(fs.readFileSync(file, 'utf8'), {
    filename: file,
    presets: ['babel-preset-expo'],
    sourceType: 'module',
  }).code;
  const loaded = new Module(file, module);
  loaded.filename = file;
  loaded.paths = Module._nodeModulePaths(path.dirname(file));
  loaded._compile(code, file);
  return loaded.exports;
}

// Canvas falso: o contexto 2D grava cada chamada ({ op, args }) e cada propriedade atribuída ({ op: '=font' }).
// measureText acompanha a fonte atual: 10 px por letra no tamanho base de um quadro de 320 (19 px).
const fontPx = (font) => Number((/(\d+(?:\.\d+)?)px/.exec(font || '') || [0, 19])[1]);
function fakeCanvas(width = 0, height = 0) {
  const calls = [];
  const ctx = new Proxy({}, {
    get(state, prop) {
      if (prop in state) return state[prop];
      if (prop === 'measureText') return (text) => ({ width: (String(text).length * 10 * fontPx(state.font)) / 19 });
      if (prop === 'createImageData') return (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
      // o registro da chamada também serve de gradiente/padrão: guarda as paradas de cor
      return (...args) => {
        const made = { op: prop, args, stops: [], addColorStop: (offset, color) => made.stops.push([offset, color]) };
        calls.push(made);
        return made;
      };
    },
    set(state, prop, value) {
      state[prop] = value;
      calls.push({ op: `=${String(prop)}`, args: [value] });
      return true;
    },
  });
  const tracks = [{ stopped: false, stop() { this.stopped = true; } }];
  return {
    width,
    height,
    calls,
    tracks,
    getContext: (type) => (type === '2d' ? ctx : null),
    captureStream: (fps) => ({ fps, getTracks: () => tracks }),
  };
}

function fakeWindow(extra = {}) {
  const win = {
    made: [],
    frames: [],
    cancelled: [],
    document: {
      createElement(tag) {
        assert.strictEqual(tag, 'canvas');
        const canvas = fakeCanvas();
        win.made.push(canvas);
        return canvas;
      },
    },
    performance: { now: () => 0 },
    requestAnimationFrame(fn) {
      win.frames.push(fn);
      return win.frames.length;
    },
    cancelAnimationFrame(id) {
      win.cancelled.push(id);
    },
  };
  return Object.assign(win, extra);
}

const image = { width: 720, height: 900, naturalWidth: 720, naturalHeight: 900 };
const ops = (calls, op) => calls.filter((call) => call.op === op);
const near = (a, b) => Math.abs(a - b) < 0.5;
// discos pintados: arc cujo próximo traço é fill (o anel do clarão é stroke e não conta como sol)
const discs = (calls) =>
  calls.flatMap((call, i) => {
    if (call.op !== 'arc') return [];
    const paint = calls.slice(i + 1).find((next) => next.op === 'fill' || next.op === 'stroke');
    return paint && paint.op === 'fill' ? [call.args] : [];
  });
const discAt = (calls, x, y, minRadius = 0) =>
  discs(calls).some(([dx, dy, radius]) => near(dx, x) && near(dy, y) && radius >= minRadius);
const lineTo = (calls, x, y) => ops(calls, 'lineTo').some(({ args }) => near(args[0], x) && near(args[1], y));
const words = (calls) => ops(calls, 'fillText').map((call) => call.args[0]);
const count = (list, item) => list.filter((entry) => entry === item).length;
const VEIL = 'rgba(8,16,28,0.62)'; // véu da legenda
const SCRIM = 'rgba(10,20,38,0.5)'; // véu da assinatura sozinha
const hasStop = (style, color) => !!style && (style.stops || []).some(([, stop]) => stop === color);
const usesColor = (calls, color) => calls.some((call) => call.op === '=fillStyle' && hasStop(call.args[0], color));
// véu de legibilidade: entre a imagem e a palavra, um fillRect com gradiente que chega à cor do véu
function veilBefore(calls, word, color = VEIL) {
  const at = calls.findIndex((call) => call.op === 'fillText' && call.args[0] === word);
  let from = at;
  while (from > 0 && !(calls[from].op === 'drawImage' && calls[from].args[0] === image)) from -= 1;
  let style = null;
  for (let i = Math.max(0, from); i < at; i++) {
    if (calls[i].op === '=fillStyle') style = calls[i].args[0];
    if (calls[i].op === 'fillRect' && hasStop(style, color)) return { gradient: style, rect: calls[i].args, at, calls };
  }
  return null;
}

// carrega um módulo do app com Babel trocando dependências por dublês; imports relativos também passam pelo Babel
function loadWith(relative, mocks) {
  const cache = new Map();
  const compile = (file) => {
    if (cache.has(file)) return cache.get(file).exports;
    const code = transformSync(fs.readFileSync(file, 'utf8'), {
      filename: file,
      presets: ['babel-preset-expo'],
      sourceType: 'module',
    }).code;
    const loaded = new Module(file, module);
    loaded.filename = file;
    loaded.paths = Module._nodeModulePaths(path.dirname(file));
    cache.set(file, loaded);
    loaded._compile(code, file);
    return loaded.exports;
  };
  const original = Module._load;
  Module._load = (request, parent, isMain) => {
    if (Object.prototype.hasOwnProperty.call(mocks, request)) return mocks[request];
    if (request.startsWith('.') && !/[\\/]node_modules[\\/]/.test(parent.filename)) {
      return compile(require.resolve(path.resolve(path.dirname(parent.filename), request)));
    }
    return original(request, parent, isMain);
  };
  try {
    return compile(path.join(root, relative));
  } finally {
    Module._load = original;
  }
}

// React de mentira (estado, refs, memo e efeitos na ordem do React) para exercitar a fiação dos componentes sem
// navegador nem aparelho; `hosts` cria a instância de cada elemento com ref (canvas, WebView)
function fakeReact(hosts) {
  let current = null;
  const changed = (prev, next) =>
    !prev || !next || prev.length !== next.length || next.some((value, i) => !Object.is(value, prev[i]));
  const slot = (make) => {
    const i = current.cursor++;
    if (!current.slots[i]) current.slots[i] = make();
    return current.slots[i];
  };
  const React = {
    useState(initial) {
      const instance = current;
      const state = slot(() => ({ value: typeof initial === 'function' ? initial() : initial }));
      state.set =
        state.set ||
        ((next) => {
          const value = typeof next === 'function' ? next(state.value) : next;
          if (Object.is(value, state.value)) return;
          state.value = value;
          instance.dirty = true;
        });
      return [state.value, state.set];
    },
    useRef: (initial) => slot(() => ({ current: initial })),
    useMemo(make, deps) {
      const memo = slot(() => ({}));
      if (!('value' in memo) || changed(memo.deps, deps)) Object.assign(memo, { value: make(), deps });
      return memo.value;
    },
    useCallback: (fn, deps) => React.useMemo(() => fn, deps),
    useEffect(effect, deps) {
      const instance = current;
      const hook = slot(() => ({ effect: true }));
      if (hook.ran && deps && !changed(hook.deps, deps)) return;
      Object.assign(hook, { ran: true, deps });
      instance.queue.push(() => {
        if (hook.cleanup) hook.cleanup();
        hook.cleanup = effect();
      });
    },
    useImperativeHandle(ref, make, deps) {
      React.useEffect(() => {
        if (ref) ref.current = make();
      }, deps);
    },
    forwardRef: (render) => render,
  };
  const element = (type, props, key) => ({ type, props: props || {}, key });
  const nodes = (node) =>
    Array.isArray(node)
      ? node.flatMap(nodes)
      : node && typeof node === 'object'
        ? [node, ...nodes(node.props.children)]
        : [];
  function mount(Component, props, ref = null) {
    const instance = { slots: [], cursor: 0, queue: [], dirty: false, props, attached: new Map() };
    const render = () => {
      for (let pass = 0; pass < 30; pass++) {
        instance.dirty = false;
        instance.cursor = 0;
        current = instance;
        try {
          instance.tree = Component(instance.props, ref);
        } finally {
          current = null;
        }
        // como o React: o elemento que aparece (ou troca de key) ganha instância nova na ref; o que some a solta
        const live = new Set();
        for (const node of nodes(instance.tree)) {
          const target = node.props.ref;
          if (!target || typeof target !== 'object') continue;
          live.add(target);
          if (!instance.attached.has(target) || instance.attached.get(target) !== node.key) {
            target.current = hosts[node.type](node.props);
            instance.attached.set(target, node.key);
          }
        }
        for (const target of instance.attached.keys()) {
          if (live.has(target)) continue;
          target.current = null;
          instance.attached.delete(target);
        }
        instance.queue.splice(0).forEach((run) => run());
        if (!instance.dirty) return instance;
      }
      throw new Error('renderização em laço');
    };
    instance.find = (type) => nodes(instance.tree).find((node) => node.type === type) || null;
    instance.where = (test) => nodes(instance.tree).find(test) || null;
    instance.update = (next) => {
      instance.props = { ...instance.props, ...next };
      return render();
    };
    instance.flush = render; // depois de evento assíncrono (imagem carregou, mensagem da WebView)
    instance.unmount = () => instance.slots.forEach((hook) => hook && hook.effect && hook.cleanup && hook.cleanup());
    render();
    return instance;
  }
  return { React, jsxRuntime: { jsx: element, jsxs: element, Fragment: 'Fragment' }, mount };
}

// <img> de mentira: carrega no próximo giro do laço, como no navegador (antes disso não tem medidas);
// src vazio ou com "broken" = erro; com "flaky" falha só na 1ª vez (rede que voltou)
const flakyFailed = new Set();
class FakeImage {
  set src(value) {
    this.source = value;
    setImmediate(() => {
      let ok = !!value && !String(value).includes('broken');
      if (ok && String(value).includes('flaky') && !flakyFailed.has(value)) {
        flakyFailed.add(value);
        ok = false;
      }
      if (ok) Object.assign(this, { width: 720, height: 900, naturalWidth: 720, naturalHeight: 900 });
      const done = ok ? this.onload : this.onerror;
      if (done) done();
    });
  }
  get src() {
    return this.source;
  }
}
const drewImage = (calls) =>
  ops(calls, 'drawImage').some((call) => call.args[0] instanceof FakeImage && call.args[0].naturalWidth > 0);
// 1º quadro de uma gravação: do começo até o fundo de tinta do 2º quadro
const firstFrame = (calls) => {
  const starts = calls.flatMap((call, i) => (call.op === '=fillStyle' && call.args[0] === '#1C2E4F' ? [i] : []));
  return calls.slice(0, starts[1]);
};

// FileReader de mentira: data URL com o tipo do blob (com codecs, como no Chrome)
class FakeFileReader {
  readAsDataURL(blob) {
    blob.arrayBuffer().then((buffer) => {
      this.result = `data:${blob.type};base64,${Buffer.from(buffer).toString('base64')}`;
      this.onload();
    });
  }
}

// MediaRecorder de mentira: `support` decide os mimes; ao parar entrega `payload` num blob só
function recorderClass(support, payload = 'abc') {
  return class FakeRecorder {
    static isTypeSupported(mime) {
      return support(mime);
    }
    constructor(stream, options) {
      Object.assign(this, { stream, options, state: 'inactive' });
    }
    start() {
      this.state = 'recording';
    }
    stop() {
      this.state = 'inactive';
      this.ondataavailable({ data: new Blob([payload]) });
      this.onstop();
    }
  };
}

// relógio que anda 100 ms a cada setTimeout: os 8 s de gravação passam em milissegundos
function fastClock() {
  let clock = 0;
  return {
    performance: { now: () => clock },
    setTimeout(fn) {
      clock += 100;
      setImmediate(fn);
    },
  };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));
async function until(check, label) {
  for (let i = 0; i < 5000; i++) {
    if (check()) return;
    await tick();
  }
  throw new Error(`esperou demais: ${label}`);
}

// roda o HTML da WebView num sandbox: cada <script> em ordem, com window = o próprio global da página e
// window.ReactNativeWebView.postMessage gravando o que a página manda para o app
function runPage(html, extra = {}) {
  const posted = [];
  const size = /<canvas id="c" width="(\d+)" height="(\d+)"/.exec(html);
  const canvas = size ? fakeCanvas(Number(size[1]), Number(size[2])) : null;
  const page = fakeWindow({
    Image: FakeImage,
    FileReader: FakeFileReader,
    Blob,
    ReactNativeWebView: { postMessage: (text) => posted.push(JSON.parse(text)) },
    ...extra,
  });
  page.window = page;
  page.document.getElementById = (id) => (id === 'c' ? canvas : null);
  const context = vm.createContext(page);
  for (const [, code] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) vm.runInContext(code, context);
  return { page, posted, canvas, run: (code) => vm.runInContext(code, context) };
}

async function main() {
  const { installCenaViva } = load('components/cenaViva/renderer.js');
  const win = fakeWindow();
  installCenaViva(win);
  const CV = win.CenaViva;
  assert.deepStrictEqual(
    Object.keys(CV).sort(),
    ['createRenderer', 'joinChunks', 'pickRecorderMime', 'recordVideo', 'splitChunks'],
    'installCenaViva expõe só a interface combinada'
  );

  // 1) mime: mp4 H.264 primeiro (o WhatsApp abre), webm só por último; nada → null (a tela avisa e oferece o cartão)
  assert.strictEqual(CV.pickRecorderMime((m) => m === 'video/webm'), 'video/webm');
  assert.strictEqual(CV.pickRecorderMime(() => true), 'video/mp4;codecs=avc1.42E01E');
  assert.strictEqual(CV.pickRecorderMime((m) => m === 'video/mp4' || m.startsWith('video/webm')), 'video/mp4');
  assert.strictEqual(CV.pickRecorderMime((m) => m.startsWith('video/webm')), 'video/webm;codecs=vp9');
  assert.strictEqual(CV.pickRecorderMime(() => false), null);

  // 2) vídeo em base64 pela ponte da WebView: pedaços remontam igual
  const big = 'QUJD'.repeat(262144); // 1 MB
  const parts = CV.splitChunks(big, 10);
  assert.ok(parts.length === 104858 && parts.every((part) => part.length <= 10), 'pedaços de no máximo 10');
  assert.strictEqual(CV.joinChunks(parts), big, 'remontagem igual ao original');
  assert.strictEqual(CV.splitChunks(big).length, 2, 'padrão: pedaços de 512 KB');
  assert.deepStrictEqual(CV.splitChunks('', 10), []);

  function render(options, t, [width, height] = [320, 400], caption) {
    const canvas = fakeCanvas(width, height);
    const renderer = CV.createRenderer(canvas, {
      image,
      format: '4:5',
      mode: 'loop',
      reducedMotion: false,
      signature: false,
      ...options,
    });
    if (caption) renderer.setCaption(caption);
    canvas.calls.length = 0;
    renderer.drawFrame(t);
    return canvas.calls;
  }

  // 3) desenha em qualquer formato/modo, com frase e assinatura, sem lançar
  for (const format of ['4:5', '9:16']) {
    for (const mode of ['intro', 'loop']) {
      for (const t of [0, 4000]) {
        const size = format === '9:16' ? [720, 1280] : [720, 900];
        const calls = render({ format, mode, phrase: 'Eu escolho a paz', signature: true, linkText: 'x' }, t, size);
        assert.ok(ops(calls, 'drawImage').length >= 1, `${format} ${mode} t=${t} precisa desenhar a imagem`);
      }
    }
  }

  // 4) intro: as 3 estrelas no arco do CelestialTrace ({46,112}, {w/2,45}, {w-46,112} sobre 320×168, escalado)
  //    em t=0; em t=2400 elas já viraram o sol (canto superior direito, nos terços)
  for (const [width, height] of [[320, 400], [640, 800]]) {
    const k = width / 320;
    const start = render({ mode: 'intro' }, 0, [width, height]);
    const left = discs(start).find(([x]) => near(x, 46 * k));
    assert.ok(left, `estrela da esquerda em x=${46 * k} (${width}px)`);
    const y = left[1];
    assert.ok(y > 0 && y < height / 2, 'o arco das estrelas fica no céu');
    assert.ok(discAt(start, width / 2, y - 67 * k), 'estrela do meio 67 (escalado) acima, no centro');
    assert.ok(discAt(start, width - 46 * k, y), 'estrela da direita na altura da esquerda');
    assert.ok(!lineTo(start, width / 2, y - 67 * k), 'em t=0 as linhas ainda não se ligaram');
    const linked = render({ mode: 'intro' }, 900, [width, height]);
    assert.ok(lineTo(linked, width / 2, y - 67 * k) && lineTo(linked, width - 46 * k, y), 'linhas ligam as 3 estrelas');
    const sun = [width * 0.7, height * 0.3];
    assert.ok(!discAt(start, sun[0], sun[1], 0.03 * width), 'em t=0 o sol ainda não acendeu');
    const flying = render({ mode: 'intro' }, 1600, [width, height]);
    assert.ok(
      [[46 * k, y], [width / 2, y - 67 * k], [width - 46 * k, y]].every(([x, yy]) => !discAt(flying, x, yy)),
      'em t=1600 as 3 estrelas já saíram do arco (voando)'
    );
    assert.ok(!discAt(flying, sun[0], sun[1], 0.03 * width), 'o sol só acende quando elas chegam');
    const lit = render({ mode: 'intro' }, 2400, [width, height]);
    assert.ok(discAt(lit, sun[0], sun[1], 0.03 * width), 'em t=2400 o sol está desenhado');
    assert.ok(!discAt(lit, 46 * k, y) && !discAt(lit, width / 2, y - 67 * k), 'as estrelas saíram do arco');
  }

  // 5) poeira de luz: 60 partículas semeadas (mesma semente = mesmo quadro)
  const dust = (calls) => discs(calls).filter(([, , radius]) => radius < 0.05 * 320);
  assert.strictEqual(dust(render({}, 4000)).length, 60, '60 partículas');
  const motes = (seed) => JSON.stringify(dust(render({ seed }, 4000)));
  assert.strictEqual(motes(7), motes(7), 'mesma semente, mesmo quadro');
  assert.notStrictEqual(motes(7), motes(8), 'semente diferente, partículas diferentes');

  // 6) reduzir movimento: um único drawImage, nada de partícula/estrela/sol; a frase continua
  const still = render({ reducedMotion: true, mode: 'intro', phrase: 'aa bb' }, 4000);
  assert.strictEqual(ops(still, 'drawImage').length, 1, 'reduzir movimento = um único drawImage');
  assert.strictEqual(ops(still, 'arc').length, 0, 'reduzir movimento = sem partículas');
  assert.deepStrictEqual(words(still), ['aa', 'bb'], 'reduzir movimento mantém a frase');

  // 7) legenda: só as palavras até o progresso, serifada (Georgia), no terço inferior
  const caption = (progress, options = {}) => render(options, 4000, [320, 400], { text: 'aa bb cc dd', progress });
  assert.deepStrictEqual(words(caption(0)), []);
  assert.deepStrictEqual(words(caption(0.5)), ['aa', 'bb']);
  assert.deepStrictEqual(words(caption(1)), ['aa', 'bb', 'cc', 'dd']);
  assert.ok(ops(caption(1), 'fillText').every((call) => call.args[2] >= (400 * 2) / 3), 'legenda no terço inferior');
  assert.ok(ops(caption(1), '=font').some((call) => /italic.*Georgia/.test(call.args[0])), 'legenda em Georgia');
  // legibilidade nas cenas prontas de centro claro: véu escuro ANTES do texto, sólido acima da 1ª linha, até o pé
  const legible = veilBefore(caption(1), 'aa');
  assert.ok(legible, 'véu de legibilidade (até rgba(8,16,28,0.62)) pintado entre a imagem e o texto');
  const size = Number(/(\d+(?:\.\d+)?)px/.exec(ops(legible.calls, '=font').pop().args[0])[1]);
  const baseline = ops(legible.calls, 'fillText')[0].args[2];
  assert.ok(legible.gradient.args[3] <= baseline - size, 'véu já sólido acima do topo da 1ª linha');
  assert.ok(legible.rect[1] + legible.rect[3] >= 400, 'véu vai até o pé do quadro');
  assert.ok(
    legible.calls.slice(0, legible.at).some((call) => call.op === '=shadowBlur' && call.args[0] > 0),
    'sombra suave no texto'
  );
  // narração em andamento (progress < 1): tamanho cheio e janela que rola nas últimas 3 linhas
  const story = Array.from({ length: 60 }, (_, i) => `p${i}`).join(' ');
  const rolled = words(render({}, 4000, [320, 400], { text: story, progress: 0.99 }));
  assert.ok(rolled.length < 60 && rolled[rolled.length - 1] === 'p59', 'narração longa rola: últimas linhas');
  assert.deepStrictEqual(words(caption(-0.5)), [], 'progress < 0 vira 0');
  assert.deepStrictEqual(words(caption(1.7)), ['aa', 'bb', 'cc', 'dd'], 'progress > 1 vira 1');
  assert.deepStrictEqual(words(caption(Number.NaN)), [], 'progress NaN vira 0');
  for (const text of ['', '   ']) {
    const blank = render({}, 4000, [320, 400], { text, progress: 1 });
    assert.ok(!ops(blank, 'fillText').length && !usesColor(blank, VEIL), `texto ${JSON.stringify(text)} não vira legenda`);
  }
  // palavra sozinha mais larga que a caixa (84%): a linha encolhe e cabe, nada cortado
  const wide = render({}, 4000, [320, 400], { text: 'x'.repeat(40), progress: 1 });
  const lineSize = Number(/(\d+(?:\.\d+)?)px/.exec(ops(wide, '=font').pop().args[0])[1]);
  const [longWord] = ops(wide, 'fillText');
  const scaledWidth = 400 * (lineSize / Math.round(320 * 0.058)); // canvas falso: 10 px por letra no tamanho base
  assert.ok(longWord.args[1] >= 0 && longWord.args[1] + scaledWidth <= 320, 'palavra longa encolhe e cabe');
  assert.deepStrictEqual(words(render({ mode: 'intro', phrase: 'aa bb' }, 0)), [], 'intro: frase espera o sol');
  assert.deepStrictEqual(words(render({ mode: 'intro', phrase: 'aa bb' }, 4000)), ['aa', 'bb']);

  // frase PARADA (phrase sem legenda, ou legenda com progress 1 — inclusive a volta { text: phrase, progress: 1 })
  // cabe INTEIRA: a fonte encolhe até caber em até 5 linhas (no mínimo 60%); só então a 5ª linha termina em "…".
  // A janela que rola (últimas 3 linhas) é só para a legenda em andamento (karaokê da narração).
  const longPhrase =
    'Eu escolho viver com mais calma e propósito, em cada dia. Eu reconheço minha curiosidade, minha coragem e ' +
    'minha persistência, e deixo essas qualidades orientarem meus próximos passos.';
  assert.strictEqual(longPhrase.length, 183);
  const base720 = Math.round(720 * 0.058);
  const linesOf = (calls) => new Set(ops(calls, 'fillText').map((call) => Math.round(call.args[2]))).size;
  // tamanho da fonte em vigor em cada palavra desenhada
  const textFonts = (calls) => {
    let font = '';
    return calls.flatMap((call) => {
      if (call.op === '=font') font = call.args[0];
      return call.op === 'fillText' ? [fontPx(font)] : [];
    });
  };
  const fitted = render({ phrase: longPhrase }, 4000, [720, 900]);
  const fittedWords = words(fitted);
  assert.strictEqual(fittedWords.join(' '), longPhrase, 'frase longa parada: inteira, da primeira à última palavra');
  assert.ok(linesOf(fitted) <= 5, `frase longa parada: até 5 linhas (veio ${linesOf(fitted)})`);
  const fittedSize = Math.max(...textFonts(fitted));
  assert.ok(fittedSize < base720 && fittedSize >= base720 * 0.6, `a fonte encolheu sem passar de 60% (${fittedSize}px)`);
  assert.strictEqual(words(render({ mode: 'intro', phrase: longPhrase }, 4000, [720, 900])).join(' '), longPhrase, 'intro: inteira');
  assert.strictEqual(Math.max(...textFonts(render({ phrase: 'aa bb' }, 4000, [720, 900]))), base720, 'frase curta: tamanho cheio');
  // véu antes do texto cobrindo o bloco mais alto (5 linhas): sólido acima da 1ª linha, até o pé
  const tallVeil = veilBefore(fitted, 'Eu');
  assert.ok(tallVeil, 'véu de legibilidade antes do texto');
  const topBaseline = Math.min(...ops(fitted, 'fillText').map((call) => call.args[2]));
  assert.ok(tallVeil.gradient.args[3] <= topBaseline - fittedSize, 'véu já sólido acima da 1ª das linhas');
  assert.ok(tallVeil.rect[1] + tallVeil.rect[3] >= 900, 'véu vai até o pé');
  // a mesma frase em andamento (0,5): tamanho cheio, só as últimas 3 linhas (a 1ª linha já rolou)
  const rollingWords = render({}, 4000, [720, 900], { text: longPhrase, progress: 0.5 });
  assert.ok(linesOf(rollingWords) <= 3 && !words(rollingWords).includes('escolho'), 'em andamento: janela de 3 linhas que rola');
  assert.ok(words(rollingWords).includes('reconheço'), 'em andamento: mostra até onde a voz chegou');
  assert.strictEqual(Math.max(...textFonts(rollingWords)), base720, 'em andamento: tamanho cheio');
  // a mesma frase com progress 1 (fim da narração, ou a frase de volta): inteira e ajustada
  const finished = render({}, 4000, [720, 900], { text: longPhrase, progress: 1 });
  assert.ok(words(finished).join(' ') === longPhrase && linesOf(finished) <= 5, 'progress 1: a frase inteira, ajustada');
  // nem a 60% coube: 5 linhas, fonte em 60% e a última termina em "…" dentro da largura
  const endless = Array.from({ length: 12 }, () => longPhrase).join(' ');
  const cut = render({ phrase: endless }, 4000, [720, 900]);
  const cutWords = words(cut);
  assert.ok(linesOf(cut) === 5 && /…$/.test(cutWords[cutWords.length - 1]), 'texto enorme: 5 linhas e "…" no fim');
  assert.ok(Math.abs(Math.max(...textFonts(cut)) - base720 * 0.6) < 0.2, 'reticências só depois de chegar a 60%');
  const cutFonts = textFonts(cut);
  assert.strictEqual(new Set(cutFonts).size, 1, 'a linha com "…" no mesmo tamanho das outras (palavras saem, não encolhe)');
  // 5ª linha cheia (2 palavras de 22 letras = as 45 letras da coluna a 60%): o "…" só cabe se uma palavra sair
  const packed = render({ phrase: Array.from({ length: 30 }, () => 'abcdefghijklmnopqrstuv').join(' ') }, 4000, [720, 900]);
  assert.ok(
    words(packed).length === 9 && words(packed)[8] === 'abcdefghijklmnopqrstuv…' && new Set(textFonts(packed)).size === 1,
    'linha cheia: sai uma palavra para o "…" caber, sem encolher a linha'
  );
  assert.ok(
    ops(cut, 'fillText').every((call, i) => call.args[1] >= 57 && call.args[1] + (call.args[0].length * 10 * cutFonts[i]) / 19 <= 663),
    'nenhuma palavra sai da coluna de 84%'
  );

  // 8) assinatura: 3 estrelas + "Celeste" + link no rodapé, só quando pedida
  const signed = words(render({ format: '9:16', signature: true, linkText: 'celeste.app' }, 4000, [720, 1280]));
  assert.ok(signed.includes('Celeste') && signed.includes('celeste.app'), 'assinatura com Celeste e link');
  assert.ok(!words(render({}, 4000)).includes('Celeste'), 'sem assinatura quando signature=false');
  const spaces = render({ format: '9:16', signature: true, linkText: 'celeste.app' }, 4000, [720, 1280], { text: '  ' });
  assert.ok(!usesColor(spaces, VEIL), 'legenda só de espaços não conta como legenda');
  assert.ok(veilBefore(spaces, 'Celeste', SCRIM), 'assinatura nunca aparece sem o seu véu');

  // 9) 9:16: imagem 4:5 nítida centralizada sobre a mesma imagem borrada cobrindo o quadro
  const tall = ops(render({ format: '9:16' }, 0, [720, 1280]), 'drawImage').map(({ args }) => ({
    source: args[0],
    dest: args.slice(-4).map(Math.round).join(','),
  }));
  assert.ok(tall.some((d) => d.source !== image && d.dest === '0,0,720,1280'), 'fundo borrado cobre o quadro');
  assert.ok(tall.some((d) => d.source === image && d.dest === '0,190,720,900'), 'imagem 4:5 nítida centralizada');
  assert.strictEqual(tall.filter((d) => d.dest === '0,0,720,1280').length, 1, 'só o fundo cobre o quadro inteiro');
  assert.ok(
    tall.some((d) => d.source !== image && d.dest === '0,190,720,900'),
    'raios macios dentro da imagem (não invadem a faixa da assinatura)'
  );
  assert.ok(
    win.made.some((c) => c.calls.some((call) => call.op === '=filter' && /blur\(/.test(call.args[0]))),
    'fundo do 9:16 é borrado'
  );

  // 10) start/stop: laço por requestAnimationFrame; reduzir movimento desenha uma vez e não anima
  const playing = fakeCanvas(320, 400);
  const options = { image, format: '4:5', mode: 'loop', reducedMotion: false, signature: false };
  const live = CV.createRenderer(playing, options);
  const scheduled = win.frames.length;
  live.start();
  assert.strictEqual(win.frames.length, scheduled + 1, 'start agenda o próximo quadro');
  assert.ok(ops(playing.calls, 'drawImage').length >= 1, 'start já desenha o primeiro quadro');
  live.stop();
  assert.ok(win.cancelled.includes(scheduled + 1), 'stop cancela o quadro agendado');
  live.destroy();
  const quiet = CV.createRenderer(fakeCanvas(320, 400), { ...options, reducedMotion: true });
  quiet.start();
  assert.strictEqual(win.frames.length, scheduled + 1, 'reduzir movimento não anima');
  quiet.destroy();
  // setCaption parado (antes do start, depois do stop, reduzir movimento) repinta já; tocando, quem pinta é o laço
  const idle = fakeCanvas(320, 400);
  const idleRenderer = CV.createRenderer(idle, options);
  idleRenderer.setCaption({ text: 'aa bb', progress: 1 });
  assert.deepStrictEqual(words(idle.calls), ['aa', 'bb'], 'antes do start: a legenda nova aparece já');
  idleRenderer.start();
  idle.calls.length = 0;
  idleRenderer.setCaption({ text: 'cc dd', progress: 1 });
  assert.deepStrictEqual(words(idle.calls), [], 'tocando: sem quadro extra, o laço pinta');
  idleRenderer.stop();
  idle.calls.length = 0;
  idleRenderer.setCaption({ text: 'ee ff', progress: 1 });
  assert.deepStrictEqual(words(idle.calls), ['ee', 'ff'], 'depois do stop: a legenda nova aparece já');
  idleRenderer.destroy();
  const calm = fakeCanvas(320, 400);
  CV.createRenderer(calm, { ...options, reducedMotion: true }).setCaption({ text: 'gg hh', progress: 1 });
  assert.deepStrictEqual(words(calm.calls), ['gg', 'hh'], 'reduzir movimento: a legenda nova aparece já');
  // parado, a legenda nova repinta o ÚLTIMO quadro mostrado: o relógio já andou e a cena não pode pular
  let wall = 0;
  const timed = fakeWindow({ performance: { now: () => wall } });
  installCenaViva(timed);
  const held = fakeCanvas(320, 400);
  const holding = timed.CenaViva.createRenderer(held, options);
  holding.start(); // quadro t=0
  wall = 1000;
  timed.frames[timed.frames.length - 1](); // quadro t=1000
  wall = 1500;
  holding.stop();
  held.calls.length = 0;
  holding.setCaption({ text: 'aa', progress: 1 });
  const zoomAt = (calls) => ops(calls, 'drawImage').find((call) => call.args[0] === image).args[7];
  assert.ok(!near(zoomAt(render({}, 1000)), zoomAt(render({}, 1500))), 'a câmera denuncia o tempo do quadro');
  assert.strictEqual(zoomAt(held.calls), zoomAt(render({}, 1000)), 'parado: repinta o último quadro mostrado');
  holding.destroy();
  // destruído (a tela saiu): legenda, quadro e start viram nada — callbacks atrasados não pintam nem agendam
  const gone = fakeCanvas(320, 400);
  const dead = CV.createRenderer(gone, options);
  dead.destroy();
  gone.calls.length = 0;
  const pending = win.frames.length;
  dead.setCaption({ text: 'aa', progress: 1 });
  dead.drawFrame(100);
  dead.start();
  assert.strictEqual(gone.calls.length, 0, 'destruído: não pinta');
  assert.strictEqual(win.frames.length, pending, 'destruído: não agenda quadro');
  // valores falsos não viram legenda (false/0/NaN viravam "false"/"0"/"NaN" na tela)
  for (const phrase of [false, 0, Number.NaN]) {
    assert.deepStrictEqual(words(render({ phrase }, 4000)), [], `frase ${String(phrase)} não vira legenda`);
  }
  for (const text of [false, 0]) {
    const falsy = render({}, 4000, [320, 400], { text, progress: 1 });
    assert.ok(!ops(falsy, 'fillText').length && !usesColor(falsy, VEIL), `legenda ${String(text)} não vira legenda`);
  }

  // 11) recordVideo: sem gravador compatível rejeita com recorder_unsupported (a tela oferece o cartão)
  await assert.rejects(CV.recordVideo({ image, phrase: 'aa' }), (error) => error.code === 'recorder_unsupported');
  const none = fakeWindow({ MediaRecorder: { isTypeSupported: () => false } });
  installCenaViva(none);
  await assert.rejects(none.CenaViva.recordVideo({ image }), (error) => error.code === 'recorder_unsupported');

  // gravador falso; a cada setTimeout o relógio anda advance(ms)
  async function fakeRecording(advance) {
    let clock = 0;
    const delays = [];
    const recorders = [];
    class FakeRecorder {
      static isTypeSupported(mime) {
        return mime.startsWith('video/webm');
      }
      constructor(stream, recorderOptions) {
        Object.assign(this, { stream, recorderOptions, state: 'inactive' });
        recorders.push(this);
      }
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        this.ondataavailable({ data: new Blob(['abc']) });
        this.onstop();
      }
    }
    const studio = fakeWindow({
      MediaRecorder: FakeRecorder,
      Blob,
      performance: { now: () => clock },
      setTimeout(fn, ms) {
        delays.push(ms);
        clock += advance(ms);
        setImmediate(fn);
      },
    });
    installCenaViva(studio);
    const video = await studio.CenaViva.recordVideo({ image, phrase: 'aa bb', linkText: 'celeste.app', durationMs: 1000 });
    return { video, delays, recorders, recording: studio.made[0], clock };
  }

  // relógio de 100 ms por quadro: 9:16 720×1280, legenda progressiva, para no fim, devolve o blob
  const { video, delays, recorders, recording, clock } = await fakeRecording(() => 100);
  assert.strictEqual(video.mimeType, 'video/webm;codecs=vp9');
  assert.ok(video.blob.size === 3 && video.blob.type === 'video/webm;codecs=vp9', 'blob com o mime escolhido');
  assert.ok(recording.width === 720 && recording.height === 1280, 'grava em 720×1280');
  assert.strictEqual(recorders.length, 1);
  assert.strictEqual(recorders[0].stream.fps, undefined, 'captureStream sem teto: o laço de pintura é o relógio');
  assert.ok(near(delays[0], 1000 / 30), 'pinta a 30 fps');
  assert.strictEqual(recorders[0].recorderOptions.mimeType, 'video/webm;codecs=vp9');
  assert.ok(clock >= 1000, 'grava a duração inteira');
  assert.ok(recording.tracks.every((track) => track.stopped), 'solta a câmera do canvas no fim');
  const recorded = words(recording.calls);
  assert.strictEqual(count(recorded, 'Celeste'), 11, 'assinatura em cada quadro (t = 0, 100 … 1000)');
  assert.strictEqual(count(recorded, 'celeste.app'), 11, 'link em cada quadro');
  assert.strictEqual(count(recorded, 'aa'), 10, 'legenda começa vazia em t=0 (progress = t / duração)');
  assert.strictEqual(count(recorded, 'bb'), 4, '"bb" só depois que o progresso passa do seu começo');
  assert.ok(veilBefore(recording.calls, 'aa'), 'vídeo 9:16: véu de legibilidade antes da legenda');
  // ritmo: com pintura instantânea, cada quadro sai 1/30 s depois do anterior (sem quadro repetido no começo)
  const paced = await fakeRecording((ms) => ms);
  assert.ok(paced.delays.length >= 30 && paced.delays.every((ms) => near(ms, 1000 / 30)), 'um quadro a cada 1/30 s');

  // 12) a WebView roda a MESMA fonte: arquivo gerado sincronizado e executável sem módulo
  const check = spawnSync(process.execPath, [path.join('scripts', 'gerar-cena-viva-webview.js'), '--check'], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.strictEqual(check.status, 0, `fonte da WebView velha: ${check.stderr || check.stdout}`);
  const { CENA_VIVA_RENDERER_SOURCE: source } = load('components/cenaViva/rendererSource.generated.js');
  assert.ok(source.trimEnd().endsWith('installCenaViva(window);'), 'fonte termina instalando no window');
  assert.ok(!/^\s*(export|import)\s/m.test(source), 'fonte da WebView sem export/import');
  const sandbox = { window: fakeWindow() };
  vm.runInNewContext(source, sandbox);
  assert.strictEqual(sandbox.window.CenaViva.pickRecorderMime(() => true), 'video/mp4;codecs=avc1.42E01E');
  const webview = fakeCanvas(720, 1280);
  sandbox.window.CenaViva.createRenderer(webview, { image, format: '9:16', mode: 'intro', signature: true }).drawFrame(2400);
  assert.ok(ops(webview.calls, 'drawImage').length >= 2, 'a cópia da WebView desenha');

  // 13) fronteiras: o site importa o renderizador como módulo (CSP script-src 'self': nada de eval) e não usa
  //     WebView; o app usa react-native-webview com a MESMA fonte gerada
  const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
  assert.ok(JSON.parse(read('package.json')).dependencies['react-native-webview'], 'react-native-webview instalado');
  for (const file of ['CenaViva.web.js', 'CenaVivaRecorder.web.js']) {
    const code = read(`components/cenaViva/${file}`);
    assert.ok(!/react-native-webview|WebView/.test(code), `${file} não usa WebView`);
    assert.ok(/from '\.\/renderer'/.test(code), `${file} importa o renderizador como módulo`);
    assert.ok(!/CENA_VIVA_RENDERER_SOURCE|new Function|\beval\(/.test(code), `${file} sem eval (CSP script-src 'self')`);
  }
  for (const file of ['CenaViva.js', 'CenaVivaRecorder.js']) {
    assert.ok(/from 'react-native-webview'/.test(read(`components/cenaViva/${file}`)), `${file} usa react-native-webview`);
  }
  assert.ok(/CENA_VIVA_RENDERER_SOURCE/.test(read('components/cenaViva/CenaViva.js')), 'CenaViva.js injeta a fonte gerada');

  // dublês do app: React de mentira, react-native, WebView, expo-file-system (grava em memória) e expo-asset
  const hosts = {
    canvas: (props) => fakeCanvas(props.width, props.height),
    WebView: () => ({
      injected: [],
      injectJavaScript(code) {
        this.injected.push(code);
      },
    }),
  };
  const device = { reduce: false, listeners: new Set(), appListeners: new Set(), disk: new Map(), diskFull: false };
  const RN = {
    View: 'View',
    Text: 'Text',
    // Same as React Native 0.86 on the phone: absoluteFill only (absoluteFillObject was removed; only the web has it).
    StyleSheet: { create: (styles) => styles, absoluteFill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } },
    Platform: { OS: 'android', select: (choices) => choices.default },
    AccessibilityInfo: {
      isReduceMotionEnabled: () => Promise.resolve(device.reduce),
      addEventListener: (event, listener) => {
        device.listeners.add(listener);
        return { remove: () => device.listeners.delete(listener) };
      },
    },
    AppState: {
      currentState: 'active',
      addEventListener: (event, listener) => {
        device.appListeners.add(listener);
        return { remove: () => device.appListeners.delete(listener) };
      },
    },
  };
  const written = [];
  class DeviceFile {
    constructor(...parts) {
      this.uri = parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/');
    }
    get exists() {
      return device.disk.has(this.uri);
    }
    create() {
      device.disk.set(this.uri, '');
    }
    write(content, writeOptions) {
      if (device.diskFull) throw new Error('ENOSPC: disco cheio');
      device.disk.set(this.uri, content);
      written.push({ uri: this.uri, content, options: writeOptions });
    }
    delete() {
      device.disk.delete(this.uri);
    }
    base64() {
      return Promise.resolve(`b64(${this.uri})`);
    }
  }
  // estilo achatado como o StyleSheet.flatten: o último vence
  const flat = (style) => Object.assign({}, ...[].concat(style).filter(Boolean));
  const shareFiles = () => [...device.disk.keys()].filter((uri) => uri.includes('celeste-share-'));
  const assetRequests = [];
  const assetModule = {
    Asset: {
      fromModule: (source) => {
        assetRequests.push(source);
        const uri = `/assets/scene-${source}.jpg`;
        const asset = { uri, localUri: RN.Platform.OS === 'web' ? uri : `file:///cache/scene-${source}.jpg` };
        return { downloadAsync: () => Promise.resolve(asset) };
      },
    },
  };
  const app = fakeReact(hosts);
  const mocks = {
    react: app.React,
    'react/jsx-runtime': app.jsxRuntime,
    'react-native': RN,
    'react-native-webview': { WebView: 'WebView' },
    'expo-file-system': { File: DeviceFile, Paths: { cache: { uri: 'file:///cache' } } },
    'expo-asset': assetModule,
    // os gravadores tiram o nome do arquivo de utils/shareContent (shareFilePrefix), que traz o envio junto
    'expo-sharing': {},
    'react-native-view-shot': { captureRef: () => Promise.reject(new Error('sem captura neste portão')) },
  };
  const message = (data) => ({ nativeEvent: { data: JSON.stringify(data) } });

  // 14) imagem da cena: pessoal (blob: no site, file:// no app) ou cena pronta; no app vira data URI para a WebView
  const { imageUriForCenaViva } = loadWith('components/cenaViva/imageSource.js', mocks);
  const readyScene = { id: 'beach-Love', source: 7, place: 'beach', category: 'Love' };
  assert.strictEqual(
    await imageUriForCenaViva({ personalUri: 'file:///document/v.jpg', readyScene }),
    'data:image/jpeg;base64,b64(file:///document/v.jpg)',
    'app: imagem pessoal vira data URI'
  );
  assert.deepStrictEqual(assetRequests, [], 'com imagem pessoal a cena pronta nem carrega');
  assert.strictEqual(
    await imageUriForCenaViva({ personalUri: null, readyScene }),
    'data:image/jpeg;base64,b64(file:///cache/scene-7.jpg)',
    'app (iPhone, build de desenvolvimento): cena pronta baixada do pacote (localUri file://) e lida em base64'
  );
  // Android RELEASE (AAB sem Expo Go nem expo-updates): o expo-asset entrega a imagem empacotada com o NOME do drawable
  // em uri e localUri e downloaded = true (Asset.fromModule, para o <Image>) — sem esquema, o File não lê. A cena pede
  // a cópia do downloader nativo (cache/ExponentAsset-<hash>.jpg) e lê o base64 dali
  const nativeCopies = [];
  const releaseAsset = (source) => ({
    uri: `assets_scenes_scene${source}`,
    localUri: `assets_scenes_scene${source}`,
    downloaded: true,
    hash: `h${source}`,
    type: 'jpg',
    async downloadAsync() {
      if (this.downloaded) return this; // como o expo-asset: já "baixada", nada a fazer
      nativeCopies.push(this.uri);
      this.localUri = `file:///cache/ExponentAsset-${this.hash}.${this.type}`;
      this.downloaded = true;
      return this;
    },
  });
  class AppFile {
    constructor(uri) {
      this.uri = uri;
    }
    base64() {
      return /^file:\/\//.test(this.uri) ? Promise.resolve(`b64(${this.uri})`) : Promise.reject(new Error(`sem arquivo: ${this.uri}`));
    }
  }
  const { imageUriForCenaViva: releaseSceneImage } = loadWith('components/cenaViva/imageSource.js', {
    ...mocks,
    'expo-asset': { Asset: { fromModule: releaseAsset } },
    'expo-file-system': { File: AppFile, Paths: { cache: { uri: 'file:///cache' } } },
  });
  assert.strictEqual(
    await releaseSceneImage({ personalUri: null, readyScene: { ...readyScene, source: 9 } }),
    'data:image/jpeg;base64,b64(file:///cache/ExponentAsset-h9.jpg)',
    'Android release: a cena pronta vem da cópia nativa no cache (file://), não do nome do drawable'
  );
  assert.deepStrictEqual(nativeCopies, ['assets_scenes_scene9'], 'Android release: pediu ao downloader nativo a cópia do recurso');
  RN.Platform.OS = 'ios';
  assert.strictEqual(
    await imageUriForCenaViva({ personalUri: 'file:///document/v.jpg', readyScene }),
    'data:image/jpeg;base64,b64(file:///document/v.jpg)',
    'iPhone também: data URI para a WebView'
  );
  RN.Platform.OS = 'web';
  const blobUri = 'blob:http://localhost/abc';
  assert.strictEqual(await imageUriForCenaViva({ personalUri: blobUri, readyScene }), blobUri, 'site: blob: direto');
  assert.strictEqual(await imageUriForCenaViva({ personalUri: null, readyScene }), '/assets/scene-7.jpg', 'site: URL do asset');
  RN.Platform.OS = 'android';

  // 15) app: WebView com HTML inline (MESMA fonte), pôster parado até ficar ativa, comandos sem recarregar
  const { default: NativeScene } = loadWith('components/cenaViva/CenaViva.js', mocks);
  const sneaky = 'aa </script><b>bb';
  const readyUris = [];
  const scene = app.mount(NativeScene, {
    imageUri: 'data:image/jpeg;base64,QUJD',
    phrase: sneaky,
    onReady: (uri) => readyUris.push(uri),
  });
  assert.strictEqual(scene.tree.props.testID, 'cena-viva');
  assert.ok(scene.tree.props.accessibilityRole === 'image' && scene.tree.props.accessibilityLabel === sneaky, 'leitor de tela lê a frase');
  assert.strictEqual(scene.tree.props.pointerEvents, 'none', 'o toque passa para o card de fora (a WebView não engole)');
  assert.strictEqual(flat(scene.tree.props.style).aspectRatio, 4 / 5, 'sem style, o card tem altura própria (4:5)');
  assert.strictEqual(device.listeners.size, 1, 'ouve o reduzir movimento do aparelho');
  assert.strictEqual(scene.find('WebView'), null, 'antes de saber se o aparelho pede menos movimento, nada de WebView');
  await tick();
  scene.flush();
  const shownView = scene.find('WebView');
  assert.ok(shownView, 'WebView aberta');
  assert.deepStrictEqual(shownView.props.originWhitelist, ['*']);
  assert.ok(shownView.props.javaScriptEnabled && shownView.props.allowsInlineMediaPlayback, 'JS e mídia inline ligados');
  const sceneHtml = shownView.props.source.html;
  assert.ok(sceneHtml.includes(source), 'a página roda a MESMA fonte gerada');
  assert.strictEqual(sceneHtml.split('</script>').length - 1, 2, 'a frase não fecha a tag <script>');
  const shown = runPage(sceneHtml);
  assert.ok(shown.canvas.width === 720 && shown.canvas.height === 900, '4:5 em 720×900, como o vídeo');
  await until(() => shown.posted.length, 'cena pronta');
  assert.deepStrictEqual(shown.posted.map((sent) => sent.type), ['ready']);
  assert.ok(drewImage(shown.canvas.calls), 'pôster: primeiro quadro com a imagem carregada');
  assert.ok(words(shown.canvas.calls).includes('</script><b>bb'), 'a frase chega inteira na página');
  assert.strictEqual(shown.page.frames.length, 0, 'sem o app mandar, não anima');
  shownView.props.onMessage(message(shown.posted[0]));
  scene.flush();
  assert.deepStrictEqual(readyUris, ['data:image/jpeg;base64,QUJD'], 'onReady(uri) quando a página desenhou');
  const webHost = scene.find('WebView').props.ref.current;
  const deliver = () => webHost.injected.splice(0).forEach((code) => shown.run(code));
  deliver();
  assert.strictEqual(shown.page.frames.length, 1, 'ativa (padrão): anima');
  scene.update({ active: false });
  deliver();
  assert.deepStrictEqual(shown.page.cancelled, [1], 'active=false: para no quadro');
  shown.canvas.calls.length = 0;
  scene.update({ caption: { text: 'cc dd', progress: 1 } });
  deliver();
  assert.deepStrictEqual(words(shown.canvas.calls), ['cc', 'dd'], 'legenda chega sem recarregar e aparece parada');
  assert.strictEqual(scene.tree.props.accessibilityLabel, 'cc dd', 'leitor de tela lê a legenda');
  assert.strictEqual(scene.find('WebView').props.source.html, sceneHtml, 'active/legenda não recarregam a WebView');
  // legenda vazia (ou retirada) depois de mostrada: a frase volta, na tela e no leitor de tela
  shown.canvas.calls.length = 0;
  scene.update({ caption: { text: '  ', progress: 1 } });
  deliver();
  assert.deepStrictEqual(words(shown.canvas.calls), ['aa', '</script><b>bb'], 'legenda vazia: a frase volta à tela');
  assert.strictEqual(scene.tree.props.accessibilityLabel, sneaky, 'legenda vazia: o rótulo volta a ser a frase');
  scene.update({ caption: { text: 'cc dd', progress: 1 } });
  deliver();
  scene.update({ format: '9:16' });
  assert.notStrictEqual(scene.find('WebView').props.source.html, sceneHtml, 'formato novo = cena nova');
  assert.strictEqual(flat(scene.tree.props.style).aspectRatio, 9 / 16, '9:16 tem altura própria de 9:16');
  const tallPage = runPage(scene.find('WebView').props.source.html);
  assert.ok(tallPage.canvas.height === 1280, '9:16 em 720×1280');
  // o 'ready' atrasado da página velha não vale para a nova (comandos iriam antes de o renderizador existir)
  scene.find('WebView').props.onMessage(message(shown.posted[0]));
  scene.flush();
  assert.deepStrictEqual(webHost.injected, [], 'ready da página velha: nenhum comando para a nova');
  await until(() => tallPage.posted.length, 'cena 9:16 pronta');
  scene.find('WebView').props.onMessage(message(tallPage.posted[0]));
  scene.flush();
  webHost.injected.splice(0).forEach((code) => tallPage.run(code));
  assert.deepStrictEqual(words(tallPage.canvas.calls).slice(-2), ['cc', 'dd'], 'página nova recebe a legenda atual');
  assert.strictEqual(tallPage.page.frames.length, 0, 'página nova recebe o estado atual (parada)');
  assert.strictEqual(readyUris.length, 2, 'onReady a cada cena nova pronta');
  scene.update({ active: true });
  webHost.injected.splice(0).forEach((code) => tallPage.run(code));
  assert.strictEqual(tallPage.page.frames.length, 1, 'e anima quando o app manda');
  // a WebView perdeu o processo (app em segundo plano): a WebView morta sai (key nova), entra página nova e o
  // 'ready' dela reenvia active e legenda — sem isso o card fica azul-marinho vazio
  const lost = scene.find('WebView');
  const lostHost = lost.props.ref.current;
  lost.props.onRenderProcessGone({ nativeEvent: { didCrash: false } });
  scene.flush();
  const reborn = scene.find('WebView');
  assert.ok(reborn.key !== lost.key && reborn.props.ref.current !== lostHost, 'Android: a WebView morta sai (key nova)');
  assert.notStrictEqual(reborn.props.source.html, lost.props.source.html, 'página nova (id novo)');
  const rebornPage = runPage(reborn.props.source.html);
  await until(() => rebornPage.posted.length, 'cena renascida pronta');
  reborn.props.onMessage(message(rebornPage.posted[0]));
  scene.flush();
  const rebornHost = scene.find('WebView').props.ref.current;
  assert.deepStrictEqual(
    rebornHost.injected,
    ['window.cenaVivaCommand({"active":true});true;', 'window.cenaVivaCommand({"caption":{"text":"cc dd","progress":1}});true;'],
    'o ready da página nova reenvia active e legenda'
  );
  rebornHost.injected.splice(0).forEach((code) => rebornPage.run(code));
  assert.strictEqual(rebornPage.page.frames.length, 1, 'renasceu animando');
  scene.find('WebView').props.onContentProcessDidTerminate({ nativeEvent: {} });
  scene.flush();
  assert.notStrictEqual(scene.find('WebView').key, reborn.key, 'iOS: processo encerrado = página nova também');
  // legenda retirada enquanto a página nova carrega: ela já nasce com a frase (nada de legenda por cima)
  scene.update({ caption: undefined });
  const lastPage = runPage(scene.find('WebView').props.source.html);
  await until(() => lastPage.posted.length, 'cena sem legenda pronta');
  scene.find('WebView').props.onMessage(message(lastPage.posted[0]));
  scene.flush();
  assert.deepStrictEqual(
    scene.find('WebView').props.ref.current.injected.splice(0),
    ['window.cenaVivaCommand({"active":true});true;'],
    'página nova sem legenda: só o active'
  );
  // ligou "reduzir movimento" no aparelho com a cena aberta: a página renasce parada
  device.listeners.forEach((listener) => listener(true));
  scene.flush();
  assert.ok(scene.find('WebView').props.source.html.includes('"reducedMotion":true'), 'reduzir movimento ligado: página parada');
  scene.unmount();
  assert.strictEqual(device.listeners.size, 0, 'saiu da tela: solta o ouvinte de reduzir movimento');
  const square = app.mount(NativeScene, { imageUri: 'data:image/jpeg;base64,QUJD', style: { aspectRatio: 1 } });
  assert.strictEqual(flat(square.tree.props.style).aspectRatio, 1, 'o style de quem chama vence');
  square.unmount();
  // reduzir movimento no aparelho: a página nasce parada e o app nunca manda animar
  device.reduce = true;
  const calmScene = app.mount(NativeScene, { imageUri: 'data:image/jpeg;base64,QUJD' });
  await tick();
  calmScene.flush();
  const stillPage = runPage(calmScene.find('WebView').props.source.html);
  await until(() => stillPage.posted.length, 'cena parada pronta');
  calmScene.find('WebView').props.onMessage(message(stillPage.posted[0]));
  calmScene.flush();
  calmScene.find('WebView').props.ref.current.injected.splice(0).forEach((code) => stillPage.run(code));
  assert.strictEqual(stillPage.page.frames.length, 0, 'reduzir movimento: imagem parada');
  assert.strictEqual(ops(stillPage.canvas.calls, 'drawImage').length, 1, 'reduzir movimento: um único drawImage');
  calmScene.unmount();
  device.reduce = false;
  assert.strictEqual(app.mount(NativeScene, {}).find('WebView'), null, 'sem imagem ainda: só o fundo');
  // trocou a imagem antes de a página velha ficar pronta: o 'ready' atrasado dela não chama onReady; o da nova
  // chama com a imagem que a página pintou
  const nativeSwaps = [];
  const swapScene = app.mount(NativeScene, { imageUri: 'data:image/jpeg;base64,QUJD', onReady: (uri) => nativeSwaps.push(uri) });
  await tick();
  swapScene.flush();
  const oldPage = runPage(swapScene.find('WebView').props.source.html);
  swapScene.update({ imageUri: 'data:image/jpeg;base64,REVG' });
  await until(() => oldPage.posted.length, 'página velha pronta');
  swapScene.find('WebView').props.onMessage(message(oldPage.posted[0]));
  swapScene.flush();
  const newPage = runPage(swapScene.find('WebView').props.source.html);
  await until(() => newPage.posted.length, 'página nova pronta');
  swapScene.find('WebView').props.onMessage(message(newPage.posted[0]));
  swapScene.flush();
  assert.deepStrictEqual(nativeSwaps, ['data:image/jpeg;base64,REVG'], 'onReady só com a imagem que a página pintou');
  swapScene.unmount();
  // imagem que não carrega: avisa quem chama (onError) e a frase continua visível, em texto sobre o fundo
  const nativeFailures = [];
  const brokenScene = app.mount(NativeScene, {
    imageUri: 'data:image/jpeg;base64,broken',
    phrase: 'aa bb',
    onError: (code) => nativeFailures.push(code),
  });
  await tick();
  brokenScene.flush();
  assert.strictEqual(brokenScene.find('Text'), null, 'antes do erro, nada de texto por cima');
  const brokenPage = runPage(brokenScene.find('WebView').props.source.html);
  await until(() => brokenPage.posted.length, 'erro da imagem');
  assert.deepStrictEqual(brokenPage.posted.map((sent) => [sent.type, sent.code]), [['error', 'image_error']]);
  brokenScene.find('WebView').props.onMessage(message(brokenPage.posted[0]));
  brokenScene.flush();
  assert.deepStrictEqual(nativeFailures, ['image_error'], "onError('image_error')");
  assert.strictEqual(brokenScene.find('Text').props.children, 'aa bb', 'a frase aparece em texto (não some)');
  // texto de reserva sem cortar: até 5 linhas, a fonte encolhe até 60%, ancorado dentro do card com respiro
  const fallbackText = brokenScene.find('Text').props;
  assert.ok(
    fallbackText.numberOfLines === 5 && fallbackText.adjustsFontSizeToFit === true && fallbackText.minimumFontScale === 0.6,
    'texto de reserva: 5 linhas, encolhe até 60%'
  );
  const fallbackBox = flat(brokenScene.where((node) => node.props.testID === 'cena-viva-reserva').props.style);
  assert.ok(
    fallbackBox.position === 'absolute' && fallbackBox.top === 0 && fallbackBox.bottom === 0 && fallbackBox.padding > 0,
    'texto de reserva ancorado no card inteiro, com respiro'
  );
  brokenScene.unmount();

  // A) teto de renascimentos: 3 mortes seguidas sem 'ready' = desiste (texto de reserva + onError('webview_gone')),
  //    sem 4ª WebView; um 'ready' no meio zera a conta; aviso atrasado de WebView que já saiu é ignorado
  const goneErrors = [];
  const fragile = app.mount(NativeScene, { imageUri: 'data:image/jpeg;base64,QUJD', phrase: 'aa bb', onError: (code) => goneErrors.push(code) });
  await tick();
  fragile.flush();
  const fragileView = () => fragile.find('WebView');
  const kill = (props = fragileView().props, event = 'onRenderProcessGone') => {
    props[event]({ nativeEvent: {} });
    fragile.flush();
  };
  kill(); // 1ª morte sem ready
  const readyPage = runPage(fragileView().props.source.html);
  await until(() => readyPage.posted.length, 'renascida pronta');
  fragileView().props.onMessage(message(readyPage.posted[0]));
  fragile.flush(); // o ready zera a conta
  const beforeKill = fragileView().props;
  kill(); // conta 1
  kill(beforeKill, 'onContentProcessDidTerminate'); // iOS: a WebView que já saiu avisa ao ser destruída — ignorar
  kill(); // conta 2
  assert.ok(fragileView() && goneErrors.length === 0, 'um ready no meio zera a conta; aviso atrasado não conta');
  const lastAlive = fragileView().props;
  kill(); // 3ª morte seguida sem ready
  assert.strictEqual(fragileView(), null, 'desistiu: sem 4ª WebView (a morta sai)');
  assert.deepStrictEqual(goneErrors, ['webview_gone'], "onError('webview_gone') para o pai cair no fallback");
  assert.strictEqual(fragile.find('Text').props.children, 'aa bb', 'desistiu: a frase em texto');
  kill(lastAlive, 'onContentProcessDidTerminate'); // a morta ainda avisa ao ser destruída
  assert.ok(fragileView() === null && goneErrors.length === 1, 'depois de desistir, aviso atrasado não faz nada');
  fragile.unmount();
  // morte com o app em segundo plano (o Android mata o processo): a WebView morta sai, espera o app voltar e não
  // conta para o teto
  const sleeperErrors = [];
  const sleeper = app.mount(NativeScene, { imageUri: 'data:image/jpeg;base64,QUJD', phrase: 'aa bb', onError: (code) => sleeperErrors.push(code) });
  await tick();
  sleeper.flush();
  const sleeperKey = sleeper.find('WebView').key;
  RN.AppState.currentState = 'background';
  sleeper.find('WebView').props.onRenderProcessGone({ nativeEvent: {} });
  sleeper.flush();
  assert.strictEqual(sleeper.find('WebView'), null, 'segundo plano: a WebView morta sai e a cena espera');
  RN.AppState.currentState = 'active';
  device.appListeners.forEach((listener) => listener('active'));
  sleeper.flush();
  assert.ok(sleeper.find('WebView') && sleeper.find('WebView').key !== sleeperKey, 'o app voltou: página nova');
  assert.strictEqual(device.appListeners.size, 0, 'acordou: solta o ouvinte do AppState');
  // corrida: o app voltou antes de o efeito se inscrever (nenhum 'change' virá) — acorda mesmo assim
  RN.AppState.currentState = 'background';
  sleeper.find('WebView').props.onRenderProcessGone({ nativeEvent: {} });
  RN.AppState.currentState = 'active';
  sleeper.flush();
  assert.ok(sleeper.find('WebView'), 'voltou antes do efeito: acorda sem esperar evento');
  for (let i = 0; i < 2; i++) {
    sleeper.find('WebView').props.onRenderProcessGone({ nativeEvent: {} });
    sleeper.flush();
  }
  assert.ok(sleeper.find('WebView') && sleeperErrors.length === 0, 'a morte em segundo plano não contou');
  sleeper.unmount();

  // 16) app: gravador numa WebView oculta; o vídeo volta em pedaços { type: 'chunk', index, total, data } e
  //     { type: 'done', mimeType }, é remontado igual e gravado em Paths.cache/celeste-share-<ts>.mp4|webm
  const { default: NativeRecorder, collectVideo } = loadWith('components/cenaViva/CenaVivaRecorder.js', mocks);
  const recorderRef = { current: null };
  const recorder = app.mount(NativeRecorder, {}, recorderRef);
  assert.strictEqual(recorder.find('WebView'), null, 'sem gravação, sem WebView');
  const job = { imageUri: 'data:image/jpeg;base64,QUJD', phrase: 'aa bb', linkText: 'celeste.app' };
  const payload = require('crypto').randomBytes(1300000); // ~1,7 MB em base64 = 4 pedaços de 512 KB
  async function recordOnPage(pageExtra) {
    const pending = recorderRef.current.record(job);
    recorder.flush();
    const hidden = recorder.find('WebView');
    assert.ok(hidden, 'gravando: WebView oculta montada');
    const studio = runPage(hidden.props.source.html, { ...fastClock(), ...pageExtra });
    await until(() => studio.posted.some((sent) => sent.type === 'done' || sent.type === 'error'), 'gravação');
    studio.posted.forEach((sent) => hidden.props.onMessage(message(sent)));
    recorder.flush();
    return { pending, studio, hidden };
  }
  const mp4 = await recordOnPage({ MediaRecorder: recorderClass((mime) => mime.startsWith('video/mp4'), payload) });
  const chunks = mp4.studio.posted.filter((sent) => sent.type === 'chunk');
  assert.ok(chunks.length === 4, `4 pedaços (veio ${chunks.length})`);
  chunks.forEach((sent, i) => {
    assert.deepStrictEqual(Object.keys(sent).sort(), ['data', 'index', 'total', 'type'], 'pedaço { type, index, total, data }');
    assert.ok(sent.index === i && sent.total === 4 && sent.data.length <= 512 * 1024, 'pedaços em ordem, até 512 KB');
  });
  assert.deepStrictEqual(mp4.studio.posted[mp4.studio.posted.length - 1], { type: 'done', mimeType: 'video/mp4;codecs=avc1.42E01E' });
  const filmed = words(mp4.studio.page.made[0].calls);
  assert.ok(filmed.includes('bb') && filmed.includes('Celeste') && filmed.includes('celeste.app'), 'frase, assinatura e link no vídeo');
  assert.ok(drewImage(firstFrame(mp4.studio.page.made[0].calls)), 'o vídeo já começa com a imagem (gravou depois de carregar)');
  const mp4Video = await mp4.pending;
  assert.match(mp4Video.uri, /^file:\/\/\/cache\/celeste-share-\d+\.mp4$/, 'mp4 no cache do app');
  assert.strictEqual(mp4Video.mimeType, 'video/mp4', 'mime sem codecs (o filtro do Android casa video/mp4)');
  const saved = written.find((file) => file.uri === mp4Video.uri);
  assert.strictEqual(saved.content, payload.toString('base64'), 'vídeo remontado igual ao gravado');
  assert.deepStrictEqual(saved.options, { encoding: 'base64' });
  assert.strictEqual(recorder.find('WebView'), null, 'terminou: a WebView oculta sai');
  const webm = await recordOnPage({ MediaRecorder: recorderClass((mime) => mime.startsWith('video/webm')) });
  const webmVideo = await webm.pending;
  assert.ok(/\.webm$/.test(webmVideo.uri) && webmVideo.mimeType === 'video/webm', 'só webm: .webm e video/webm');
  const unsupported = await recordOnPage({});
  assert.deepStrictEqual(unsupported.studio.posted, [{ type: 'error', code: 'recorder_unsupported' }]);
  await assert.rejects(unsupported.pending, (error) => error.code === 'recorder_unsupported', 'sem gravador: a tela oferece o cartão');
  // ocupado: uma gravação por vez
  const first = recorderRef.current.record(job);
  await assert.rejects(recorderRef.current.record(job), (error) => error.code === 'recorder_busy');
  recorder.unmount(); // fechou a tela no meio: a promessa não fica pendurada
  await assert.rejects(first, (error) => error.code === 'recorder_cancelled');
  // a WebView travou: desiste com recorder_timeout e solta a WebView
  const stuckRef = { current: null };
  const stuckRecorder = app.mount(NativeRecorder, {}, stuckRef);
  const realSetTimeout = global.setTimeout;
  const timers = [];
  global.setTimeout = (fn, ms) => timers.push({ fn, ms }) && {};
  let stuck;
  try {
    stuck = stuckRef.current.record(job);
  } finally {
    global.setTimeout = realSetTimeout;
  }
  stuckRecorder.flush();
  assert.ok(stuckRecorder.find('WebView') && timers.length === 1 && timers[0].ms >= 20000, 'prazo para a WebView responder');
  timers[0].fn();
  await assert.rejects(stuck, (error) => error.code === 'recorder_timeout');
  stuckRecorder.flush();
  assert.strictEqual(stuckRecorder.find('WebView'), null, 'prazo vencido: a WebView sai');
  const crashed = stuckRef.current.record(job); // a WebView não carregou a página
  stuckRecorder.flush();
  stuckRecorder.find('WebView').props.onError();
  await assert.rejects(crashed, (error) => error.code === 'recorder_error', 'WebView com erro: rejeita');
  stuckRecorder.flush();
  assert.strictEqual(stuckRecorder.find('WebView'), null, 'WebView com erro: sai');
  // o processo da WebView morreu no meio: rejeita na hora (sem esperar os 30 s) e solta a WebView
  for (const gone of ['onRenderProcessGone', 'onContentProcessDidTerminate']) {
    const dying = stuckRef.current.record(job);
    stuckRecorder.flush();
    stuckRecorder.find('WebView').props[gone]({ nativeEvent: {} });
    await assert.rejects(dying, (error) => error.code === 'recorder_error', `${gone}: rejeita na hora`);
    stuckRecorder.flush();
    assert.strictEqual(stuckRecorder.find('WebView'), null, `${gone}: a WebView sai`);
  }
  // pedaço faltando ou mime estranho = erro, nunca um arquivo corrompido
  for (const done of [{ type: 'done', mimeType: 'video/mp4' }, { type: 'done', mimeType: 'image/png' }]) {
    const broken = { parts: [], total: 0 };
    collectVideo(broken, { type: 'chunk', index: 1, total: 2, data: 'QUJD' });
    if (done.mimeType === 'image/png') collectVideo(broken, { type: 'chunk', index: 0, total: 2, data: 'QUJD' });
    assert.throws(() => collectVideo(broken, done), (error) => error.code === 'recorder_error', `rejeita ${done.mimeType}`);
  }
  // disco cheio ao gravar: o celeste-share-* pela metade é apagado antes de o erro subir
  const filesBefore = shareFiles().length;
  device.diskFull = true;
  assert.throws(() => collectVideo({ parts: ['QUJD'], total: 1 }, { type: 'done', mimeType: 'video/mp4' }), /ENOSPC/);
  device.diskFull = false;
  assert.strictEqual(shareFiles().length, filesBefore, 'disco cheio: nenhum arquivo pela metade no cache');

  // 17) site: <canvas> real (720×900 ou 720×1280, o CSS só escala); data-active marca a única cena animada
  const site = fakeReact(hosts);
  const webRN = { ...RN, Platform: { ...RN.Platform, OS: 'web' } };
  const webMocks = { ...mocks, react: site.React, 'react/jsx-runtime': site.jsxRuntime, 'react-native': webRN };
  const { default: WebScene } = loadWith('components/cenaViva/CenaViva.web.js', webMocks);
  const media = new Set(); // ouvintes de prefers-reduced-motion
  const browser = fakeWindow({
    Image: FakeImage,
    matchMedia: () => ({
      matches: !!browser.reduce,
      addEventListener: (type, listener) => media.add(listener),
      removeEventListener: (type, listener) => media.delete(listener),
    }),
  });
  global.window = browser;
  try {
    const webReady = [];
    const card = site.mount(WebScene, { imageUri: blobUri, phrase: 'aa bb', onReady: (uri) => webReady.push(uri) });
    const canvasNode = card.find('canvas');
    assert.ok(canvasNode.props.width === 720 && canvasNode.props.height === 900, '4:5 em 720×900');
    assert.strictEqual(card.tree.props.testID, 'cena-viva');
    assert.ok(card.tree.props.accessibilityRole === 'image' && card.tree.props.accessibilityLabel === 'aa bb', 'leitor de tela lê a frase');
    assert.strictEqual(flat(card.tree.props.style).aspectRatio, 4 / 5, 'sem style, o card tem altura própria (4:5)');
    assert.strictEqual(card.tree.props.dataSet.active, 'false', 'antes da imagem carregar, nada anima');
    await tick();
    card.flush();
    const paper = canvasNode.props.ref.current;
    assert.deepStrictEqual(webReady, [blobUri], 'onReady(uri) quando o primeiro quadro saiu');
    // troca de cena antes de a imagem velha carregar: o load atrasado da velha não chama onReady nem pinta
    const swaps = [];
    const swapping = site.mount(WebScene, { imageUri: 'blob:http://localhost/old', phrase: 'aa', active: false, onReady: (uri) => swaps.push(uri) });
    swapping.update({ imageUri: 'blob:http://localhost/new' });
    await tick();
    swapping.flush();
    assert.deepStrictEqual(swaps, ['blob:http://localhost/new'], 'onReady só com a imagem que pintou');
    swapping.unmount();
    assert.ok(drewImage(paper.calls), 'desenha a imagem carregada no canvas');
    assert.strictEqual(card.tree.props.dataSet.active, 'true', 'ativa (padrão): data-active=true');
    assert.strictEqual(browser.frames.length, 1, 'ativa: laço de requestAnimationFrame');
    card.update({ active: false });
    assert.strictEqual(card.tree.props.dataSet.active, 'false', 'pôster: data-active=false');
    assert.deepStrictEqual(browser.cancelled, [1], 'pôster: o laço para');
    paper.calls.length = 0;
    card.update({ caption: { text: 'cc dd', progress: 1 } });
    assert.deepStrictEqual(words(paper.calls), ['cc', 'dd'], 'legenda nova aparece já, parada');
    assert.strictEqual(card.tree.props.accessibilityLabel, 'cc dd', 'leitor de tela lê a legenda');
    paper.calls.length = 0;
    card.update({ caption: undefined });
    assert.deepStrictEqual(words(paper.calls), ['aa', 'bb'], 'legenda retirada: a frase volta à tela');
    assert.strictEqual(card.tree.props.accessibilityLabel, 'aa bb', 'legenda retirada: o rótulo volta a ser a frase');
    paper.calls.length = 0;
    card.update({ caption: { text: '  ', progress: 1 } });
    assert.ok(words(paper.calls).length === 0 && card.tree.props.accessibilityLabel === 'aa bb', 'legenda só de espaços não apaga a frase');
    // legenda retirada enquanto a cena nova carrega: a cena nova nasce com a frase dela (na intro, a frase espera
    // o sol; uma legenda por cima a mostraria antes)
    const intro = site.mount(WebScene, { imageUri: blobUri, phrase: 'aa bb', mode: 'intro', active: false, caption: { text: 'cc dd', progress: 1 } });
    await tick();
    intro.flush();
    intro.update({ phrase: 'ee ff' }); // cena nova carregando
    intro.update({ caption: undefined });
    const introPaper = intro.find('canvas').props.ref.current;
    introPaper.calls.length = 0;
    await tick();
    intro.flush();
    assert.ok(drewImage(introPaper.calls), 'cena nova desenhada');
    assert.deepStrictEqual(words(introPaper.calls), [], 'intro em t=0: a frase nova ainda espera o sol');
    intro.unmount();
    card.update({ active: true });
    assert.strictEqual(browser.frames.length, 2, 'volta a animar');
    // ligou "reduzir movimento" no sistema com a cena tocando: para na hora e volta como imagem parada
    assert.strictEqual(media.size, 1, 'um ouvinte de reduzir movimento por card');
    browser.reduce = true;
    media.forEach((listener) => listener({ matches: true }));
    card.flush();
    assert.strictEqual(card.tree.props.dataSet.active, 'false', 'reduzir movimento ligado: nada anima');
    assert.deepStrictEqual(browser.cancelled, [1, 2], 'reduzir movimento ligado: o laço para');
    await tick();
    card.flush();
    assert.strictEqual(browser.frames.length, 2, 'reduzir movimento ligado: não volta a animar');
    browser.reduce = false;
    card.unmount();
    assert.strictEqual(media.size, 0, 'saiu da tela: solta o ouvinte');
    // saiu da tela tocando: o laço para e quadro atrasado não pinta
    const tallCard = site.mount(WebScene, { imageUri: blobUri, format: '9:16' });
    assert.ok(tallCard.find('canvas').props.height === 1280, '9:16 em 720×1280');
    assert.strictEqual(flat(tallCard.tree.props.style).aspectRatio, 9 / 16, '9:16 tem altura própria de 9:16');
    await tick();
    tallCard.flush();
    const tallPaper = tallCard.find('canvas').props.ref.current;
    const scheduled = browser.frames.length;
    tallCard.unmount();
    assert.ok(scheduled === 3 && browser.cancelled.includes(scheduled), 'saiu da tela: o laço para');
    tallPaper.calls.length = 0;
    browser.frames.forEach((frame) => frame());
    assert.strictEqual(tallPaper.calls.length, 0, 'saiu da tela: quadro atrasado não pinta');
    // reduzir movimento (prefers-reduced-motion): imagem parada e nenhuma cena ativa
    browser.reduce = true;
    const calmCard = site.mount(WebScene, { imageUri: blobUri, phrase: 'aa' });
    await tick();
    calmCard.flush();
    assert.strictEqual(calmCard.tree.props.dataSet.active, 'false', 'reduzir movimento: nenhuma cena ativa');
    assert.strictEqual(browser.frames.length, 3, 'reduzir movimento: não anima');
    assert.strictEqual(ops(calmCard.find('canvas').props.ref.current.calls, 'drawImage').length, 1, 'um único drawImage');
    browser.reduce = false;
    calmCard.unmount();
    const squareCard = site.mount(WebScene, { imageUri: blobUri, style: { aspectRatio: 1 } });
    assert.strictEqual(flat(squareCard.tree.props.style).aspectRatio, 1, 'o style de quem chama vence');
    squareCard.unmount();
    // imagem que não carrega: avisa quem chama (onError) e a frase continua visível, em texto sobre o fundo
    const webFailures = [];
    const brokenCard = site.mount(WebScene, {
      imageUri: 'blob:http://localhost/broken',
      phrase: 'aa bb',
      onError: (code) => webFailures.push(code),
    });
    assert.strictEqual(brokenCard.find('Text'), null, 'antes do erro, nada de texto por cima');
    await tick();
    brokenCard.flush();
    assert.deepStrictEqual(webFailures, ['image_error'], "onError('image_error')");
    assert.strictEqual(brokenCard.find('Text').props.children, 'aa bb', 'a frase aparece em texto (não some)');
    assert.strictEqual(brokenCard.tree.props.dataSet.active, 'false', 'imagem com erro: nada anima');
    // C) texto de reserva sem cortar: até 5 linhas, ancorado no card com respiro; frase longa encolhe como a da cena
    //    (5% por vez, até 60%) na largura do card; texto enorme fica em 60% e o numberOfLines corta com "…"
    assert.strictEqual(brokenCard.find('Text').props.numberOfLines, 5, 'texto de reserva: até 5 linhas');
    const webBox = flat(brokenCard.where((node) => node.props.testID === 'cena-viva-reserva').props.style);
    assert.ok(webBox.position === 'absolute' && webBox.top === 0 && webBox.bottom === 0 && webBox.padding > 0, 'ancorado com respiro');
    assert.strictEqual(flat(brokenCard.find('Text').props.style).fontSize, 18, 'frase curta: tamanho cheio');
    brokenCard.unmount();
    const fallbackSizeFor = async (text, uri) => {
      const broken = site.mount(WebScene, { imageUri: uri, phrase: text });
      broken.tree.props.onLayout({ nativeEvent: { layout: { width: 360, height: 450 } } });
      await tick();
      broken.flush();
      const size = flat(broken.find('Text').props.style).fontSize;
      broken.unmount();
      return size;
    };
    assert.strictEqual(await fallbackSizeFor('aa bb', 'blob:http://localhost/broken-short'), 18, 'frase curta medida: tamanho cheio');
    const longFallback = await fallbackSizeFor(longPhrase, 'blob:http://localhost/broken-long');
    assert.ok(longFallback < 18 && longFallback > 18 * 0.6, `frase longa: a fonte encolhe só até caber (${longFallback}px)`);
    assert.strictEqual(await fallbackSizeFor(endless, 'blob:http://localhost/broken-huge'), 10.8, 'texto enorme: para em 60%');
    // B) falhou uma vez e a mesma imagem carregou depois (a rede voltou): o texto de reserva sai de cima da cena
    const flaky = site.mount(WebScene, { imageUri: 'blob:http://localhost/flaky', phrase: 'aa bb' });
    await tick();
    flaky.flush();
    assert.ok(flaky.find('Text'), '1ª tentativa falhou: texto de reserva');
    flaky.update({ phrase: 'cc dd' }); // cena recriada com a mesma imagem
    await tick();
    flaky.flush();
    assert.strictEqual(flaky.find('Text'), null, 'carregou: sem texto de reserva por cima da cena viva');
    assert.strictEqual(flaky.tree.props.dataSet.active, 'true', 'carregou: a cena anima');
    flaky.unmount();
    // Safari ≤ 13: MediaQueryList só com addListener/removeListener
    const legacy = new Set();
    global.window = fakeWindow({
      Image: FakeImage,
      matchMedia: () => ({
        matches: false,
        addListener: (listener) => legacy.add(listener),
        removeListener: (listener) => legacy.delete(listener),
      }),
    });
    const oldSafari = site.mount(WebScene, { imageUri: blobUri });
    assert.strictEqual(legacy.size, 1, 'Safari antigo: ouve pelo addListener');
    await tick();
    oldSafari.flush();
    assert.strictEqual(oldSafari.tree.props.dataSet.active, 'true');
    legacy.forEach((listener) => listener({ matches: true }));
    oldSafari.flush();
    assert.strictEqual(oldSafari.tree.props.dataSet.active, 'false', 'Safari antigo: reduzir movimento ligado para');
    oldSafari.unmount();
    assert.strictEqual(legacy.size, 0, 'Safari antigo: solta pelo removeListener');

    // 18) site: gravador no próprio navegador devolve um File (mime sem codecs) para o navigator.share
    const { default: WebRecorder } = loadWith('components/cenaViva/CenaVivaRecorder.web.js', webMocks);
    class BrowserFile {
      constructor(parts, name, fileOptions) {
        Object.assign(this, { parts, name, type: fileOptions.type });
      }
    }
    const studioRef = { current: null };
    site.mount(WebRecorder, {}, studioRef);
    const record = async (support) => {
      global.window = fakeWindow({ Image: FakeImage, File: BrowserFile, Blob, MediaRecorder: support && recorderClass(support), ...fastClock() });
      return studioRef.current.record({ imageUri: blobUri, phrase: 'aa', linkText: 'celeste.app' });
    };
    const shared = await record((mime) => mime.startsWith('video/mp4'));
    assert.strictEqual(shared.mimeType, 'video/mp4', 'mime sem codecs');
    assert.match(shared.file.name, /^celeste-share-\d+\.mp4$/);
    assert.ok(shared.file.type === 'video/mp4' && shared.file.parts[0].size === 3, 'File com o vídeo gravado');
    assert.ok(drewImage(firstFrame(global.window.made[0].calls)), 'o vídeo já começa com a imagem (gravou depois de carregar)');
    const sharedWebm = await record((mime) => mime.startsWith('video/webm'));
    assert.ok(/\.webm$/.test(sharedWebm.file.name) && sharedWebm.mimeType === 'video/webm', 'só webm: .webm');
    await assert.rejects(record(null), (error) => error.code === 'recorder_unsupported', 'sem gravador: recorder_unsupported');
    global.window = fakeWindow({ Image: FakeImage });
    await assert.rejects(
      studioRef.current.record({ imageUri: '', phrase: 'aa' }),
      (error) => error.code === 'image_error',
      'imagem que não carrega: image_error'
    );
    // como no app: uma gravação por vez, e erro sem código de texto (DOMException do MediaRecorder) = recorder_error
    const studioWindow = (MediaRecorder) => fakeWindow({ Image: FakeImage, File: BrowserFile, Blob, MediaRecorder, ...fastClock() });
    global.window = studioWindow(recorderClass((mime) => mime.startsWith('video/mp4')));
    const firstShare = studioRef.current.record({ imageUri: blobUri, phrase: 'aa' });
    await assert.rejects(studioRef.current.record({ imageUri: blobUri, phrase: 'aa' }), (error) => error.code === 'recorder_busy');
    await firstShare;
    class BrokenRecorder {
      static isTypeSupported() {
        return true;
      }
      constructor() {
        throw Object.assign(new Error('NotSupportedError'), { code: 9 });
      }
    }
    global.window = studioWindow(BrokenRecorder);
    await assert.rejects(
      studioRef.current.record({ imageUri: blobUri, phrase: 'aa' }),
      (error) => error.code === 'recorder_error',
      'erro sem código de texto vira recorder_error'
    );
    // fechou a tela no meio da gravação: a promessa não fica pendurada
    const leavingRef = { current: null };
    const leaving = site.mount(WebRecorder, {}, leavingRef);
    global.window = studioWindow(recorderClass(() => true));
    const abandoned = leavingRef.current.record({ imageUri: blobUri, phrase: 'aa' });
    leaving.unmount();
    await assert.rejects(abandoned, (error) => error.code === 'recorder_cancelled', 'site: fechou a tela, recorder_cancelled');
  } finally {
    delete global.window;
  }

  // 19) cena viva nos cards. GradientCover só monta a camada viva (CoverScene) quando a cena é querida: capa parada
  //     nem assina o estado do app. CoverScene: sem imagem pessoal, a cena pronta das respostas — com o rótulo honesto
  //     depois de pintar, no pé do card; com a imagem dela, a pessoal (sem rótulo). A frase não vai para a cena, o véu
  //     fica por cima dela, e qualquer erro (ou falha ao preparar a imagem) avisa a capa: imagem parada até o card sair.
  const sceneFiles = Object.fromEntries(
    ['home', 'city', 'beach', 'countryside', 'abroad', 'traveling', 'neutral'].flatMap((place) =>
      ['Love', 'Wealth', 'Career', 'Health', 'Confidence', 'Peace'].map((area) => [
        `../assets/scenes/${place}-${area}.jpg`,
        `${place}-${area}`,
      ])
    )
  );
  const appState = { profile: { dreamLocation: 'Na praia ou no litoral' } };
  const personalFiles = {}; // visualKey → arquivo da imagem pessoal no aparelho
  const esDefault = (value) => ({ __esModule: true, default: value });
  // como o de verdade: no render em que a chave muda ainda devolve a imagem anterior; depois null; depois a nova
  const personalVisualMock = {
    usePersonalVisual(key) {
      const [uri, setUri] = app.React.useState(null);
      app.React.useEffect(() => {
        let active = true;
        setUri(null);
        if (key && personalFiles[key]) Promise.resolve().then(() => active && setUri(personalFiles[key]));
        return () => {
          active = false;
        };
      }, [key]);
      return uri;
    },
  };
  // a cena pega a própria imagem pessoal (acquire por chave) e a libera quando outra entra ou a cena sai; as chaves
  // 'k-lenta*' só abrem quando o teste mandar (openVisual)
  const releasedVisuals = [];
  const slowVisuals = {};
  const openVisual = (key) => slowVisuals[key]({ uri: `file:///document/${key}.jpg`, release: () => releasedVisuals.push(key) });
  const visualStorageMock = {
    acquirePersonalVisual: async (key) =>
      key.startsWith('k-lenta')
        ? new Promise((resolve) => {
            slowVisuals[key] = resolve;
          })
        : personalFiles[key]
        ? { uri: personalFiles[key], release: () => releasedVisuals.push(key) }
        : null,
  };
  let appReads = 0; // quantas vezes alguém assinou o estado do app
  const READY_LABEL = 'Cena inspirada nas suas respostas';
  const coverMocks = {
    ...mocks,
    ...sceneFiles,
    'expo-image': { Image: 'Image' },
    'expo-linear-gradient': { LinearGradient: 'LinearGradient' },
    '@expo/vector-icons': { Ionicons: 'Ionicons' },
    '../ui/theme': { useTheme: () => ({ accents: ['#B85FC8', '#5F8BC8', '#C8A25F'], text: '#111', textMuted: '#555' }) },
    '../context/AppContext': {
      useApp: () => {
        appReads += 1;
        return { state: appState };
      },
    },
    '../utils/usePersonalVisual': personalVisualMock,
    '../services/personalVisualStorage': visualStorageMock,
    '../utils/useT': { useT: () => ({ t: (entry) => entry.pt, lang: 'pt' }) },
    './cenaViva/CenaViva': esDefault('CenaViva'),
    './NarratedScene': esDefault('NarratedScene'),
    './CoverScene': { ...esDefault('CoverScene'), ReadySceneLabel: 'ReadySceneLabel' },
  };
  const { default: GradientCover } = loadWith('components/GradientCover.js', coverMocks);
  const { default: CoverScene } = loadWith('components/CoverScene.js', coverMocks);
  const coverOf = (props) => app.mount(GradientCover, { accent: 0, ...props });
  const typed = (type) => (tree) => tree.where((node) => node.type === type);
  const layerOf = typed('CoverScene');
  const liveOf = typed('CenaViva');
  const labelOf = (tree) => tree.where((node) => node.type === 'Text' && node.props.children === READY_LABEL);
  const settle = async (tree, check, label) =>
    until(() => {
      tree.flush();
      return check(tree);
    }, label);
  // camadas na ordem de pintura (a de baixo primeiro)
  const layers = (tree) => [].concat(tree.tree.props.children).flat(Infinity).filter(Boolean);
  const isVeil = (layer) =>
    [].concat(layer && layer.props && layer.props.children).flat(Infinity).some((child) => {
      const style = child && child.props ? flat(child.props.style) : {};
      return style.backgroundColor === 'rgba(5,12,22,0.34)';
    });
  const veilAt = (tree) => layers(tree).findIndex(isVeil);

  // leituras da imagem para a WebView (no aparelho cada uma é um base64 de até ~3,4 MB)
  const sceneReads = [];
  const realBase64 = DeviceFile.prototype.base64;
  let finishSlowRead = null; // a leitura de 'leitura-lenta' só termina quando o teste mandar
  DeviceFile.prototype.base64 = function spiedBase64() {
    sceneReads.push(this.uri);
    if (this.uri.includes('quebrada')) return Promise.reject(new Error('arquivo ilegível'));
    if (this.uri.includes('leitura-lenta')) {
      return new Promise((resolve) => {
        finishSlowRead = () => resolve(`b64(${this.uri})`);
      });
    }
    return realBase64.call(this);
  };

  // a capa: parada não monta camada viva nem assina o estado do app; em foco, a camada viva por cima do véu da
  // imagem parada e por baixo do texto do card; erro da cena = imagem parada até o card sair (a voz ainda mostra)
  personalFiles['k-still'] = 'file:///document/still.jpg';
  const requestsBefore = assetRequests.length;
  appReads = 0;
  const staticCover = coverOf({ visualKey: 'k-still', sceneCategory: 'Love' });
  await tick();
  staticCover.flush();
  assert.strictEqual(layerOf(staticCover), null, 'sem live: sem camada viva');
  assert.strictEqual(typed('Image')(staticCover).props.source.uri, 'file:///document/still.jpg', 'sem live: a imagem parada');
  // no celular uma camada sem estilo de preenchimento fica 0×0 e some sem erro (absoluteFillObject saiu do RN 0.86:
  // o cartão da Cena-Âncora ficava branco, emulador Android 18/11/2026)
  const fills = (style) => {
    const s = flat(style);
    return s.position === 'absolute' && s.top === 0 && s.right === 0 && s.bottom === 0 && s.left === 0;
  };
  assert.ok(fills(typed('Image')(staticCover).props.style), 'a imagem parada cobre o card inteiro');
  const staticVeil = layers(staticCover).find(isVeil);
  assert.ok(staticVeil && fills(staticVeil.props.style), 'o véu cobre o card inteiro');
  assert.ok(assetRequests.length === requestsBefore && sceneReads.length === 0, 'sem live: a imagem da cena nem é preparada');
  assert.strictEqual(appReads, 0, 'capa parada não assina o estado do app');
  staticCover.unmount();
  const liveCover = coverOf({ live: true, visualKey: 'k-still', sceneCategory: 'Love', children: 'texto do card' });
  const coverLayer = layerOf(liveCover);
  assert.ok(
    coverLayer && coverLayer.props.visualKey === 'k-still' && coverLayer.props.sceneCategory === 'Love' && !coverLayer.props.narration,
    'em foco: a camada viva com a chave e a categoria do card'
  );
  const coverOrder = layers(liveCover);
  assert.ok(
    coverOrder.indexOf(coverLayer) > veilAt(liveCover) && coverOrder.indexOf(coverLayer) < coverOrder.indexOf('texto do card'),
    'a camada viva por cima do véu da imagem parada e por baixo do texto do card'
  );
  assert.ok(isVeil(coverLayer.props.veil), 'a camada leva o véu para pôr sobre a cena');
  const sceneVeil = coverLayer.props.veil;
  coverLayer.props.onFailed();
  liveCover.flush();
  assert.strictEqual(layerOf(liveCover), null, 'erro da cena: volta à imagem parada');
  liveCover.update({ live: false });
  liveCover.update({ live: true });
  assert.strictEqual(layerOf(liveCover), null, 'depois do erro, o card não tenta de novo enquanto existir');
  liveCover.update({ narration: { text: 'aa', progress: 0, active: true } });
  assert.strictEqual(layerOf(liveCover).props.narration.text, 'aa', 'mas a voz tocando ainda mostra as palavras');
  liveCover.unmount();
  // capa reaproveitada (a AffirmationsScreen troca de afirmação na mesma capa): o erro vale só para aquela imagem —
  // outra imagem pessoal ou outra cena pronta tenta a cena viva de novo
  const reusedCover = coverOf({ live: true, visualKey: 'k-a', sceneCategory: 'Love' });
  layerOf(reusedCover).props.onFailed();
  reusedCover.flush();
  reusedCover.update({ live: true });
  assert.strictEqual(layerOf(reusedCover), null, 'a mesma imagem que falhou continua parada');
  reusedCover.update({ visualKey: 'k-b' });
  assert.ok(layerOf(reusedCover), 'outra afirmação (outra imagem): a cena viva volta');
  layerOf(reusedCover).props.onFailed();
  reusedCover.flush();
  assert.strictEqual(layerOf(reusedCover), null, 'erro da nova imagem: parada de novo');
  reusedCover.update({ sceneCategory: 'Peace' });
  assert.ok(layerOf(reusedCover), 'outra cena pronta: a cena viva volta');
  reusedCover.unmount();

  // a camada viva (CoverScene) de verdade, com o hook da imagem
  const sceneFailures = [];
  const sceneOf = (props) =>
    app.mount(CoverScene, { veil: sceneVeil, onFailed: () => sceneFailures.push(props.visualKey || 'pronta'), ...props });
  const readySceneLayer = sceneOf({ sceneCategory: 'Love' });
  await settle(readySceneLayer, liveOf, 'cena pronta no card');
  const readyLive = liveOf(readySceneLayer);
  assert.strictEqual(
    readyLive.props.imageUri,
    'data:image/jpeg;base64,b64(file:///cache/scene-beach-Love.jpg)',
    'sem imagem pessoal: a cena pronta das respostas (praia × Amor), em data URI para a WebView'
  );
  assert.ok(readyLive.props.phrase == null && readyLive.props.caption == null, 'a frase não vai para a cena: o texto do card é o único');
  const liveStyle = flat(readyLive.props.style);
  assert.ok(
    liveStyle.position === 'absolute' &&
      liveStyle.top === 0 && liveStyle.right === 0 && liveStyle.bottom === 0 && liveStyle.left === 0 &&
      liveStyle.width === undefined && liveStyle.height === undefined && liveStyle.aspectRatio === 'auto',
    // width/height '100%' numa camada absoluta: no celular o Yoga mede pela área de dentro do padding do card e a
    // cena ficava curta à direita e embaixo (emulador Android, 18/11/2026). Os quatro lados presos cobrem tudo, e o
    // aspectRatio 'auto' (vem por último na mescla do CenaViva) anula o 4:5 dele: na web o CSS daria a ele o lugar
    // do bottom:0 e a cena sairia mais alta que o card
    'a cena cobre o card inteiro pelos quatro lados e anula o 4:5 do CenaViva'
  );
  assert.strictEqual(liveStyle.backgroundColor, 'transparent', 'até pintar, o card mostra o fundo de sempre');
  assert.ok(veilAt(readySceneLayer) < 0 && !labelOf(readySceneLayer), 'antes de pintar: nem véu dobrado nem rótulo');
  readyLive.props.onReady(readyLive.props.imageUri);
  readySceneLayer.flush();
  assert.ok(veilAt(readySceneLayer) > layers(readySceneLayer).indexOf(liveOf(readySceneLayer)), 'pintou: o véu por cima da cena');
  const readyLabel = labelOf(readySceneLayer);
  assert.ok(readyLabel, 'cena pronta: o rótulo honesto "Cena inspirada nas suas respostas"');
  const labelStyle = flat(readyLabel.props.style);
  // o menor respiro do pé entre as capas vivas é 15 px (o cartão da Cena-Âncora na Home; Prática e o player compacto
  // têm 18): o rótulo inteiro cabe nele e não cresce com a fonte do aparelho, então nunca encosta na última linha
  const labelBand = labelStyle.bottom + labelStyle.lineHeight + 2 * (labelStyle.paddingVertical || 0);
  assert.ok(
    labelStyle.position === 'absolute' && labelStyle.fontSize <= 11 && labelBand <= 15 && readyLabel.props.allowFontScaling === false,
    `rótulo pequeno no respiro do pé (≤ 15 px, sem crescer com a fonte), nunca por cima do texto do card (ocupa ${labelBand} px)`
  );
  const pill = /^rgba\((\d+),(\d+),(\d+),(0?\.\d+)\)$/.exec(String(labelStyle.backgroundColor).replace(/\s/g, ''));
  assert.ok(
    pill && Math.max(+pill[1], +pill[2], +pill[3]) <= 40 && +pill[4] >= 0.4 && labelStyle.borderRadius > 0 && labelStyle.right >= 12,
    'rótulo legível sobre qualquer cena: pílula escura translúcida por baixo das letras, longe do canto arredondado'
  );
  // a voz tocou e parou: a cena parada volta como página nova (outra WebView), então véu e rótulo só depois de ela
  // pintar de novo — antes, o véu dobrava sobre o da imagem parada e o rótulo aparecia sem cena
  readySceneLayer.update({ narration: { text: 'Eu escolho a paz', progress: 0.5, active: true } });
  readySceneLayer.update({ narration: null });
  assert.ok(
    liveOf(readySceneLayer) && veilAt(readySceneLayer) < 0 && !labelOf(readySceneLayer),
    'a voz parou: a cena parada recarrega sem véu dobrado nem rótulo até pintar de novo'
  );
  liveOf(readySceneLayer).props.onReady(liveOf(readySceneLayer).props.imageUri);
  readySceneLayer.flush();
  assert.ok(veilAt(readySceneLayer) >= 0 && labelOf(readySceneLayer), 'pintou de novo: o véu e o rótulo voltam');
  readyLive.props.onError('webview_gone');
  assert.deepStrictEqual(sceneFailures, ['pronta'], 'erro da cena: a capa fica sabendo');
  readySceneLayer.unmount();

  personalFiles['k-live'] = 'file:///document/live.jpg';
  const personalScene = sceneOf({ visualKey: 'k-live', sceneCategory: 'Love' });
  await settle(personalScene, liveOf, 'cena pessoal no card');
  assert.strictEqual(
    liveOf(personalScene).props.imageUri,
    'data:image/jpeg;base64,b64(file:///document/live.jpg)',
    'com imagem pessoal: a cena viva usa a dela'
  );
  liveOf(personalScene).props.onReady(liveOf(personalScene).props.imageUri);
  personalScene.flush();
  assert.ok(veilAt(personalScene) >= 0 && !labelOf(personalScene), 'imagem dela: véu, sem o rótulo da cena pronta');
  personalScene.unmount();
  assert.ok(releasedVisuals.includes('k-live'), 'a cena saiu: a imagem que ela pegou é liberada');
  // imagem pessoal ainda abrindo: espera por ela (sem piscar a cena pronta); narrando, as palavras em texto até lá
  const slowScene = sceneOf({ visualKey: 'k-lenta', sceneCategory: 'Love' });
  for (let i = 0; i < 5; i++) await tick();
  slowScene.flush();
  assert.strictEqual(liveOf(slowScene), null, 'imagem pessoal abrindo: sem cena pronta por cima');
  slowScene.update({ narration: { text: 'Eu escolho a paz', progress: 0.2, active: true } });
  const waitingVoice = typed('NarratedScene')(slowScene);
  assert.ok(waitingVoice && !waitingVoice.props.imageUri, 'narrando sem cena ainda: as palavras em texto (a NarratedScene sem imagem)');
  assert.ok(!waitingVoice.props.failed, 'a imagem ainda vem vindo: não é falha (nada de painel escuro piscando a cada play)');
  slowScene.update({ narration: null });
  openVisual('k-lenta');
  await settle(slowScene, liveOf, 'cena da imagem que abriu devagar');
  assert.strictEqual(liveOf(slowScene).props.imageUri, 'data:image/jpeg;base64,b64(file:///document/k-lenta.jpg)');
  slowScene.unmount();
  // a imagem da chave anterior chegou atrasada (o card já trocou): não toma o lugar da atual e é liberada
  personalFiles['k-nova'] = 'file:///document/nova.jpg';
  const lateScene = sceneOf({ visualKey: 'k-lenta-velha', sceneCategory: 'Love' });
  await tick();
  lateScene.flush();
  lateScene.update({ visualKey: 'k-nova' });
  await settle(lateScene, liveOf, 'cena da chave nova');
  openVisual('k-lenta-velha');
  for (let i = 0; i < 5; i++) await tick();
  lateScene.flush();
  assert.strictEqual(liveOf(lateScene).props.imageUri, 'data:image/jpeg;base64,b64(file:///document/nova.jpg)', 'a atrasada não volta');
  assert.ok(releasedVisuals.includes('k-lenta-velha'), 'a imagem atrasada é liberada na hora');
  assert.ok(!sceneReads.includes('file:///document/k-lenta-velha.jpg'), 'e nem é lida (no aparelho, um base64 de até ~3,4 MB)');
  // a leitura da imagem anterior terminou depois da troca: também não volta
  personalFiles['k-leitura'] = 'file:///document/leitura-lenta.jpg';
  lateScene.update({ visualKey: 'k-leitura' });
  await until(() => !!finishSlowRead, 'leitura lenta começou');
  lateScene.update({ visualKey: 'k-nova' });
  await settle(lateScene, liveOf, 'cena da chave nova de novo');
  finishSlowRead();
  for (let i = 0; i < 5; i++) await tick();
  lateScene.flush();
  assert.strictEqual(liveOf(lateScene).props.imageUri, 'data:image/jpeg;base64,b64(file:///document/nova.jpg)', 'leitura atrasada não volta');
  lateScene.unmount();
  // a chave existe mas o arquivo sumiu (o navegador limpou o armazenamento): também é "sem imagem pessoal"
  const missingScene = sceneOf({ visualKey: 'k-sumiu', sceneCategory: 'Love' });
  await settle(missingScene, liveOf, 'cena pronta no lugar da imagem que sumiu');
  assert.strictEqual(liveOf(missingScene).props.imageUri, 'data:image/jpeg;base64,b64(file:///cache/scene-beach-Love.jpg)');
  liveOf(missingScene).props.onReady(liveOf(missingScene).props.imageUri);
  missingScene.flush();
  assert.ok(labelOf(missingScene), 'imagem que sumiu: cena pronta, com o rótulo');
  missingScene.unmount();
  // o card da vez trocou (chave e categoria juntas), parado: a cena anterior sai na hora (o conteúdo anterior não
  // fica na tela); só a imagem da chave atual vira cena; a anterior é liberada quando a nova entra
  personalFiles['k-a'] = 'file:///document/a.jpg';
  personalFiles['k-b'] = 'file:///document/b.jpg';
  const swapLayer = sceneOf({ visualKey: 'k-a', sceneCategory: 'Love' });
  const showing = (name) => (tree) => liveOf(tree) && liveOf(tree).props.imageUri.includes(name);
  await settle(swapLayer, showing('a.jpg'), 'cena da 1ª afirmação');
  sceneReads.length = 0;
  swapLayer.update({ visualKey: 'k-b', sceneCategory: 'Wealth' });
  assert.strictEqual(liveOf(swapLayer), null, 'parado, trocando: a cena do conteúdo anterior sai na hora');
  await settle(swapLayer, showing('b.jpg'), 'cena da 2ª afirmação');
  assert.deepStrictEqual(sceneReads, ['file:///document/b.jpg'], 'só a imagem da afirmação atual vira cena');
  assert.ok(releasedVisuals.includes('k-a') && !releasedVisuals.includes('k-b'), 'a imagem anterior é liberada, a atual não');
  swapLayer.unmount();
  // narrando (o player troca para a 2ª imagem no meio da fala): a cena anterior fica até a nova entrar, sem buraco, e
  // a imagem dela só é liberada quando a nova entra (ainda está na tela)
  personalFiles['k-voz-1'] = 'file:///document/voz-1.jpg';
  personalFiles['k-voz-2'] = 'file:///document/voz-2.jpg';
  const narratedShowing = (name) => (tree) => {
    const narratedLayer = typed('NarratedScene')(tree);
    return !!narratedLayer && !!narratedLayer.props.imageUri && narratedLayer.props.imageUri.includes(name);
  };
  const voiceSwap = sceneOf({ visualKey: 'k-voz-1', sceneCategory: 'Love', narration: { text: 'aa bb', progress: 0.5, active: true } });
  await settle(voiceSwap, narratedShowing('voz-1.jpg'), 'cena narrada da 1ª imagem');
  voiceSwap.update({ visualKey: 'k-voz-2' });
  assert.ok(
    narratedShowing('voz-1.jpg')(voiceSwap) && !releasedVisuals.includes('k-voz-1'),
    'narrando, trocando: a cena anterior fica na tela até a nova'
  );
  await settle(voiceSwap, narratedShowing('voz-2.jpg'), 'cena narrada da 2ª imagem');
  assert.ok(releasedVisuals.includes('k-voz-1') && !releasedVisuals.includes('k-voz-2'), 'narrando: a anterior é liberada quando a nova entra');
  voiceSwap.unmount();
  // preparar a imagem falhou (arquivo ilegível): a capa fica sabendo (nada calado); narrando, as palavras em texto
  personalFiles['k-quebrada'] = 'file:///document/quebrada.jpg';
  sceneFailures.length = 0;
  const brokenLayer = sceneOf({ visualKey: 'k-quebrada', sceneCategory: 'Love' });
  await settle(brokenLayer, () => sceneFailures.length > 0, 'falha ao preparar a imagem');
  assert.deepStrictEqual(sceneFailures, ['k-quebrada'], 'falha ao preparar a cena: a capa volta à imagem parada');
  brokenLayer.update({ narration: { text: 'aa', progress: 0, active: true } });
  assert.ok(!typed('NarratedScene')(brokenLayer).props.imageUri, 'sem cena possível: a voz mostra as palavras em texto');
  assert.strictEqual(typed('NarratedScene')(brokenLayer).props.failed, true, 'falha de verdade ao preparar: a NarratedScene sabe (painel do texto inteiro)');
  brokenLayer.unmount();
  // narrando: a NarratedScene com a imagem, as palavras e o play/pausa; cena pronta = rótulo; erro dela avisa a capa
  // e o rótulo sai (a NarratedScene passa a mostrar o texto)
  sceneFailures.length = 0;
  const voiceScene = sceneOf({ sceneCategory: 'Love', narration: { text: 'Eu escolho a paz', progress: 0.5, active: true } });
  await settle(voiceScene, (tree) => typed('NarratedScene')(tree) && typed('NarratedScene')(tree).props.imageUri, 'narração no card');
  const voiceLayer = typed('NarratedScene')(voiceScene);
  assert.ok(!liveOf(voiceScene), 'narrando: uma cena só, a da narração');
  assert.ok(
    voiceLayer.props.imageUri === 'data:image/jpeg;base64,b64(file:///cache/scene-beach-Love.jpg)' &&
      voiceLayer.props.text === 'Eu escolho a paz' &&
      voiceLayer.props.progress === 0.5 &&
      voiceLayer.props.active === true,
    'imagem, texto, progresso e play/pausa chegam à cena narrada'
  );
  const voiceLabel = voiceLayer.props.label;
  assert.ok(
    voiceLabel && voiceLabel.props.children === READY_LABEL && !labelOf(voiceScene),
    'cena pronta narrando: o rótulo vai para dentro da cena narrada (no quadro 4:5 visível, não na borda da capa larga)'
  );
  voiceLayer.props.onError('webview_gone');
  voiceScene.flush();
  assert.ok(
    sceneFailures.length === 1 && !typed('NarratedScene')(voiceScene).props.label,
    'erro da cena narrada: a capa fica sabendo e o rótulo sai'
  );
  voiceScene.unmount();
  DeviceFile.prototype.base64 = realBase64;

  // o card da afirmação: em foco vira capa (texto claro), mesmo sem imagem pessoal e antes de a cena entrar
  const cardMocks = {
    ...coverMocks,
    'react-native': { ...RN, ActivityIndicator: 'ActivityIndicator', TouchableOpacity: 'TouchableOpacity' },
    './GradientCover': esDefault('GradientCover'),
  };
  const { default: AffirmationCard } = loadWith('components/AffirmationCard.js', cardMocks);
  const affirmationCard = app.mount(AffirmationCard, {
    affirmation: { text: 'Eu escolho a paz.' },
    live: true,
    sceneCategory: 'Peace',
  });
  const cardCover = affirmationCard.find('GradientCover');
  assert.ok(cardCover && cardCover.props.live === true, 'afirmação em foco: capa com cena viva mesmo sem imagem pessoal');
  assert.strictEqual(cardCover.props.sceneCategory, 'Peace', 'a categoria escolhe a cena pronta');
  const settlingCard = app.mount(AffirmationCard, { affirmation: { text: 'aa' }, cover: true });
  assert.ok(
    settlingCard.find('GradientCover') && !settlingCard.find('GradientCover').props.live,
    'trocou de afirmação: já é capa (sem piscar card claro) enquanto a cena espera assentar'
  );
  assert.strictEqual(app.mount(AffirmationCard, { affirmation: { text: 'aa' } }).find('GradientCover'), null, 'fora de foco e sem imagem: card liso de sempre');

  // um card animado por vez: só o card em foco recebe live (no app cada cena é uma WebView de até ~3,4 MB); com a
  // folha do compartilhar aberta, nem ele (o gravador é a outra WebView)
  const screen = (name) => fs.readFileSync(path.join(root, 'screens', name), 'utf8');
  const liveProps = (source) => source.match(/\slive=\{[^}]*\}/g) || [];
  const cardScreens = {
    'AffirmationsScreen.js': /<AffirmationCard[^>]*?\slive=\{isFocused && current\.id === liveCardId && !share\.isOpen\}/,
    'VisionsScreen.js': /<GradientCover[^>]*?\slive=\{isFocused && vision\.id === liveVisionId && !share\.isOpen\}/,
    'HomeScreen.js': /testID="open-anchor-scene"[\s\S]{0,700}<GradientCover[^>]*?\slive=\{isFocused\}/,
    // a capa da manifestação: em foco e sem a história tocando (tocando, a cena viva da tela é a da história)
    'ManifestationScreen.js': /<GradientCover\s+testID="manifestation-personal-visual"[^>]*?\slive=\{isFocused && !narrating && !share\.isOpen\}/,
    'PracticeRitualScreen.js': /<GradientCover\s+testID="practice-vision-visual"[^>]*?\slive=\{isFocused && !share\.isOpen\}/,
    'MorningRitualScreen.js': /<GradientCover\s+testID="dream-cena-viva"[^>]*?\slive=\{focused && !share\.isOpen\}/,
  };
  for (const [name, pattern] of Object.entries(cardScreens)) {
    const source = screen(name);
    assert.match(source, pattern, `${name}: só o card em foco recebe live`);
    assert.strictEqual(liveProps(source).length, 1, `${name}: um único card com live`);
  }
  assert.match(
    screen('VisionsScreen.js'),
    /setTimeout\(\(\) => setLiveVisionId\(visibleVision\?\.id \|\| null\), 300\)/,
    'Visões: a cena segue o card em foco só depois que o deslize assenta (sem abrir uma WebView por card que passa)'
  );
  assert.match(
    screen('AffirmationsScreen.js'),
    /setTimeout\(\(\) => setLiveCardId\(currentId \|\| null\), 300\)/,
    'Afirmações: a cena entra depois que a troca assenta, como em Visões'
  );
  assert.match(
    screen('AffirmationsScreen.js'),
    /<AffirmationCard[^>]*?\scover=\{isFocused\}/,
    'Afirmações: o card já é capa enquanto a cena espera assentar'
  );
  const affirmationCardSource = fs.readFileSync(path.join(root, 'components', 'AffirmationCard.js'), 'utf8');
  assert.match(affirmationCardSource, /<GradientCover[^>]*?\slive=\{live\}/, 'AffirmationCard repassa live para a capa');

  // 20) narração com cena viva e palavras: a legenda segue a voz — nuvem: o progress da narração; aparelho: o
  //     onBoundary pelo FIM da palavra falada (o renderizador mostra a palavra assim que o progresso passa da 1ª
  //     letra dela); sem aviso do aparelho, 14 letras/s. Nunca à frente da voz.
  const {
    captionProgressFromNarration,
    captionProgressFromBoundary,
    captionProgressFromTime,
    wordLengthAt,
  } = load('utils/captionProgress.js');
  assert.strictEqual(captionProgressFromTime({ elapsedMs: 5000, text: 'a'.repeat(140) }), 0.5, '14 letras por segundo');
  // a voz do aparelho fala no rate que recebeu (0.9 = 12,6 letras/s): o relógio anda no mesmo ritmo, nunca na frente
  assert.ok(
    Math.abs(captionProgressFromTime({ elapsedMs: 5000, text: 'a'.repeat(126), rate: 0.9 }) - 0.5) < 1e-9,
    'rate 0.9: 12,6 letras por segundo'
  );
  assert.ok(captionProgressFromTime({ elapsedMs: 5000, text: 'a'.repeat(140), rate: 0.9 }) < 0.5, 'rate 0.9: atrás das 14 letras/s');
  assert.strictEqual(captionProgressFromBoundary({ charIndex: 70, textLength: 140 }), 0.5);
  assert.strictEqual(captionProgressFromBoundary({ charIndex: 70, charLength: 7, textLength: 140 }), 0.55, 'o fim da palavra');
  assert.strictEqual(captionProgressFromTime({ elapsedMs: 60000, text: 'aa' }), 1, 'tempo além do texto: 1');
  assert.strictEqual(captionProgressFromTime({ elapsedMs: -5, text: 'aa' }), 0, 'tempo negativo: 0');
  assert.strictEqual(captionProgressFromTime({ elapsedMs: 1000, text: '' }), 0, 'sem texto: 0');
  assert.strictEqual(captionProgressFromTime({ elapsedMs: Number.NaN, text: 'aa' }), 0, 'tempo inválido: 0');
  assert.strictEqual(captionProgressFromBoundary({ charIndex: 300, charLength: 5, textLength: 140 }), 1, 'além do fim: 1');
  assert.strictEqual(captionProgressFromBoundary({ charIndex: -9, textLength: 140 }), 0, 'antes do começo: 0');
  assert.strictEqual(captionProgressFromBoundary({ charIndex: 3, textLength: 0 }), 0, 'texto vazio: 0');
  assert.strictEqual(captionProgressFromBoundary({ charIndex: Number.NaN, textLength: 10 }), 0, 'aviso inválido: 0');
  assert.strictEqual(captionProgressFromNarration({ progress: 0.42 }), 0.42);
  assert.strictEqual(captionProgressFromNarration({ progress: 1.7 }), 1);
  assert.strictEqual(captionProgressFromNarration({ progress: -0.2 }), 0);
  assert.strictEqual(captionProgressFromNarration({ progress: Number.NaN }), 0);
  assert.strictEqual(captionProgressFromNarration({}), 0);
  // sem charLength (o Safari só diz onde a palavra começa): a palavra vai até o próximo espaço
  assert.strictEqual(wordLengthAt('Eu escolho a paz', 3), 7);
  assert.strictEqual(wordLengthAt('Eu escolho a paz', 13), 3);
  assert.strictEqual(wordLengthAt('Eu escolho', 99), 0);
  // no renderizador: o fim da palavra falada mostra ela inteira e ainda não a próxima
  const spoken = captionProgressFromBoundary({ charIndex: 3, charLength: 2, textLength: 11 });
  assert.deepStrictEqual(words(render({}, 4000, [320, 400], { text: 'aa bb cc dd', progress: spoken })), ['aa', 'bb']);

  // NarratedScene: o CenaViva com a legenda; a cena 4:5 entra INTEIRA no espaço que receber (a legenda mora no pé
  // do quadro — cortar o quadro cortaria as palavras); toques passam. Sem imagem ainda, ou se a cena falhar (imagem
  // quebrada, WebView que desistiu), ela mesma mostra o texto INTEIRO, com rolagem e contraste — nunca as 5 linhas
  // com "…" do CenaViva — e quem chama fica sabendo do erro.
  const { default: NarratedScene } = loadWith('components/NarratedScene.js', {
    ...mocks,
    'react-native': { ...RN, ScrollView: 'ScrollView' },
    './cenaViva/CenaViva': esDefault('CenaViva'),
  });
  const narrated = app.mount(NarratedScene, { imageUri: 'data:image/jpeg;base64,QUJD', text: 'Eu escolho a paz', progress: 0.25 });
  assert.strictEqual(narrated.tree.props.testID, 'narrated-scene');
  assert.strictEqual(narrated.tree.props.dataSet.progress, '0.25', 'o site expõe o progresso da legenda');
  assert.strictEqual(flat(narrated.tree.props.style).pointerEvents, 'none', 'toques passam para o card de fora');
  assert.strictEqual(narrated.find('CenaViva'), null, 'antes de medir o espaço, nada');
  const layout = (width, height) => {
    narrated.tree.props.onLayout({ nativeEvent: { layout: { width, height } } });
    narrated.flush();
    return flat(narrated.find('CenaViva').props.style);
  };
  const wideBox = layout(400, 300);
  assert.ok(near(wideBox.width, 240) && near(wideBox.height, 300), 'espaço largo: a cena 4:5 inteira na altura, centrada');
  const tallBox = layout(300, 600);
  assert.ok(near(tallBox.width, 300) && near(tallBox.height, 375), 'espaço alto: a cena 4:5 inteira na largura');
  // transparente até pintar, como a cena parada da capa: na troca para a 2ª imagem do player, a capa segue à vista em
  // vez de um quadro azul-marinho sem palavras por até 1 s
  assert.strictEqual(tallBox.backgroundColor, 'transparent', 'cena narrada transparente até pintar');
  const narratedScene = () => narrated.find('CenaViva');
  assert.deepStrictEqual(narratedScene().props.caption, { text: 'Eu escolho a paz', progress: 0.25 }, 'a legenda vai para a cena');
  assert.ok(narratedScene().props.phrase == null, 'só a legenda: nada de frase parada por baixo');
  assert.ok(narratedScene().props.active === true, 'tocando: a cena anima');
  narrated.update({ progress: 0.75, active: false });
  assert.deepStrictEqual(narratedScene().props.caption, { text: 'Eu escolho a paz', progress: 0.75 }, 'a legenda acompanha a voz');
  assert.strictEqual(narratedScene().props.active, false, 'pausada: pôster parado com as palavras');
  // história longa (bem mais que 5 linhas) e a WebView desistiu: o texto inteiro, rolando, legível
  const longStory = Array.from({ length: 14 }, (_, i) => `Frase ${i + 1} da minha cena, vivida com calma e propósito.`).join(' ');
  const narratedErrors = [];
  narrated.update({ text: longStory, onError: (code) => narratedErrors.push(code) });
  narratedScene().props.onError('webview_gone');
  narrated.flush();
  assert.deepStrictEqual(narratedErrors, ['webview_gone'], 'quem chama fica sabendo do erro');
  const fallbackScroll = narrated.find('ScrollView');
  const fullText = narrated.where((node) => node.type === 'Text');
  assert.ok(fallbackScroll && !narratedScene(), 'cena falhou: o texto no lugar dela, com rolagem');
  assert.ok(
    fullText.props.children === longStory && !fullText.props.numberOfLines && !fullText.props.adjustsFontSizeToFit,
    'o texto INTEIRO da história longa, sem cortar nem encolher'
  );
  assert.ok(
    /^rgba\(8,16,28,0\.(8|9)/.test(flat(fallbackScroll.props.style).backgroundColor) && flat(fullText.props.style).color === '#FFF9F0',
    'texto claro sobre fundo escuro (legível sobre qualquer cena)'
  );
  assert.notStrictEqual(flat(narrated.tree.props.style).pointerEvents, 'none', 'com o texto, o toque fica (para rolar)');
  // toda superfície narrada mora dentro de uma tela que rola (despertar, manifestação, afirmações, player): no Android
  // a rolagem aninhada vem desligada e o texto não rolaria; no site e no iPhone continua rolando
  assert.ok(
    fallbackScroll.props.nestedScrollEnabled === true && fallbackScroll.props.scrollEnabled !== false,
    'o texto inteiro rola mesmo dentro da tela que rola (Android: rolagem aninhada ligada)'
  );
  // iPhone: texto curto que cabe não "quica" — senão o arrasto da página (o player) fica preso nele
  assert.strictEqual(fallbackScroll.props.alwaysBounceVertical, false, 'texto curto não prende o arrasto da página (iOS)');
  narrated.update({ imageUri: 'data:image/jpeg;base64,REVG' }); // outra imagem: a pronta no lugar da quebrada
  assert.ok(narratedScene() && !narrated.find('ScrollView'), 'imagem nova: a cena volta');
  // a imagem ainda vem vindo (no aparelho, um base64 de até ~3,4 MB a cada play): as palavras por cima da capa que já
  // está ali, claras e com sombra como o texto do card — nada do painel escuro piscando antes da cena
  narrated.update({ imageUri: null });
  const pendingScroll = narrated.find('ScrollView');
  const pendingText = narrated.where((node) => node.type === 'Text');
  assert.ok(pendingScroll && !narratedScene(), 'sem imagem ainda: o texto inteiro no lugar da cena');
  const pendingBackdrop = flat(pendingScroll.props.style).backgroundColor;
  assert.ok(!pendingBackdrop || pendingBackdrop === 'transparent', `imagem a caminho: sem painel escuro (veio ${pendingBackdrop})`);
  const pendingStyle = flat(pendingText.props.style);
  assert.ok(
    pendingText.props.children === longStory &&
      !pendingText.props.numberOfLines &&
      /^#F{3,6}$/i.test(pendingStyle.color) &&
      !!pendingStyle.textShadowColor &&
      pendingStyle.textShadowRadius > 0,
    'imagem a caminho: o texto inteiro, claro e com sombra como o texto do card, legível sobre a capa (nunca invisível)'
  );
  assert.ok(pendingScroll.props.nestedScrollEnabled === true, 'imagem a caminho: o texto também rola dentro da tela');
  narrated.update({ failed: true }); // não deu para preparar a imagem: aí sim o painel do texto inteiro
  assert.ok(
    /^rgba\(8,16,28,0\.(8|9)/.test(flat(narrated.find('ScrollView').props.style).backgroundColor) &&
      flat(narrated.where((node) => node.type === 'Text').props.style).color === '#FFF9F0',
    'falha de verdade ao preparar a imagem: o painel escuro com o texto inteiro'
  );
  narrated.unmount();
  // rótulo da cena pronta narrando: dentro do quadro 4:5 que a cena ocupa (centrado na capa larga), só depois de a
  // cena pintar; o onReady de quem chama continua chegando
  const readyLabelElement = { type: 'Text', props: { children: READY_LABEL } };
  const paintedUris = [];
  const labelled = app.mount(NarratedScene, {
    imageUri: 'data:image/jpeg;base64,QUJD',
    text: 'aa bb',
    progress: 0.5,
    label: readyLabelElement,
    onReady: (uri) => paintedUris.push(uri),
  });
  labelled.tree.props.onLayout({ nativeEvent: { layout: { width: 400, height: 300 } } });
  labelled.flush();
  const labelShown = () => labelled.where((node) => node === readyLabelElement);
  assert.ok(labelled.find('CenaViva') && !labelShown(), 'antes de a cena pintar: sem rótulo');
  labelled.find('CenaViva').props.onReady('data:image/jpeg;base64,QUJD');
  labelled.flush();
  assert.deepStrictEqual(paintedUris, ['data:image/jpeg;base64,QUJD'], 'o onReady de quem chama continua chegando');
  const labelSpot = labelled.where(
    (node) => node.type === 'View' && [].concat(node.props.children).includes(readyLabelElement)
  );
  const spotStyle = labelSpot ? flat(labelSpot.props.style) : {};
  assert.ok(
    spotStyle.position === 'absolute' &&
      near(spotStyle.left, 80) &&
      near(spotStyle.top, 0) &&
      near(spotStyle.width, 240) &&
      near(spotStyle.height, 300) &&
      spotStyle.pointerEvents === 'none',
    `pintou: o rótulo dentro do quadro 4:5 visível (80..320 de 400), não na borda clara da capa (veio ${JSON.stringify(spotStyle)})`
  );
  labelled.find('CenaViva').props.onError('webview_gone');
  labelled.flush();
  assert.ok(!labelShown(), 'a cena falhou: o rótulo sai junto');
  labelled.unmount();

  // o card da afirmação narrando: a frase sai da tela e do leitor de tela (a cena diz a frase), o layout fica e o
  // toque atravessa (o texto da cena, se ela falhar, precisa rolar)
  const narratingCard = app.mount(AffirmationCard, {
    affirmation: { text: 'Eu escolho a paz.' },
    live: true,
    narration: { text: 'Eu escolho a paz.', progress: 0.3, active: true },
  });
  assert.deepStrictEqual(
    narratingCard.find('GradientCover').props.narration,
    { text: 'Eu escolho a paz.', progress: 0.3, active: true },
    'a narração chega à capa'
  );
  const cardPhrase = narratingCard.where((node) => node.type === 'Text' && node.props.children === 'Eu escolho a paz.');
  const cardPhraseStyle = flat(cardPhrase.props.style);
  assert.ok(
    cardPhraseStyle.opacity === 0 && cardPhraseStyle.pointerEvents === 'none' && cardPhrase.props['aria-hidden'] === true,
    'narrando: a frase do card some da tela e do leitor, o layout fica e o toque passa'
  );
  const quietCard = app.mount(AffirmationCard, { affirmation: { text: 'Eu escolho a paz.' }, live: true });
  const quietPhrase = quietCard.where((node) => node.type === 'Text' && node.props.children === 'Eu escolho a paz.');
  assert.ok(flat(quietPhrase.props.style).opacity !== 0 && !quietPhrase.props['aria-hidden'], 'sem voz: a frase à vista');
  const unfocusedNarration = app.mount(AffirmationCard, {
    affirmation: { text: 'aa' },
    narration: { text: 'aa', progress: 0, active: false },
  });
  assert.ok(unfocusedNarration.find('GradientCover'), 'narrando sem live: também vira capa (a cena precisa de onde aparecer)');

  // a legenda da voz da Celeste é o MESMO texto que ela fala: o nome de quem ela ama sai da voz (privacidade) e da
  // legenda junto
  const spokenRequests = [];
  const voiceProfile = { name: 'Teste', manifestingName: 'Alex' };
  const { usePersonalNarration } = loadWith('utils/usePersonalNarration.js', {
    ...mocks,
    '../context/AppContext': { useApp: () => ({ state: { lang: 'pt', profile: voiceProfile } }) },
    '../context/NarrationContext': {
      useNarration: () => ({
        prime() {},
        stop() {},
        playPersonal: async (request) => {
          spokenRequests.push(request.text);
          return { ok: true };
        },
      }),
    },
    '../constants/narrators': { DEFAULT_NARRATOR_ID: 'aurora' },
    '../constants/releaseFeatures': { RELEASE_FEATURES: { cloudNarration: true, paidCloudProcessing: true } },
    './useCloudMediaConsent': {
      useCloudMediaConsent: () => ({ ensureCloudMediaConsent: async () => ({ ok: true, profile: voiceProfile }) }),
    },
  });
  let voice = null;
  app.mount(() => {
    voice = usePersonalNarration();
    return null;
  }, {});
  const lovedStory = 'Eu e Alex caminhamos na praia.';
  assert.strictEqual(voice.spokenText(lovedStory, 'pt'), 'Eu e uma pessoa próxima caminhamos na praia.', 'o nome sai da legenda');
  await voice.playPersonal({ text: lovedStory, lang: 'pt', playbackId: 'amor' });
  assert.deepStrictEqual(spokenRequests, [voice.spokenText(lovedStory, 'pt')], 'a legenda é exatamente o texto que a voz diz');
  assert.strictEqual(voice.spokenText('Alex and I walk.', 'en'), 'someone close to me and I walk.', 'em inglês também');

  // nas telas a narração aparece como cena com palavras (a legenda é o texto falado), e o texto parado da mesma fala
  // sai enquanto ela toca
  const narrationScreens = {
    'VisionPlayerScreen.js': [/<CoverScene\b/, /captionProgressFromNarration\(\{ progress: narrationProgress \}\)/, /spokenText\(lines\.slice\(spokenFrom\)\.join\(' '\), vision\.lang\)/],
    // a manifestação conta a história no vídeo de "Sua história" (a seção 22 prova o comportamento)
    'ManifestationScreen.js': [/testID="manifestation-story-video"[\s\S]{0,300}\snarration=\{/, /captionProgressFromNarration\(\{ progress: narrationProgress \}\)/, /spokenText\(lines\.slice\(spokenFrom\)\.join\(' '\), lang\)/],
    'onboarding/RevealScreen.js': [/captionProgressFromNarration\(\{ progress: narration\.progress \}\)/, /narration\.spokenText\(m\.story, lang\)/],
    'AffirmationsScreen.js': [/narration=\{\s*ownsPlayback\s*\?/, /captionProgressFromNarration\(\{ progress: narrationProgress \}\)/, /spokenText\(currentLoc\.text, current\.speechLang \|\| lang\)/],
    'WakeSequenceScreen.js': [/<NarratedScene\b/, /captionProgressFromBoundary\(/, /captionProgressFromTime\(/, /captionProgressFromNarration\(/],
  };
  for (const [name, patterns] of Object.entries(narrationScreens)) {
    const source = screen(name);
    patterns.forEach((pattern) => assert.match(source, pattern, `${name}: a narração com cena viva e palavras (${pattern})`));
  }
  // Revelação: UMA cena só — a legenda entra por comando na mesma CenaViva (sem recarregar, sem repetir a intro)
  const reveal = screen('onboarding/RevealScreen.js');
  assert.ok(!/NarratedScene/.test(reveal), 'Revelação: sem trocar de componente ao ouvir (a intro não recomeça)');
  assert.match(
    reveal,
    /<CenaViva\s+testID="reveal-cena-viva"[\s\S]{0,400}\scaption=\{\s*narrating\s*\?\s*\{\s*text: narration\.spokenText\(m\.story, lang\)/,
    'Revelação: a mesma CenaViva recebe a legenda da história enquanto a voz conta'
  );
  assert.equal((reveal.match(/<CenaViva\b/g) || []).length, 1, 'Revelação: uma CenaViva só');
  assert.match(reveal, /narrating && scene \? null : <Text style=\{styles\.sceneText\}>\{m\.story\}<\/Text>/, 'Revelação: a história em texto sai enquanto a voz a conta');
  assert.match(reveal, /onReady=\{\(uri\) => setShown\(uri\)\}/, 'Revelação: rótulo pela imagem que pintou');
  const player = screen('VisionPlayerScreen.js');
  assert.match(player, /<CoverScene\s+visualKey=\{activeVisualKey\}/, 'Player: a cena narrada troca para a 2ª imagem no ponto do cruzamento');
  assert.match(player, /narrating \? null : \(\s*<Animated\.Text\s+testID="vision-player-caption"/, 'Player: a frase parada sai enquanto a voz toca');
  assert.match(player, /\{narrating \? null : \(\s*<View\s+style=\{\[\s*styles\.scriptWrap/, 'Player: o roteiro em texto sai enquanto a voz toca');
  assert.match(player, /live=\{isFocused && !narrating && !showsSecondaryVisual && !share\.isOpen\}/, 'Player: a visão aberta anima parada; tocando, só a cena da voz');
  const manifestation = screen('ManifestationScreen.js');
  // a legenda é o trecho que a voz está dizendo (o player e a manifestação podem começar de uma frase do meio)
  for (const [name, source] of [
    ['Player', player],
    ['Manifestação', manifestation],
  ]) {
    assert.match(source, /setSpokenFrom\(at\);[\s\S]{0,400}await playPersonal\(\{\s*text: lines\.slice\(at\)\.join\(' '\)/, `${name}: o trecho começa onde a voz começa`);
  }

  // 21) despertar: a voz do aparelho leva as palavras da cena. O tela de verdade com dublês: a 3ª estrela começa a
  //     voz; cada aviso de palavra mostra até o FIM dela; aviso de frase ('sentence') não adianta; sem charLength (Safari)
  //     a palavra vai até o espaço; sem aviso nenhum, 14 letras/s; fim do item = texto inteiro; a voz da Celeste usa o
  //     progresso da narração. Tocando, a história em texto sai; webview_gone não derruba a cena.
  const wakeStory = 'Eu escolho viver com calma. Cada dia é um passo.'; // 48 letras
  let wakeItems = [
    { kind: 'anchor', id: 'anchor:m1', title: 'Cena-Âncora', text: wakeStory, lang: 'pt', category: 'Peace', visualKey: null },
    { kind: 'vision', id: 'm1:vision:Love', title: 'Visão', text: wakeStory, lang: 'pt', category: 'Love', visualKey: null },
  ];
  const speeches = [];
  const narrationDouble = {
    personalNarrationAvailable: false,
    activePlaybackId: null,
    lastCompletedPlaybackId: null,
    phase: 'idle',
    progress: 0,
    played: [],
    playPersonal(request) {
      this.played.push(request);
      return new Promise(() => {}); // tocando: o fim chega pelo lastCompletedPlaybackId
    },
    stop() {},
    pause: () => false,
    resume: () => Promise.resolve(),
    // a voz da Celeste fala o texto sem os nomes guardados; o dublê troca uma palavra para o teste ver a diferença
    spokenText: (text) => text.replace('calma', 'leveza'),
  };
  let cloudVoice = false;
  let wakeClock = 1000;
  const intervals = [];
  // tela acesa enquanto a voz toca (apagar a tela pararia a voz): cada pedido ao expo-keep-awake, em ordem
  const keepAwake = [];
  const screenOn = () => keepAwake.length > 0 && keepAwake[keepAwake.length - 1][0] === 'on';
  const wakeMocks = {
    ...mocks,
    ...sceneFiles,
    // the track of the daily session (an MP3 require): only the "7-minute session" button at the end reads it
    '../constants/sessionMusic': { sessionTrackFor: () => 'aurora' },
    'react-native': {
      ...RN,
      Pressable: 'Pressable',
      ScrollView: 'ScrollView',
      useWindowDimensions: () => ({ width: 400, height: 800 }),
    },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@expo/vector-icons': { Ionicons: 'Ionicons' },
    '@react-navigation/native': {
      useIsFocused: () => true,
      useNavigation: () => ({ canGoBack: () => true, goBack() {}, navigate() {} }),
    },
    'expo-speech': {
      speak: (text, options) => speeches.push({ text, options }),
      stop: () => Promise.resolve(),
    },
    'expo-keep-awake': {
      activateKeepAwakeAsync: (tag) => keepAwake.push(['on', tag]) && Promise.resolve(),
      deactivateKeepAwake: (tag) => keepAwake.push(['off', tag]) && Promise.resolve(),
    },
    '../components/CelestialTrace': esDefault('CelestialTrace'),
    '../components/PrimaryButton': esDefault('PrimaryButton'),
    '../components/NarratedScene': esDefault('NarratedScene'),
    '../components/AiContentReportAction': esDefault('AiContentReportAction'),
    '../context/AppContext': { useApp: () => ({ state: appState }) },
    '../ui/theme': { useTheme: () => ({ ...coverMocks['../ui/theme'].useTheme(), surfaceAlt: '#EAEEF5' }) },
    '../utils/useCloudMediaConsent': { hasUnifiedCloudMediaConsent: () => cloudVoice },
    '../utils/usePersonalNarration': { usePersonalNarration: () => narrationDouble },
    '../utils/usePersonalVisual': { usePersonalVisual: () => null },
    '../utils/useT': { useT: () => ({ t: (entry) => (entry && entry.pt) || '', lang: 'pt' }) },
    '../utils/wakeSequence': { wakeSequenceItemsForState: () => wakeItems },
  };
  const { default: WakeSequenceScreen } = loadWith('screens/WakeSequenceScreen.js', wakeMocks);
  hosts.ScrollView = () => ({ scrollTo() {} }); // a tela volta ao topo a cada item
  const realNow = Date.now;
  const realSetInterval = global.setInterval;
  const realClearInterval = global.clearInterval;
  Date.now = () => wakeClock;
  global.setInterval = (fn, ms) => intervals.push({ fn, ms, live: true }) && intervals.length;
  global.clearInterval = (id) => {
    if (intervals[id - 1]) intervals[id - 1].live = false;
  };
  try {
    const wakeScreen = app.mount(WakeSequenceScreen, {});
    const narratedNow = () => wakeScreen.where((node) => node.type === 'NarratedScene');
    const storyShown = () => !!wakeScreen.where((node) => node.type === 'Text' && node.props.children === wakeStory);
    const tickIntervals = () => intervals.filter((entry) => entry.live).forEach((entry) => entry.fn());
    const trace = wakeScreen.find('CelestialTrace');
    assert.strictEqual(keepAwake.length, 0, 'antes da 3ª estrela a tela apaga como sempre');
    trace.props.onFinalStar();
    // a voz começa no próprio toque: manter a tela acesa vem depois, sem nada esperado antes da voz
    assert.strictEqual(speeches.length, 1, 'a 3ª estrela começa a voz no mesmo toque');
    trace.props.onComplete();
    wakeScreen.flush();
    await settle(wakeScreen, narratedNow, 'cena narrada do 1º item');
    await settle(wakeScreen, screenOn, 'tela acesa com a voz tocando');
    assert.deepStrictEqual(keepAwake, [['on', 'celeste-wake']], 'tocando: a tela fica acesa (marca celeste-wake)');
    // a cena narrada é transparente até pintar: o quadro mantém a cor do espaço reservado de antes (sem buraco)
    assert.strictEqual(flat(narratedNow().props.style).backgroundColor, '#EAEEF5', 'até a cena pintar: o espaço reservado à vista');
    assert.strictEqual(speeches.length, 1, 'a 3ª estrela começa a voz do aparelho');
    const first = speeches[0].options;
    assert.strictEqual(narratedNow().props.progress, 0, 'antes da 1ª palavra, nenhuma palavra');
    assert.strictEqual(narratedNow().props.text, wakeStory, 'a legenda é o texto que a voz diz');
    assert.ok(narratedNow().props.active === true && !storyShown(), 'tocando: a cena anima e a história em texto sai');
    first.onStart();
    first.onBoundary({ charIndex: 3, charLength: 7, name: 'word' }); // "escolho"
    wakeScreen.flush();
    assert.strictEqual(narratedNow().props.progress, 10 / 48, 'a palavra falada aparece até o fim dela');
    first.onBoundary({ charIndex: 28, charLength: 0, name: 'sentence' }); // aviso de frase: não diz a palavra
    wakeScreen.flush();
    assert.strictEqual(narratedNow().props.progress, 10 / 48, 'aviso de frase inteira não adianta a legenda');
    first.onBoundary({ charIndex: 11 }); // Safari: sem charLength
    wakeScreen.flush();
    assert.strictEqual(narratedNow().props.progress, 16 / 48, 'sem charLength: a palavra vai até o próximo espaço');
    wakeClock += 60000;
    tickIntervals();
    wakeScreen.flush();
    assert.strictEqual(narratedNow().props.progress, 16 / 48, 'com avisos de palavra, o relógio não empurra a legenda');
    first.onBoundary({ charIndex: 42, charLength: 6, name: 'word' }); // "passo.", a última palavra
    wakeScreen.flush();
    assert.strictEqual(
      narratedNow().props.progress,
      0.999,
      'a última palavra: todas à vista, sem virar a frase parada encolhida (progress 1) antes de o item acabar'
    );
    // a cena não aguenta (webview_gone): continua montada (a NarratedScene mostra o texto inteiro); só imagem quebrada troca
    narratedNow().props.onError('webview_gone');
    wakeScreen.flush();
    assert.ok(narratedNow(), 'webview_gone: a cena fica (ela mesma mostra o texto inteiro)');
    first.onDone();
    wakeScreen.flush();
    assert.strictEqual(
      narratedNow().props.progress,
      0.999,
      'fim do item: todas as palavras no respiro, sem virar a frase parada encolhida (progress 1)'
    );
    // 2º item: começa do zero; a voz que nunca avisa palavra anda pelo tempo (14 letras/s no rate 1), no rate que
    // a voz recebeu (0.9 no aparelho): a legenda nunca corre na frente da voz (o Android quase nunca avisa palavra)
    wakeScreen.where((node) => node.props.testID === 'wake-next').props.onPress();
    await settle(wakeScreen, () => speeches.length === 2 && narratedNow() && narratedNow().props.progress === 0, 'item 2');
    const second = speeches[1].options;
    assert.ok(second.rate > 0 && second.rate < 1, 'a voz do aparelho fala um pouco mais devagar (rate < 1)');
    second.onStart();
    wakeClock += 2000;
    tickIntervals();
    wakeScreen.flush();
    const byClock = (2 * 14 * second.rate) / 48;
    assert.ok(
      Math.abs(narratedNow().props.progress - byClock) < 1e-9,
      `sem aviso de palavra: 14 letras/s × rate ${second.rate} (legenda ${narratedNow().props.progress}, voz ${byClock})`
    );
    // pausa (a voz do aparelho para): a legenda congela e a história volta a ficar em texto
    wakeScreen.where((node) => node.props.testID === 'wake-pause').props.onPress();
    wakeScreen.flush();
    wakeClock += 5000;
    tickIntervals();
    wakeScreen.flush();
    assert.ok(Math.abs(narratedNow().props.progress - byClock) < 1e-9 && narratedNow().props.active === false, 'pausado: congela');
    assert.ok(storyShown(), 'pausado: a história volta em texto');
    await settle(wakeScreen, () => !screenOn(), 'pausado: a tela volta a poder apagar');
    assert.deepStrictEqual(keepAwake[keepAwake.length - 1], ['off', 'celeste-wake'], 'pausado: solta a mesma marca');
    // voz da Celeste (nuvem): as palavras seguem o progresso da narração
    cloudVoice = true;
    narrationDouble.personalNarrationAvailable = true;
    wakeScreen.update({});
    wakeScreen.where((node) => node.props.testID === 'wake-resume').props.onPress();
    wakeScreen.flush();
    await settle(wakeScreen, screenOn, 'continuou: a tela acesa de novo');
    assert.strictEqual(narratedNow().props.progress, 0, 'voz da Celeste começando: nenhuma palavra antes dela');
    assert.strictEqual(
      narratedNow().props.text,
      'Eu escolho viver com leveza. Cada dia é um passo.',
      'voz da Celeste: a legenda é o texto que ela fala (sem os nomes guardados)'
    );
    const cloudRequest = narrationDouble.played[narrationDouble.played.length - 1];
    Object.assign(narrationDouble, { activePlaybackId: cloudRequest.playbackId, phase: 'playing', progress: 0.5 });
    wakeScreen.update({});
    assert.strictEqual(narratedNow().props.progress, 0.5, 'voz da Celeste: o progresso da narração');
    Object.assign(narrationDouble, { progress: 1 });
    wakeScreen.update({});
    assert.strictEqual(
      narratedNow().props.progress,
      0.999,
      'voz da Celeste no fim (progress 1 antes de o item acabar): abaixo de 1, sem virar a frase parada encolhida'
    );
    // a voz da Celeste quebrou no meio: a do aparelho assume o item do começo, e a legenda recomeça junto
    const speechesBeforeFallback = speeches.length;
    Object.assign(narrationDouble, { activePlaybackId: null, phase: 'error' });
    wakeScreen.update({});
    assert.ok(speeches.length === speechesBeforeFallback + 1, 'a voz do aparelho assumiu');
    assert.strictEqual(narratedNow().props.progress, 0, 'a reserva recomeça o item: a legenda também');
    assert.strictEqual(narratedNow().props.text, wakeStory, 'a voz do aparelho fala o texto dela: a legenda volta a ele');
    // a cena pronta quebrou e não há outra imagem: sem cena, a história volta em texto com a voz tocando
    assert.ok(!storyShown(), 'tocando com a cena: a história fica na cena');
    narratedNow().props.onError('image_error');
    wakeScreen.flush();
    assert.ok(!narratedNow() && storyShown(), 'sem imagem nenhuma: as palavras ficam em texto');
    assert.ok(screenOn(), 'ainda tocando: a tela segue acesa');
    wakeScreen.unmount();
    for (let i = 0; i < 5; i++) await tick();
    assert.ok(!screenOn(), 'saiu da tela tocando: a tela volta a poder apagar');

    // a voz da Celeste quebrou num navegador sem voz do aparelho: nenhuma voz toca. O aviso diz que o texto continua
    // ali, então a história INTEIRA fica à vista; e cada item mostra o PRÓPRIO texto, nunca o do item anterior
    wakeItems = [
      { kind: 'anchor', id: 'anchor:m2', title: 'Cena-Âncora', text: 'Primeira cena, vivida com calma.', lang: 'pt', category: 'Peace', visualKey: null },
      { kind: 'vision', id: 'm2:vision:Love', title: 'Visão', text: 'Segunda cena, cheia de amor.', lang: 'pt', category: 'Love', visualKey: null },
    ];
    Object.assign(narrationDouble, { activePlaybackId: null, lastCompletedPlaybackId: null, phase: 'idle', progress: 0 });
    RN.Platform.OS = 'web'; // o Node não tem SpeechSynthesisUtterance: um navegador sem voz do aparelho
    try {
      const silentScreen = app.mount(WakeSequenceScreen, {});
      const silentNarrated = () => silentScreen.where((node) => node.type === 'NarratedScene');
      const shownText = (text) => !!silentScreen.where((node) => node.type === 'Text' && node.props.children === text);
      const voiceFailedNotice = 'A voz não tocou neste aparelho. O texto continua aqui para você ler.';
      const silentTrace = silentScreen.find('CelestialTrace');
      silentTrace.props.onFinalStar();
      silentTrace.props.onComplete();
      await settle(silentScreen, silentNarrated, 'cena do 1º item, voz da Celeste');
      assert.strictEqual(silentNarrated().props.text, 'Primeira cena, vivida com leveza.', 'voz da Celeste: a legenda é o texto dela');
      const keepRequests = () => keepAwake.filter(([kind]) => kind === 'on').length;
      const requestsBeforeSilence = keepRequests();
      Object.assign(narrationDouble, { phase: 'error' }); // a voz da Celeste quebrou; a do aparelho não existe aqui
      silentScreen.update({});
      assert.ok(
        shownText(voiceFailedNotice) && silentScreen.where((node) => node.props.testID === 'wake-pause'),
        'nenhuma voz tocou: o aviso honesto, com o item ainda na vez'
      );
      await settle(silentScreen, () => !screenOn(), 'nenhuma voz tocando: a tela pode apagar (nada a proteger)');
      assert.strictEqual(keepRequests(), requestsBeforeSilence, 'nenhuma voz tocando: nenhum pedido novo de tela acesa');
      assert.ok(shownText('Primeira cena, vivida com calma.'), 'sem voz: a história inteira à vista, como o aviso promete');
      assert.strictEqual(
        silentNarrated().props.text,
        'Primeira cena, vivida com calma.',
        'a voz da Celeste saiu de cena: a legenda (e o rótulo do leitor de tela) volta ao texto do item, igual à história'
      );
      silentScreen.where((node) => node.props.testID === 'wake-next').props.onPress();
      await settle(
        silentScreen,
        () => silentNarrated() && String(silentNarrated().props.imageUri).includes('Love'),
        'cena do 2º item sem voz'
      );
      assert.strictEqual(silentNarrated().props.text, 'Segunda cena, cheia de amor.', 'o 2º item mostra o texto dele, não o do item anterior');
      assert.ok(
        shownText(voiceFailedNotice) && shownText('Segunda cena, cheia de amor.'),
        'o 2º item também sem voz: o aviso e a história dele à vista'
      );
      // pedido dela ("Tocar de novo", "Ouvir de novo"): a voz da Celeste ganha outra chance — a quebra de antes não vale
      // para sempre —, no próprio toque (nada de await antes)
      const press = (testID) => silentScreen.where((node) => node.props.testID === testID).props.onPress();
      Object.assign(narrationDouble, { phase: 'idle' });
      silentScreen.update({});
      const triesBeforeRetry = narrationDouble.played.length;
      press('wake-retry-voice');
      assert.strictEqual(narrationDouble.played.length, triesBeforeRetry + 1, 'Tocar de novo: a voz da Celeste tenta de novo');
      Object.assign(narrationDouble, { phase: 'error' }); // quebrou de novo (e aqui não há voz do aparelho)
      silentScreen.update({});
      press('wake-stop');
      silentScreen.flush();
      await settle(silentScreen, () => !screenOn(), 'parou: a tela volta a poder apagar');
      Object.assign(narrationDouble, { phase: 'idle' });
      silentScreen.update({});
      const triesBeforeRestart = narrationDouble.played.length;
      press('wake-restart');
      assert.strictEqual(narrationDouble.played.length, triesBeforeRestart + 1, 'Ouvir de novo: a voz da Celeste tenta de novo');
      await settle(silentScreen, screenOn, 'ouvindo de novo: a tela acesa');
      silentScreen.unmount();
      for (let i = 0; i < 5; i++) await tick();
      assert.ok(!screenOn(), 'saiu: a tela volta a poder apagar');
    } finally {
      RN.Platform.OS = 'android';
    }
  } finally {
    Date.now = realNow;
    global.setInterval = realSetInterval;
    global.clearInterval = realClearInterval;
  }

  // 22) Manifestação: "Sua história" é um vídeo. Parada: a IMAGEM da cena da manifestação (a mesma da capa: a dela ou
  //     a cena pronta das respostas, com o rótulo honesto — sem CenaViva/WebView) com o COMEÇO da história e o ▶. O ▶
  //     começa a voz no MESMO toque e só então a cena viva da história monta, com as palavras no ritmo da voz — o
  //     único lugar delas; a capa fica na imagem parada. Uma cena viva por vez na tela (no app, cada uma é uma WebView
  //     de até ~3,4 MB): parada, só a da capa; tocando, só a da história. A troca nunca pisca: a imagem parada fica por
  //     baixo enquanto a cena viva sobe. Pausar/continuar são os controles de sempre; o play da narrativa em áudio
  //     toca o mesmo vídeo (e, depois da voz, mede onde ele está e leva a tela até ele). "Ler o texto" abre e fecha a
  //     história inteira; a voz que falha avisa ali e abre o texto. Folha do compartilhar aberta: nada anima. Reduzir
  //     movimento: palavras sim, animação não.
  const storySentences = [
    'Eu acordo com a luz do mar entrando devagar pela janela do quarto.', // 66 letras
    'O café passa sem pressa e Alex ri comigo na varanda.', // 52: as duas somam 119
    'Cada passo do dia nasce da calma que eu escolhi viver.', // 54: com ela passaria de 140
    'À noite eu agradeço o que já mudou em mim.',
  ];
  const manifestStory = storySentences.join(' ');
  const storyOpening = storySentences.slice(0, 2).join(' ');
  const spokenStory = manifestStory.replace('Alex', 'uma pessoa próxima');
  const manifestItem = {
    id: 'm-historia',
    title: 'Viver perto do mar',
    intention: 'Uma vida calma perto do mar',
    affirmation: 'Eu escolho a paz.',
    story: manifestStory,
    category: 'Peace',
    accent: 1,
    visual: { cacheKey: 'k-historia' },
    sessions: [],
    evidence: [],
    createdAt: '2026-10-01',
    goalDays: 21,
  };
  let manifestState = { manifestations: [manifestItem], anchorSceneId: 'm-historia', morningRitual: {}, practicePlan: {}, profile: {} };
  const voiceCalls = []; // na ordem dos toques: prime, playPersonal, pause, resume, stop
  const voiceCallNames = () => voiceCalls.map((call) => (Array.isArray(call) ? call[0] : call));
  const manifestNarration = {
    activePlaybackId: null,
    lastCompletedPlaybackId: null,
    phase: 'idle',
    progress: 0,
    personalNarrationAvailable: true,
    prime: () => voiceCalls.push('prime'),
    playPersonal: (request) => {
      voiceCalls.push(['playPersonal', request]);
      return new Promise(() => {}); // tocando: o resto chega pelo estado da narração
    },
    pause: () => voiceCalls.push('pause'),
    resume: () => voiceCalls.push('resume'),
    stop: () => voiceCalls.push('stop'),
    // a voz da Celeste fala sem os nomes guardados: o dublê troca o nome para o teste ver a diferença
    spokenText: (text) => text.replace('Alex', 'uma pessoa próxima'),
  };
  const manifestFocus = { value: true };
  const manifestShare = { open: false };
  const storyScrolls = [];
  const practiceToggles = [];
  // a rolagem e o bloco da história como no aparelho e no site: a medida do bloco chega depois (no site, num
  // setTimeout), relativa ao conteúdo da rolagem; storyAt.y = onde a história está no conteúdo AGORA (no site, o que
  // cresce acima dela a empurra sem novo onLayout: ele só avisa mudança de tamanho)
  const scrollContent = { conteudo: 'da rolagem' };
  const storyAt = { y: 1480 };
  hosts.ScrollView = () => ({ scrollTo: (options) => storyScrolls.push(options), getInnerViewRef: () => scrollContent });
  hosts.View = () => ({
    measureLayout: (relativeTo, onSuccess) => {
      voiceCalls.push('measure');
      setImmediate(() => onSuccess(0, relativeTo === scrollContent ? storyAt.y : -1, 350, 640));
    },
  });
  const manifestMocks = {
    ...mocks,
    ...sceneFiles,
    'react-native': {
      ...RN,
      TextInput: 'TextInput',
      ScrollView: 'ScrollView',
      TouchableOpacity: 'TouchableOpacity',
      ActivityIndicator: 'ActivityIndicator',
    },
    '@expo/vector-icons': { Ionicons: 'Ionicons' },
    '@react-navigation/native': {
      useNavigation: () => ({ goBack() {}, replace() {}, navigate() {} }),
      useRoute: () => ({ params: { id: 'm-historia' } }),
      useIsFocused: () => manifestFocus.value,
    },
    'expo-haptics': {
      impactAsync: () => Promise.resolve(),
      notificationAsync: () => Promise.resolve(),
      ImpactFeedbackStyle: {},
      NotificationFeedbackType: {},
    },
    '../ui/kit': { Screen: 'Screen', Header: 'Header', Card: 'Card', pct: (done, total) => (total ? Math.round((100 * done) / total) : 0) },
    '../ui/theme': coverMocks['../ui/theme'],
    '../utils/confirm': { confirmAsync: () => Promise.resolve(false) },
    '../context/AppContext': {
      useApp: () => ({
        state: manifestState,
        togglePractice: (id) => practiceToggles.push(id),
        toggleBridgeCompletion() {},
        updateManifestation() {},
        addEvidence: () => true,
        removeManifestation() {},
        saveMorningRitualPreferences() {},
        savePracticePlan() {},
        personalVisualStatus: {},
        ensurePersonalVisual: () => Promise.resolve({ ok: false }),
      }),
    },
    '../constants/content': { categoryMeta: () => ({ icon: 'leaf-outline' }) },
    '../utils/useT': {
      useT: () => ({
        t: (entry, vars = {}) => String((entry && entry.pt) || '').replace(/\{(\w+)\}/g, (_, key) => String(vars[key] ?? '')),
        lang: 'pt',
      }),
    },
    '../utils/usePersonalNarration': {
      usePersonalNarration: () => ({
        ...manifestNarration,
        isLoading: manifestNarration.phase === 'loading',
        isPlaying: manifestNarration.phase === 'playing',
        isPaused: manifestNarration.phase === 'paused',
      }),
    },
    '../utils/useCloudMediaConsent': { useCloudMediaConsent: () => ({ withCloudMediaConsent: () => Promise.resolve() }) },
    '../utils/livingMirror': { bridgeDoneOn: () => false, normalizeLivingMirror: () => ({ chapter: 1 }) },
    '../utils/personalAffirmations': { alarmContentBelongsToManifestation: () => false },
    '../services/affirmationAlarm': {
      cancelAffirmationAlarm: () => Promise.resolve({ ok: true }),
      getAffirmationAlarmCapability: () => Promise.resolve(null),
    },
    '../services/practicePlanReminders': { cancelPracticePlanReminders: () => Promise.resolve({ ok: true }) },
    '../components/AddToWakeButton': esDefault('AddToWakeButton'),
    '../components/GradientCover': esDefault('GradientCover'),
    '../components/PrimaryButton': esDefault('PrimaryButton'),
    '../components/SectionHeading': esDefault('SectionHeading'),
    '../components/AiContentReportAction': esDefault('AiContentReportAction'),
    '../components/ShareSheet': { useShareSheet: () => ({ isOpen: manifestShare.open, sheet: null, open() {} }) },
  };
  const { default: ManifestationScreen } = loadWith('screens/ManifestationScreen.js', manifestMocks);
  const manifestScreen = app.mount(ManifestationScreen, {});
  const byTestID = (testID) => () => manifestScreen.where((node) => node.props.testID === testID);
  const heroCover = byTestID('manifestation-personal-visual');
  const storyBlock = byTestID('manifestation-story');
  const storyCover = byTestID('manifestation-story-video');
  const storyPlay = byTestID('manifestation-story-play');
  const readToggle = byTestID('manifestation-story-read');
  const audioPlay = byTestID('manifestation-audio-play');
  // procura dentro de um elemento (descendo pelos children)
  const inside = (parent, test) => {
    const pending = [].concat(parent ? parent.props.children : []);
    while (pending.length) {
      const node = pending.shift();
      if (Array.isArray(node)) pending.push(...node);
      else if (node && typeof node === 'object') {
        if (test(node)) return node;
        pending.push(...[].concat(node.props.children));
      }
    }
    return null;
  };
  const fullStoryShown = () => !!manifestScreen.where((node) => node.type === 'Text' && node.props.children === manifestStory);
  const openingText = () => inside(storyCover(), (node) => node.type === 'Text' && node.props.numberOfLines === 5);
  const playIcon = () => inside(storyPlay(), (node) => node.type === 'Ionicons');
  // quantas cenas vivas (CenaViva: no app, uma WebView cada) a capa monta com as props que a tela deu: quem decide é
  // a GradientCover de verdade (a camada viva só monta com live ou narration)
  const liveScenes = (cover) => (layerOf(coverOf(cover.props)) ? 1 : 0);
  const refresh = () => manifestScreen.update({});
  const narrateAs = (patch) => {
    Object.assign(manifestNarration, patch);
    refresh();
  };

  // parada: a imagem da cena da manifestação com o começo da história e o ▶
  assert.ok(storyCover() && storyCover().type === 'GradientCover', 'Sua história: um vídeo — a cena da manifestação no lugar do texto');
  assert.ok(
    storyCover().props.visualKey === 'k-historia' &&
      storyCover().props.visualKey === heroCover().props.visualKey &&
      storyCover().props.sceneCategory === 'Peace' &&
      storyCover().props.sceneCategory === heroCover().props.sceneCategory &&
      storyCover().props.readyScene === heroCover().props.readyScene &&
      storyCover().props.readyScene?.id === 'neutral-Peace',
    'a mesma cena da capa: a imagem dela ou, sem ela, a cena pronta das respostas'
  );
  assert.ok(storyCover().props.narration == null && !storyCover().props.live, 'parada: a história é imagem, sem cena viva');
  assert.ok(
    openingText() && openingText().props.children === storyOpening,
    'parada: o COMEÇO da história (as primeiras frases inteiras) sobre a imagem'
  );
  assert.ok(
    inside(storyCover(), (node) => node === storyPlay()) &&
      storyPlay().props.accessibilityRole === 'button' &&
      storyPlay().props.accessibilityLabel === 'Ouvir a narrativa' &&
      playIcon().props.name === 'play',
    'o ▶ por cima da cena: um botão com nome'
  );
  assert.ok(!fullStoryShown(), 'parada: a história inteira fica em "Ler o texto" (fechado)');
  assert.ok(heroCover().props.live === true && !heroCover().props.narration, 'parada: a capa é a cena viva da tela, sem palavras');
  assert.deepStrictEqual(
    [liveScenes(heroCover()), liveScenes(storyCover())],
    [1, 0],
    'parada: uma cena viva na tela, a da capa; a história não monta CenaViva'
  );
  const storyStill = coverOf(storyCover().props);
  await settle(storyStill, typed('Image'), 'imagem parada da história');
  assert.ok(
    typed('Image')(storyStill).props.source === storyCover().props.readyScene.source &&
      typed('ReadySceneLabel')(storyStill) &&
      !layerOf(storyStill),
    'parada: a cena pronta como imagem (sem WebView), com o rótulo honesto'
  );
  assert.ok(
    veilAt(storyStill) > layers(storyStill).indexOf(typed('Image')(storyStill)),
    'a imagem parada leva o véu de imagem por cima (o começo e o rótulo claros ficam legíveis)'
  );
  storyStill.unmount();
  // a 1ª frase sozinha já passa de ~140 letras: ela inteira (o começo nunca fica vazio)
  const longFirst = `${'Eu caminho pela areia clara '.repeat(6).trim()}.`;
  manifestState = { ...manifestState, manifestations: [{ ...manifestItem, story: `${longFirst} Depois descanso.` }] };
  refresh();
  assert.strictEqual(openingText().props.children, longFirst, '1ª frase longa: o começo é ela inteira');
  manifestState = { ...manifestState, manifestations: [manifestItem] };
  refresh();

  // o ▶ começa a voz no MESMO toque: destrava o áudio e pede a história, sem esperar nada (nem a cena viva)
  voiceCalls.length = 0;
  storyPlay().props.onPress();
  assert.deepStrictEqual(voiceCallNames(), ['prime', 'playPersonal'], 'o ▶ começa a voz no MESMO toque (nenhum await antes)');
  const storyRequest = voiceCalls[1][1];
  assert.ok(
    storyRequest.text === manifestStory && storyRequest.playbackId === 'manifestation:m-historia' && storyRequest.lang === 'pt',
    'a voz conta a história inteira desta manifestação'
  );
  narrateAs({ activePlaybackId: 'manifestation:m-historia', phase: 'loading', progress: 0 });
  assert.deepStrictEqual(
    storyCover().props.narration,
    { text: spokenStory, progress: 0, active: false },
    'carregando: a cena da história monta e espera a voz, nenhuma palavra antes dela'
  );
  // tocando: as palavras surgem na cena da história, no ritmo da voz; a capa não as repete e fica na imagem parada
  narrateAs({ phase: 'playing', progress: 0.4 });
  assert.deepStrictEqual(
    storyCover().props.narration,
    { text: spokenStory, progress: 0.4, active: true },
    'tocando: as palavras que a voz diz surgem na cena da história, no ritmo dela'
  );
  assert.ok(!openingText(), 'tocando: o começo parado sai (as palavras são as da voz)');
  assert.ok(!heroCover().props.narration, 'tocando: a capa não repete as palavras');
  assert.strictEqual(
    manifestScreen.where((node) => !!node.props.narration && node !== storyCover()),
    null,
    'um lugar só para as palavras: a cena da história'
  );
  assert.ok(heroCover().props.live === false, 'tocando: a capa fica na imagem parada');
  assert.deepStrictEqual(
    [liveScenes(heroCover()), liveScenes(storyCover())],
    [0, 1],
    'tocando: uma cena viva na tela, a da história; a capa nenhuma'
  );
  // a capa continua capa: o texto dela à vista e no leitor de tela
  const heroQuote = inside(heroCover(), (node) => node.type === 'Text' && node.props.children === 'Eu escolho a paz.');
  const heroText = heroQuote && inside(heroCover(), (node) => node.type === 'View' && !!inside(node, (child) => child === heroQuote));
  assert.ok(
    heroText &&
      flat(heroText.props.style).opacity !== 0 &&
      !heroText.props['aria-hidden'] &&
      heroText.props.importantForAccessibility !== 'no-hide-descendants',
    'tocando: a afirmação da capa segue à vista e no leitor de tela'
  );
  assert.ok(storyPlay().props.accessibilityLabel === 'Pausar a narrativa' && playIcon().props.name === 'pause', 'tocando: o mesmo botão pausa');
  // pausar e continuar pelo vídeo: os controles de sempre da narração
  voiceCalls.length = 0;
  storyPlay().props.onPress();
  narrateAs({ phase: 'paused' });
  assert.deepStrictEqual(
    storyCover().props.narration,
    { text: spokenStory, progress: 0.4, active: false },
    'pausada: as palavras ficam onde a voz parou e a cena para'
  );
  assert.strictEqual(heroCover().props.live, false, 'pausada: a capa segue na imagem parada');
  storyPlay().props.onPress();
  assert.deepStrictEqual(voiceCalls, ['pause', 'resume'], 'pausar e continuar pelo vídeo: os controles de sempre');
  // folha do compartilhar aberta com a voz tocando: nada anima por trás (o gravador é a vez dela)
  narrateAs({ phase: 'playing' });
  manifestShare.open = true;
  refresh();
  assert.ok(storyCover().props.narration.active === false && heroCover().props.live === false, 'folha aberta: a história e a capa param');
  manifestShare.open = false;
  refresh();
  assert.strictEqual(storyCover().props.narration.active, true, 'folha fechada: a história volta a animar com a voz');
  // a voz terminou: a imagem com o começo de novo; a capa volta a ser a cena viva
  narrateAs({ activePlaybackId: null, lastCompletedPlaybackId: 'manifestation:m-historia', phase: 'idle', progress: 1 });
  assert.ok(
    storyCover().props.narration == null && openingText() && openingText().props.children === storyOpening,
    'a voz terminou: a imagem com o começo da história de novo'
  );
  assert.ok(heroCover().props.live === true && !heroCover().props.narration, 'a voz terminou: a capa volta a ser a cena viva');
  assert.deepStrictEqual(practiceToggles, ['m-historia'], 'o fim da história registra a prática do dia');

  // o play da narrativa em áudio toca o MESMO vídeo: a voz começa no toque e SÓ DEPOIS a tela mede onde a história
  // está agora e desce até ela
  voiceCalls.length = 0;
  storyScrolls.length = 0;
  audioPlay().props.onPress();
  assert.deepStrictEqual(
    voiceCallNames(),
    ['prime', 'playPersonal', 'measure'],
    'o play da narrativa em áudio começa a voz no mesmo toque; só depois mede onde a história está'
  );
  await tick();
  assert.deepStrictEqual(storyScrolls, [{ y: 1480, animated: true }], 'e leva a tela até a história em vídeo, onde as palavras aparecem');
  narrateAs({ activePlaybackId: 'manifestation:m-historia', lastCompletedPlaybackId: null, phase: 'playing', progress: 0.2 });
  assert.deepStrictEqual(storyCover().props.narration, { text: spokenStory, progress: 0.2, active: true }, 'o mesmo vídeo conta a história');
  audioPlay().props.onPress();
  await tick();
  assert.ok(voiceCalls[voiceCalls.length - 1] === 'pause' && storyScrolls.length === 1, 'pausar pelo áudio: sem rolar a tela');
  narrateAs({ activePlaybackId: null, phase: 'idle', progress: 0 });
  // o que fica acima da história cresceu e a empurrou para baixo (no site, sem novo onLayout): o play mede na hora
  storyAt.y = 1720;
  storyScrolls.length = 0;
  audioPlay().props.onPress();
  await tick();
  assert.deepStrictEqual(
    storyScrolls,
    [{ y: 1720, animated: true }],
    'a história desceu (o conteúdo acima cresceu): o play a mede na hora do toque e desce até onde ela está agora'
  );
  narrateAs({ activePlaybackId: null, phase: 'idle', progress: 0 });

  // "Ler o texto": logo abaixo do vídeo, um botão com estado aberto/fechado; abre e fecha a história inteira
  const blockParts = [].concat(storyBlock().props.children).flat(Infinity).filter(Boolean);
  assert.strictEqual(blockParts.indexOf(readToggle()), blockParts.indexOf(storyCover()) + 1, '"Ler o texto" logo abaixo do vídeo');
  assert.ok(
    readToggle().props.accessibilityRole === 'button' &&
      readToggle().props.accessibilityLabel === 'Ler o texto' &&
      readToggle().props['aria-expanded'] === false &&
      !fullStoryShown(),
    '"Ler o texto": um botão, fechado por padrão'
  );
  readToggle().props.onPress();
  manifestScreen.flush();
  assert.ok(readToggle().props['aria-expanded'] === true && fullStoryShown(), '"Ler o texto" abre a história inteira');
  readToggle().props.onPress();
  manifestScreen.flush();
  assert.ok(readToggle().props['aria-expanded'] === false && !fullStoryShown(), '"Ler o texto" fecha de novo');

  // a voz falhou depois do ▶: o aviso aparece ali mesmo, entre o vídeo e "Ler o texto" (o leitor de tela anuncia), e
  // a história abre sozinha — o aviso aponta para "Ler o texto", não para um texto "abaixo" que agora fica fechado
  const realPlayPersonal = manifestNarration.playPersonal;
  manifestNarration.playPersonal = (request) => {
    voiceCalls.push(['playPersonal', request]);
    return Promise.resolve({ ok: false, error: 'tts_unavailable' });
  };
  refresh();
  storyPlay().props.onPress();
  await tick();
  manifestScreen.flush();
  const failLine = byTestID('manifestation-story-failed')();
  const failParts = [].concat(storyBlock().props.children).flat(Infinity).filter(Boolean);
  assert.ok(
    failLine &&
      failParts.indexOf(failLine) === failParts.indexOf(storyCover()) + 1 &&
      failParts.indexOf(readToggle()) === failParts.indexOf(failLine) + 1 &&
      failLine.props.accessibilityLiveRegion === 'polite',
    'a voz falhou depois do ▶: o aviso ali mesmo, entre o vídeo e "Ler o texto", anunciado ao leitor de tela'
  );
  assert.ok(String(failLine.props.children).includes('“Ler o texto”'), 'o aviso da falha aponta para "Ler o texto"');
  assert.ok(readToggle().props['aria-expanded'] === true && fullStoryShown(), 'a voz falhou: a história abre sozinha em "Ler o texto"');
  manifestNarration.playPersonal = realPlayPersonal;
  // nos dois idiomas o aviso cita o botão pelo nome que ele tem na tela
  const screenCopy = (key) => {
    const found = new RegExp(`\\s${key}: \\{\\s*en: '([^']*)',\\s*pt: '([^']*)'`).exec(screen('ManifestationScreen.js'));
    return found ? { en: found[1], pt: found[2] } : { en: '', pt: '' };
  };
  const failCopy = screenCopy('audioFail');
  const readCopy = screenCopy('readText');
  assert.ok(
    !!readCopy.en && failCopy.en.includes(`“${readCopy.en}”`) && !!readCopy.pt && failCopy.pt.includes(`“${readCopy.pt}”`),
    'o aviso da falha cita "Ler o texto" / "Read the text" em pt e en'
  );

  // sem voz pessoal (o app nesta versão): a imagem com o começo e "Ler o texto", sem um ▶ que não tocaria nada
  manifestNarration.personalNarrationAvailable = false;
  refresh();
  assert.ok(!storyPlay() && openingText() && readToggle(), 'sem voz: sem ▶; o começo e o texto ficam');
  manifestNarration.personalNarrationAvailable = true;
  // folha aberta, parada: nenhuma cena viva (a capa vira imagem; a história já é)
  manifestShare.open = true;
  refresh();
  assert.deepStrictEqual([liveScenes(heroCover()), liveScenes(storyCover())], [0, 0], 'folha aberta: nenhuma cena viva na tela');
  manifestShare.open = false;
  refresh();

  // nenhum quadro em branco na troca da imagem parada pela cena viva: a camada viva nasce transparente e só mostra a
  // cena quando pinta (§19; no app, a WebView inteira subindo) — até lá, e enquanto ela pinta, a imagem parada fica
  // por baixo. Quadro a quadro, a capa de verdade com as props que a tela dá a cada estado: à vista é a mesma imagem
  // do quadro anterior (mesmo lugar, mesma key: o React a mantém; a que acabou de montar ainda carrega e entra com
  // fade); pintada é a cena da camada que já deu onReady (camada nova nasce sem pintar)
  const watchFrames = async (cover, label) => {
    const frames = [];
    let painted = false;
    let before = null;
    const tree = app.mount(
      (props) => {
        const frame = GradientCover(props);
        const slots = [].concat(frame.props.children);
        const at = slots.findIndex((node) => !!node && node.type === 'Image' && node.props.source === props.readyScene.source);
        const still = at < 0 ? null : `${at}:${slots[at].key}`;
        const layer = !!inside(frame, (node) => node.type === 'CoverScene');
        if (!layer) painted = false;
        frames.push({ shown: !!still && still === before, layer, painted: layer && painted });
        before = still;
        return frame;
      },
      { accent: 0, ...cover().props }
    );
    await settle(tree, typed('Image'), label);
    frames.length = 0;
    return {
      frames,
      follow: () => tree.update(cover().props),
      paint: () => {
        painted = true;
      },
      unmount: () => tree.unmount(),
    };
  };
  const blankFrame = (watch) => watch.frames.findIndex((frame) => !frame.shown && !frame.painted);
  manifestShare.open = true; // a capa parada, como com a folha aberta (no app: fora de foco)
  refresh();
  const heroFrames = await watchFrames(heroCover, 'capa parada antes de a folha fechar');
  const storyFrames = await watchFrames(storyCover, 'história parada antes do ▶');
  const followFrames = () => [heroFrames, storyFrames].forEach((watch) => watch.follow());
  // a folha fecha (no app, o foco volta): a cena viva da capa monta, sobe e pinta
  manifestShare.open = false;
  refresh();
  followFrames();
  heroFrames.paint();
  // o ▶: a cena da história monta (a voz carregando, depois tocando) e pinta; a da capa sai
  storyPlay().props.onPress();
  narrateAs({ activePlaybackId: 'manifestation:m-historia', lastCompletedPlaybackId: null, phase: 'loading', progress: 0 });
  followFrames();
  narrateAs({ phase: 'playing', progress: 0.3 });
  followFrames();
  storyFrames.paint();
  // a voz termina: a cena da história sai; a da capa monta de novo
  narrateAs({ activePlaybackId: null, lastCompletedPlaybackId: 'manifestation:m-historia', phase: 'idle', progress: 1 });
  followFrames();
  assert.ok(storyFrames.frames.some((frame) => frame.layer && !frame.painted), 'a história passou pela cena viva subindo (antes de pintar)');
  assert.strictEqual(
    blankFrame(storyFrames),
    -1,
    'Sua história: do ▶ até a cena pintar e de volta no fim, nenhum quadro sem a imagem parada e sem a cena pintada'
  );
  assert.ok(
    heroFrames.frames.filter((frame) => frame.layer && !frame.painted).length >= 2,
    'a capa passou pela cena viva subindo (ao voltar da folha e no fim da história)'
  );
  assert.strictEqual(
    blankFrame(heroFrames),
    -1,
    'a capa: ao voltar da folha, ao tocar a história e no fim dela, nenhum quadro sem a imagem parada e sem a cena pintada'
  );
  heroFrames.unmount();
  storyFrames.unmount();

  // a imagem parada com readyScene (a do cartão do compartilhar, sem WebView): sem a imagem dela, a cena pronta com o
  // rótulo; com a dela, ela sem rótulo; enquanto a dela abre, nenhuma (a pronta não pisca); com a cena viva montada, a
  // imagem parada (a pronta ou a dela) segue por baixo até e enquanto a viva pinta, e o rótulo é um só, o da viva; a
  // capa parada não assina o estado do app (só o rótulo, que é outro componente)
  const stillScene = { id: 'beach-Peace', source: 'beach-Peace' };
  appReads = 0;
  const readyCover = coverOf({ readyScene: stillScene, sceneCategory: 'Peace' });
  assert.ok(
    typed('Image')(readyCover) &&
      typed('Image')(readyCover).props.source === 'beach-Peace' &&
      typed('ReadySceneLabel')(readyCover) &&
      !layerOf(readyCover),
    'sem a imagem dela: a cena pronta como imagem, com o rótulo, sem CenaViva'
  );
  assert.strictEqual(appReads, 0, 'a capa parada com a cena pronta não assina o estado do app');
  // no site o asset empacotado é um objeto com uri (no app, um número): a cena pronta se reconhece pela identidade,
  // nunca por ter uri — senão ela passava por imagem dela e ficava sem o rótulo
  const webAsset = { uri: '/assets/scenes/beach-Peace.jpg', width: 720, height: 900 };
  const webReady = coverOf({ readyScene: { id: 'beach-Peace', source: webAsset }, sceneCategory: 'Peace' });
  assert.ok(
    typed('Image')(webReady) && typed('Image')(webReady).props.source === webAsset && typed('ReadySceneLabel')(webReady),
    'site (asset com uri): a cena pronta com o rótulo honesto, o asset como veio'
  );
  const slowCover = coverOf({ readyScene: stillScene, visualKey: 'k-lenta-capa', sceneCategory: 'Peace' });
  for (let i = 0; i < 3; i++) await tick();
  slowCover.flush();
  assert.ok(!typed('Image')(slowCover) && !typed('ReadySceneLabel')(slowCover), 'a imagem dela abrindo: nenhuma (a cena pronta não pisca)');
  openVisual('k-lenta-capa');
  await settle(slowCover, typed('Image'), 'imagem dela na capa parada');
  assert.ok(
    typed('Image')(slowCover).props.source.uri === 'file:///document/k-lenta-capa.jpg' && !typed('ReadySceneLabel')(slowCover),
    'a imagem dela, sem o rótulo da cena pronta'
  );
  slowCover.unmount();
  const goneCover = coverOf({ readyScene: stillScene, visualKey: 'k-sumiu-capa', sceneCategory: 'Peace' });
  await settle(goneCover, typed('Image'), 'cena pronta no lugar da imagem que sumiu');
  assert.ok(
    typed('Image')(goneCover).props.source === 'beach-Peace' && typed('ReadySceneLabel')(goneCover),
    'a imagem dela sumiu: a cena pronta, com o rótulo'
  );
  goneCover.unmount();
  // a imagem parada por baixo da camada viva, com o véu de imagem entre as duas (o texto do card legível enquanto a
  // cena sobe)
  const stillUnderLayer = (tree) =>
    !!typed('Image')(tree) &&
    typed('Image')(tree).props.source === 'beach-Peace' &&
    !!layerOf(tree) &&
    layers(tree).indexOf(typed('Image')(tree)) < veilAt(tree) &&
    veilAt(tree) < layers(tree).indexOf(layerOf(tree));
  const liveReady = coverOf({ readyScene: stillScene, live: true, sceneCategory: 'Peace' });
  assert.ok(
    stillUnderLayer(liveReady) && !typed('ReadySceneLabel')(liveReady),
    'cena viva montada: a cena pronta parada fica por baixo até e enquanto ela pinta (sem rótulo dobrado: o da camada viva)'
  );
  const narratedReady = coverOf({ readyScene: stillScene, narration: { text: 'aa', progress: 0, active: false }, sceneCategory: 'Peace' });
  assert.ok(
    stillUnderLayer(narratedReady) && !typed('ReadySceneLabel')(narratedReady),
    'narrando: a cena pronta parada fica por baixo da cena narrada (sem rótulo dobrado: o da cena narrada)'
  );
  personalFiles['k-capa-dela'] = 'file:///document/capa-dela.jpg';
  const herLive = coverOf({ readyScene: stillScene, visualKey: 'k-capa-dela', live: true, sceneCategory: 'Peace' });
  await settle(herLive, typed('Image'), 'imagem dela por baixo da cena viva');
  assert.ok(
    typed('Image')(herLive).props.source.uri === 'file:///document/capa-dela.jpg' && layerOf(herLive),
    'com a cena viva, a imagem dela segue por baixo, como sempre'
  );
  herLive.unmount();

  // reduzir movimento com a história tocando: a cena que a tela monta desce pela capa, pela camada viva e pela cena
  // narrada até o CenaViva do site — imagem parada, as palavras continuam surgindo
  narrateAs({ activePlaybackId: 'manifestation:m-historia', phase: 'playing', progress: 0.5 });
  const storyLayer = app.mount(CoverScene, layerOf(coverOf(storyCover().props)).props);
  await settle(storyLayer, (tree) => typed('NarratedScene')(tree) && typed('NarratedScene')(tree).props.imageUri, 'cena narrada da história');
  assert.strictEqual(
    typed('NarratedScene')(storyLayer).props.label?.props.children,
    READY_LABEL,
    'sem imagem dela: a cena pronta da história com o rótulo honesto'
  );
  const storyNarrated = app.mount(NarratedScene, typed('NarratedScene')(storyLayer).props);
  storyNarrated.tree.props.onLayout({ nativeEvent: { layout: { width: 350, height: 437.5 } } });
  storyNarrated.flush();
  const storyCena = storyNarrated.find('CenaViva').props;
  global.window = browser;
  browser.reduce = true;
  try {
    const framesBefore = browser.frames.length;
    const calmStory = site.mount(WebScene, storyCena);
    await tick();
    calmStory.flush();
    assert.ok(
      storyCena.active === true && calmStory.tree.props.dataSet.active === 'false' && browser.frames.length === framesBefore,
      'reduzir movimento: a história tocando não anima (imagem parada)'
    );
    assert.ok(words(calmStory.find('canvas').props.ref.current.calls).length > 0, 'reduzir movimento: as palavras continuam surgindo');
    assert.strictEqual(calmStory.tree.props.accessibilityLabel, spokenStory, 'o leitor de tela lê a história inteira que a voz conta');
    calmStory.unmount();
  } finally {
    browser.reduce = false;
    delete global.window;
  }
  storyNarrated.unmount();
  storyLayer.unmount();
  manifestScreen.unmount();

  console.log(
    'Cena viva aprovada: mime, pedaços, intro estrelas → sol, partículas semeadas, legenda, 9:16, fonte da WebView, ' +
      'componentes do site e do app, gravador, imagem da cena, cena viva nos cards, narração com palavras e a história em vídeo'
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
