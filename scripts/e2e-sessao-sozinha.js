// Prova do pedido central da sessão diária (plano 1.0.3, Tarefa 8): UM toque no cartão da Home e a sessão de 7 minutos
// toca sozinha até o check-in, sem nenhum toque no meio. Roda contra um export local, nunca contra o site:
//   npx expo export -p web --clear && node scripts/e2e-sessao-sozinha.js     (sobe o servidor de dist/ sozinho)
//   EXPORT_DIR=output/t8-web node scripts/e2e-sessao-sozinha.js
//
// Como o teste é montado (nada disto entra no app):
// - Chrome SEM --autoplay-policy=no-user-gesture-required, e sem os 3 padrões do puppeteer que desligam o freio de
//   aba em segundo plano (o cenário C precisa do freio de verdade).
// - Nenhum page.evaluate/waitFor*/page.click do puppeteer: todos mandam userGesture: true ao Chrome, o que liberaria
//   o som sem toque nenhum. A página é lida por Runtime.evaluate com userGesture: false, e o único evento de entrada é
//   um clique real (Input.dispatchMouseEvent) no cartão `open-session`.
// - HTMLMediaElement.prototype.play põe playbackRate = 8 em todo elemento: o relógio da sessão é a trilha, então voz,
//   música e respiros encolhem juntos (~7 min viram ~1 min).
// - /api/gerar-audio é interceptado (A e C: um WAV curto válido; B: 500); o resto de /api/* responde 503; o Supabase
//   recebe uma sessão anônima de mentira; qualquer outro endereço de fora é bloqueado. Nada pago, nada sai.
const fs = require('fs');
const Module = require('module');
const path = require('path');
const { spawn } = require('child_process');
const puppeteer = require('puppeteer-core');

const ROOT = path.join(__dirname, '..');
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const STORAGE_KEY = '@stella_state_v2'; // context/AppContext.js
const AD_CONSENT_KEY = '@celeste_ad_consent_v1'; // utils/adTracking.web.js
const CLOUD_CONSENT_VERSION = 'celeste-cloud-processors-v2'; // constants/cloudConsent.js
const SHOT_DIR = path.join(ROOT, 'output', 'sessao-sozinha'); // fora do git
const VIEWPORT = { width: 390, height: 844, deviceScaleFactor: 1 };
const RATE = 8;
const CHECKIN_DEADLINE_MS = 120000; // plano: check-in em até 120 s
// Aba oculta: o relógio é a trilha (eventos do <audio>, não timers). Medido em 30/11 nesta configuração: os timers da
// aba oculta caem de ~90 para 1 por segundo, e mesmo assim C chegou ao check-in em 46,1 s contra 45,9 s do A. O prazo
// fica o mesmo do A: se a sessão passar a depender de timer, C estoura.
const HIDDEN_DEADLINE_MS = CHECKIN_DEADLINE_MS;
const BED_START_MS = 5000; // a trilha começa a andar até 5 s depois do toque
const SAMPLE_MS = 200;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tid = (id) => `[data-testid="${id}"]`;

const localDay = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// Um WAV de verdade (PCM 16 bits, 0,8 s de um tom baixo): o que a voz da Celeste devolveria, só que curto.
function shortWav(seconds = 0.8, rate = 22050) {
  const samples = Math.round(seconds * rate);
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write('WAVE', 8);
  wav.write('fmt ', 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i += 1) wav.writeInt16LE(Math.round(2000 * Math.sin((2 * Math.PI * 440 * i) / rate)), 44 + i * 2);
  return wav;
}
const WAV = shortWav();

// Sessão anônima de mentira para a voz da Celeste (o pedido de áudio leva o token dela); nada sai para a rede.
const jwtPart = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const mockSession = () => ({
  access_token: `${jwtPart({ alg: 'none', typ: 'JWT' })}.${jwtPart({ aud: 'authenticated', role: 'authenticated', sub: '00000000-0000-4000-8000-000000000001', exp: 4102444800 })}.e2e`,
  token_type: 'bearer',
  expires_in: 2147483647,
  expires_at: 4102444800,
  refresh_token: 'celeste-sessao-e2e-refresh-token',
  user: {
    id: '00000000-0000-4000-8000-000000000001',
    aud: 'authenticated',
    role: 'authenticated',
    app_metadata: { provider: 'anonymous', providers: ['anonymous'] },
    user_metadata: {},
    identities: [],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    is_anonymous: true,
  },
});

// Babel nos arquivos do projeto (utils em ESM), como em scripts/verificar-sessao-diaria.js; áudio e imagem viram só o
// caminho.
const ASSET_EXTENSIONS = ['.mp3', '.wav', '.png', '.jpg', '.webp'];
function load(relative) {
  const originalJs = Module._extensions['.js'];
  Module._extensions['.js'] = (loaded, filename) => {
    if (!filename.startsWith(ROOT) || filename.includes(`${path.sep}node_modules${path.sep}`)) {
      originalJs(loaded, filename);
      return;
    }
    const { transformSync } = require('@babel/core');
    const code = transformSync(fs.readFileSync(filename, 'utf8'), {
      filename,
      presets: ['babel-preset-expo'],
      sourceType: 'module',
    }).code;
    loaded._compile(code, filename);
  };
  for (const ext of ASSET_EXTENSIONS) {
    Module._extensions[ext] = (loaded, filename) => {
      loaded.exports = filename;
    };
  }
  try {
    return require(path.join(ROOT, relative));
  } finally {
    Module._extensions['.js'] = originalJs;
    for (const ext of ASSET_EXTENSIONS) delete Module._extensions[ext];
  }
}

const { createDailySession, localDailyTexts } = load('utils/dailySession.js');
const DESIRE = 'Viver com calma e presença na minha casa clara';

// Usuária NOVA com Cena-Âncora (a carga do app monta as 6 afirmações dela), a sessão diária na 1, a voz da Celeste
// liberada (a voz pessoal é pedida e cai no WAV interceptado) e o aviso de cookies do site já respondido.
const seedState = () => ({
  lang: 'pt',
  name: 'Teste',
  onboardingDone: true,
  profile: {
    desire: DESIRE,
    cloudConsentVersion: CLOUD_CONSENT_VERSION,
    cloudAdultConfirmed: true,
    cloudPersonalization: true,
    cloudNarrationConsent: true,
    cloudDreamConsent: true,
  },
  anchorSceneId: 'm-sessao',
  manifestations: [
    {
      id: 'm-sessao',
      origin: 'onboarding-anchor',
      title: 'Minha casa clara',
      category: 'Peace',
      lang: 'pt',
      story: 'Eu acordo na minha casa clara. A luz entra pela janela e eu respiro em paz.',
      affirmation: 'Eu escolho paz.',
      sessions: [],
      evidence: [],
    },
  ],
  morningRitual: { wakeSequence: ['anchor:m-sessao'] },
  dailySession: createDailySession(localDailyTexts({ desire: DESIRE, lang: 'pt', number: 1 })),
  favoriteAffirmations: [],
  savedVisions: [],
  visionPlays: [],
  affirmationDates: [],
});

// A sessão 1 com o estado que o app gravou: a mesma linha do tempo da tela, com os tempos reais dos clipes da voz dela.
function expectedTimeline(saved) {
  const { buildSessionTimeline } = load('utils/sessionTimeline.js');
  const { SESSION_CLIP_SECONDS } = load('constants/sessionAudio.js');
  const { DEFAULT_NARRATOR_ID } = load('constants/narrators.js');
  const narrator = (saved.narration && saved.narration.narratorId) || DEFAULT_NARRATOR_ID;
  return buildSessionTimeline({
    state: saved,
    lang: 'pt',
    dailyTexts: saved.dailySession.texts,
    number: saved.dailySession.number,
    dayISO: localDay(),
    clipSeconds: SESSION_CLIP_SECONDS[narrator].pt,
  });
}

// Roda antes de qualquer script da página: o play() a 8x, o registro de todo <audio> que tocou (os do app não ficam
// no DOM), cada troca de `data-item-index`, botões do fluxo antigo e os eventos de entrada que a página recebeu.
function instrument(rate) {
  const media = [];
  window.__media = media;
  window.__playing = 0;
  window.__items = [];
  window.__wakeSeen = '';
  window.__inputs = 0;
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function wrappedPlay(...args) {
    if (!media.includes(this)) {
      media.push(this);
      this.addEventListener('playing', () => {
        if (!this.__probe) window.__playing += 1;
      });
    }
    if (/\/trilha\//.test(this.src || '')) this.__bed = true;
    try {
      this.defaultPlaybackRate = rate;
      this.playbackRate = rate;
    } catch (_error) {}
    return play.apply(this, args);
  };
  for (const type of ['pointerdown', 'mousedown', 'click', 'keydown', 'touchstart']) {
    window.addEventListener(type, (event) => {
      if (event.isTrusted) window.__inputs += 1;
    }, true);
  }
  const look = () => {
    const node = document.querySelector('[data-item-index]');
    const value = node ? Number(node.getAttribute('data-item-index')) : NaN;
    const log = window.__items;
    if (value >= 0 && (!log.length || log[log.length - 1].i !== value)) {
      log.push({ i: value, at: Math.round(performance.now()), hidden: document.visibilityState === 'hidden' });
    }
    if (!window.__wakeSeen) {
      const old = document.querySelector('[data-testid="wake-next"],[data-testid="wake-resume"],[data-testid="wake-retry-voice"]');
      if (old) window.__wakeSeen = old.getAttribute('data-testid');
    }
  };
  new MutationObserver(look).observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['data-item-index', 'data-testid'],
  });
}

// A página lida sem gesto do usuário (o page.evaluate do puppeteer manda userGesture: true).
async function reader(page) {
  const cdp = await page.createCDPSession();
  return async (fn, ...args) => {
    const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', {
      expression: `(${fn})(...${JSON.stringify(args)})`,
      returnByValue: true,
      awaitPromise: true,
      userGesture: false,
    });
    if (exceptionDetails) throw new Error(`leitura da página: ${exceptionDetails.exception?.description || exceptionDetails.text}`);
    return result.value;
  };
}

const visible = (sel) => [...document.querySelectorAll(sel)].some((node) => node.getClientRects().length > 0);

async function waitFor(read, fn, args, timeout, message) {
  const end = Date.now() + timeout;
  for (;;) {
    try {
      if (await read(fn, ...args)) return;
    } catch (_error) {} // a página trocando de documento
    if (Date.now() > end) throw new Error(message);
    await sleep(100);
  }
}

async function startServer() {
  const dir = path.join(ROOT, process.env.EXPORT_DIR || 'dist');
  const jsDir = path.join(dir, '_expo', 'static', 'js', 'web');
  if (fs.existsSync(jsDir) && fs.readdirSync(jsDir).some((f) => fs.readFileSync(path.join(jsDir, f), 'utf8').includes('$rc_monthly'))) {
    throw new Error(`o export em ${dir} saiu com a prévia do paywall ligada (cache do Metro): rode npx expo export -p web --clear`);
  }
  const port = 4300 + Math.floor(Math.random() * 500);
  const child = spawn(process.execPath, [path.join(__dirname, 'serve-export.js'), dir, String(port)], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    child.stdout.once('data', resolve);
    child.once('exit', () => reject(new Error(`export local ausente em ${dir}: rode npx expo export -p web`)));
  });
  return { url: `http://127.0.0.1:${port}`, stop: () => child.kill() };
}

// Toda a rede da página: o próprio export passa; /api/gerar-audio responde conforme `voice`; nada sai para fora.
function routeNetwork(page, voice, net) {
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.protocol === 'data:' || url.protocol === 'blob:') return void request.continue().catch(() => {});
    if (url.hostname === '127.0.0.1') {
      if (url.pathname === '/api/gerar-audio' && request.method() === 'POST') {
        net.audio += 1;
        return void request
          .respond(
            voice === 'ok'
              ? { status: 200, contentType: 'audio/wav', body: WAV }
              : { status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'audio_unavailable' }) }
          )
          .catch(() => {});
      }
      if (url.pathname.startsWith('/api/')) {
        net.otherApi.add(url.pathname);
        return void request
          .respond({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'unavailable' }) })
          .catch(() => {});
      }
      return void request.continue().catch(() => {});
    }
    if (url.pathname.endsWith('/auth/v1/signup')) {
      // outro endereço (Supabase): a resposta de mentira precisa liberar a origem, senão o navegador a recusa
      const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
      return void request
        .respond(
          request.method() === 'POST'
            ? { status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(mockSession()) }
            : { status: 204, headers: cors }
        )
        .catch(() => {});
    }
    net.blocked.add(url.host);
    return void request.abort().catch(() => {});
  });
}

// Uma aba nova num perfil limpo, com a usuária semeada e a Home de pé. Semeia com o app parado (numa página estática
// do mesmo endereço): com o app de pé, uma gravação dele ainda na fila poderia passar por cima da semente.
async function openHome(context, base, voice, state = seedState()) {
  const page = await context.newPage();
  const errors = [];
  const net = { audio: 0, otherApi: new Set(), blocked: new Set() };
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.setViewport(VIEWPORT);
  await page.setRequestInterception(true);
  routeNetwork(page, voice, net);
  await page.evaluateOnNewDocument(instrument, RATE);
  const read = await reader(page);
  await page.goto(`${base}/legal.css`, { waitUntil: 'load', timeout: 60000 });
  await read(
    (key, value, consentKey) => {
      localStorage.setItem(key, JSON.stringify(value));
      localStorage.setItem(consentKey, 'denied');
      return true;
    },
    STORAGE_KEY,
    state,
    AD_CONSENT_KEY
  );
  await page.goto(`${base}/`, { waitUntil: 'networkidle2', timeout: 60000 });
  await waitFor(read, visible, [tid('open-session')], 30000, 'o cartão da sessão não apareceu na Home');
  return { page, read, errors, net };
}

// Afirmação 1: sem o toque nada toca, e a página não pode tocar som sozinha (o navegador recusa). Com a flag de
// autoplay o play() da sonda passa e esta afirmação cai.
async function assertNoAutoplay(read) {
  await sleep(1500); // tempo de o app tentar alguma coisa sozinho
  const before = await read(async (wavBase64) => {
    const quiet = window.__media.every((media) => media.paused) && window.__playing === 0;
    const probe = new Audio(`data:audio/wav;base64,${wavBase64}`);
    probe.__probe = true;
    let outcome;
    try {
      await probe.play();
      outcome = 'tocou';
      probe.pause();
    } catch (error) {
      outcome = error.name;
    }
    return { quiet, outcome, played: window.__playing };
  }, WAV.toString('base64'));
  if (!before.quiet) throw new Error(`afirmação 1: um <audio> tocou antes do toque (${before.played} "playing")`);
  if (before.outcome !== 'NotAllowedError') {
    throw new Error(`afirmação 1: a página tocou som sem toque nenhum (play() da sonda: ${before.outcome}) — o teste está com autoplay liberado`);
  }
}

// O único evento de entrada do cenário: um clique real (pelo protocolo do navegador) no cartão, longe do ⓘ.
let inputsSent = 0;
async function tapSessionCard(page, read) {
  const point = await read(() => {
    const card = [...document.querySelectorAll('[data-testid="open-session"]')].find((node) => node.getClientRects().length);
    const rect = card.getBoundingClientRect();
    const x = rect.left + rect.width * 0.3;
    const y = rect.top + rect.height * 0.5;
    const hit = document.elementFromPoint(x, y);
    const info = card.querySelector('[data-testid="session-info"]');
    return { x, y, ok: !!hit && card.contains(hit) && !(info && info.contains(hit)) };
  });
  if (!point.ok) throw new Error('o cartão da sessão está coberto no ponto do toque');
  inputsSent += 1;
  await page.mouse.click(point.x, point.y);
  return Date.now();
}

const sampleOf = () => {
  const node = document.querySelector('[data-item-index]');
  const bed = window.__media.find((media) => media.__bed);
  const shown = (id) => [...document.querySelectorAll(`[data-testid="${id}"]`)].some((n) => n.getClientRects().length > 0);
  return {
    i: node ? Number(node.getAttribute('data-item-index')) : null,
    bed: bed ? { paused: bed.paused, t: bed.currentTime, rate: bed.playbackRate } : null,
    checkin: shown('session-checkin'),
    start: shown('session-start'),
    words: shown('session-words'),
    device: shown('session-device-voice-notice'),
    hidden: document.visibilityState === 'hidden',
    path: location.pathname,
  };
};

// Um cenário inteiro: toque, depois só olhar. `hideAfterItem`: abre outra aba e a traz para a frente quando a sessão
// chega a esse item (cenário C).
async function runScenario(browser, base, { name, voice, hideAfterItem = null, deadline = CHECKIN_DEADLINE_MS }) {
  const context = await browser.createBrowserContext();
  try {
    const { page, read, errors, net } = await openHome(context, base, voice);
    await assertNoAutoplay(read);
    const timeline = expectedTimeline(await read((key) => JSON.parse(localStorage.getItem(key)), STORAGE_KEY));
    const n = timeline.length;
    const inputsBefore = inputsSent;
    const tappedAt = await tapSessionCard(page, read);
    const inputsAfterTap = inputsSent;
    const pageInputsAfterTap = await read(() => window.__inputs);

    const samples = [];
    let other = null;
    let hiddenSeen = false;
    let checkinAt = 0;
    while (Date.now() - tappedAt < deadline) {
      const sample = await read(sampleOf).catch(() => null);
      if (sample) {
        sample.at = Date.now() - tappedAt;
        samples.push(sample);
        if (sample.start) throw new Error(`${name}: a sessão abriu no ▶ — o toque não destravou a trilha`);
        if (sample.checkin) {
          checkinAt = sample.at;
          break;
        }
        if (sample.hidden) hiddenSeen = true;
        if (hideAfterItem !== null && !other && sample.i >= hideAfterItem) {
          other = await context.newPage();
          await other.goto('about:blank');
          await other.bringToFront();
        }
      }
      await sleep(SAMPLE_MS);
    }
    const end = await read(() => ({ items: window.__items, wake: window.__wakeSeen, inputs: window.__inputs }));
    const indices = end.items.map((entry) => entry.i);
    await page.screenshot({ path: path.join(SHOT_DIR, `${name}-fim.png`) }).catch(() => {});
    const last = samples[samples.length - 1] || {};
    const where = `item ${last.i}, ${indices.length} trocas [${indices.join(',')}]`;

    if (!checkinAt) throw new Error(`${name}: o check-in não apareceu em ${Math.round(deadline / 1000)} s (${where})`);
    // Afirmação 2 (e 3 e 4 também, pela mesma régua): todos os itens, em ordem, nenhum repetido, nenhum pulado.
    const expected = Array.from({ length: n }, (_, i) => i);
    if (indices.join(',') !== expected.join(',')) {
      throw new Error(`${name}: itens fora de ordem, repetidos ou pulados: [${indices.join(',')}], esperado 0..${n - 1}`);
    }
    if (end.wake) throw new Error(`${name}: o botão antigo "${end.wake}" apareceu na página`);
    // Afirmação 5: depois do primeiro toque, nenhum evento de entrada saiu do script nem chegou à página.
    if (inputsAfterTap - inputsBefore !== 1 || inputsSent !== inputsAfterTap) {
      throw new Error(`${name}: o script mandou ${inputsSent - inputsAfterTap} evento(s) de entrada depois do primeiro toque`);
    }
    if (end.inputs !== pageInputsAfterTap) {
      throw new Error(`${name}: a página recebeu ${end.inputs - pageInputsAfterTap} evento(s) de entrada depois do primeiro toque`);
    }
    if (errors.length) throw new Error(`${name}: erro de página: ${errors[0]}`);

    // A trilha andando o tempo todo: desde que começa a soar (até 5 s depois do toque), toda amostra antes do
    // check-in tem paused === false e currentTime maior que a anterior.
    const playing = samples.filter((sample) => !sample.checkin);
    const firstSound = playing.findIndex((sample) => sample.bed && sample.bed.t > 0);
    const bedSamples = firstSound < 0 ? [] : playing.slice(firstSound);
    let bedProblem = firstSound < 0 || playing[firstSound].at > BED_START_MS ? 'a trilha não começou a andar em 5 s' : '';
    for (let k = 0; k < bedSamples.length && !bedProblem; k += 1) {
      const { bed, at } = bedSamples[k];
      if (!bed || bed.paused) bedProblem = `parada em ${at} ms`;
      else if (k && !(bed.t > bedSamples[k - 1].bed.t)) bedProblem = `currentTime não cresceu em ${at} ms (${bedSamples[k - 1].bed.t} → ${bed.t})`;
      else if (bed.rate !== RATE) bedProblem = `ritmo ${bed.rate}, esperado ${RATE}`;
    }

    return {
      name,
      n,
      extraInputs: inputsSent - inputsAfterTap + (end.inputs - pageInputsAfterTap),
      seconds: checkinAt / 1000,
      samples: bedSamples.length,
      bedStartMs: firstSound < 0 ? null : playing[firstSound].at,
      bedProblem,
      bedSeconds: bedSamples.length ? bedSamples[bedSamples.length - 1].bed.t : 0,
      audioRequests: net.audio,
      otherApi: [...net.otherApi],
      blocked: [...net.blocked],
      // segmentos com texto na tela (a voz falhou), fora o passo da semana, que sempre aparece
      textOn: [...new Set(samples.filter((s) => s.words && timeline[s.i] && timeline[s.i].kind !== 'journey').map((s) => timeline[s.i].kind))],
      deviceVoice: samples.some((sample) => sample.device),
      hiddenSeen,
      hiddenItems: end.items.filter((entry) => entry.hidden).length,
      hiddenAt: other ? (samples.find((sample) => sample.hidden) || {}).at : null,
    };
  } finally {
    await context.close().catch(() => {});
  }
}

async function main() {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const server = process.env.TARGET_URL ? { url: process.env.TARGET_URL, stop() {} } : await startServer();
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    // sem a flag de autoplay; o freio de aba em segundo plano fica ligado, como no Chrome de qualquer pessoa
    ignoreDefaultArgs: [
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
    ],
    args: ['--no-sandbox', '--lang=pt-BR'],
  });
  const failures = [];
  const results = {};
  const scenario = async (key, options, check) => {
    try {
      const result = await runScenario(browser, server.url, options);
      check(result);
      results[key] = result;
      console.log(`  ${key}: ${JSON.stringify(result)}`);
    } catch (error) {
      failures.push(`${key}: ${String(error.message || error).slice(0, 500)}`);
    }
  };
  try {
    await scenario('A', { name: 'A-voz-ok', voice: 'ok' }, (r) => {
      if (r.bedProblem) throw new Error(`afirmação 2: trilha ${r.bedProblem}`);
      if (!r.audioRequests) throw new Error('a voz da Celeste não foi pedida (o cenário não passou pela voz pessoal)');
      if (r.textOn.length || r.deviceVoice) throw new Error(`com a voz respondendo, caiu para texto na tela (${r.textOn}) ou voz do aparelho`);
    });
    await scenario('B', { name: 'B-voz-falha', voice: 'fail' }, (r) => {
      if (!r.audioRequests) throw new Error('a voz da Celeste não foi pedida (a falha não foi exercida)');
      if (!r.textOn.length) throw new Error('nenhum item mostrou o texto: a falha de voz não passou pelo caminho de falha');
    });
    await scenario('C', { name: 'C-aba-oculta', voice: 'ok', hideAfterItem: 3, deadline: HIDDEN_DEADLINE_MS }, (r) => {
      if (!r.hiddenSeen || !r.hiddenItems) throw new Error(`a aba da sessão não ficou oculta no meio (${r.hiddenItems} itens ocultos)`);
    });
  } finally {
    await browser.close();
    server.stop();
  }
  if (failures.length) {
    console.error(`sessao sozinha: FALHOU\n  ${failures.join('\n  ')}`);
    process.exit(1);
  }
  console.log(
    `sessao sozinha: ok (A ${results.A.n} itens em ${results.A.seconds.toFixed(1)} s, B falha de voz, C aba oculta, ${results.A.extraInputs + results.B.extraInputs + results.C.extraInputs} toques depois do primeiro)`
  );
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`sessao sozinha: FALHOU - ${String(error.message || error).slice(0, 600)}`);
    process.exit(1);
  });
}

module.exports = { RATE, WAV, instrument, routeNetwork, seedState, startServer, STORAGE_KEY, AD_CONSENT_KEY, localDay };
