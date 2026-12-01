// Sessão diária de ponta a ponta no navegador (390x844), usuária nova semeada: cartão da Home -> sessão tocando sozinha
// -> check-in por texto -> "Volta amanhã" -> Home em "Feita hoje". Roda contra um export local:
//   npx expo export -p web --clear && node scripts/e2e-sessao.js    (sobe o servidor de dist/ sozinho)
//   TARGET_URL=http://127.0.0.1:4317 node scripts/e2e-sessao.js     (servidor já de pé)
// A prova de que a sessão anda sem toque nenhum (sem flag de autoplay, aba oculta, voz falhando) é a do
// scripts/e2e-sessao-sozinha.js; aqui vale o fluxo. Mesma montagem: play() a 8x, voz e rede interceptadas.
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');
const { RATE, STORAGE_KEY, AD_CONSENT_KEY, instrument, localDay, routeNetwork, seedState, startServer } = require('./e2e-sessao-sozinha');

const ROOT = path.join(__dirname, '..');
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const SHOT_DIR = path.join(ROOT, 'output', 'sessao-e2e'); // fora do git
const VIEWPORT = { width: 390, height: 844, deviceScaleFactor: 1 };
const NOTE = 'Vi um sinal no caminho.';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tid = (id) => `[data-testid="${id}"]`;

function fail(message) {
  throw new Error(message);
}

// O mesmo testID pode existir numa tela escondida da pilha (a Home atrás da sessão): vale o que está à vista.
const shown = (page, id) =>
  page.evaluate((sel) => [...document.querySelectorAll(sel)].some((node) => node.getClientRects().length > 0), tid(id));

const waitShown = (page, id, timeout, message) =>
  page
    .waitForFunction(
      (sel) => [...document.querySelectorAll(sel)].find((node) => node.getClientRects().length > 0) || false,
      { timeout, polling: 100 },
      tid(id)
    )
    .catch(() => fail(message || `"${id}" não apareceu na tela`));

async function click(page, id, timeout = 20000) {
  const handle = await waitShown(page, id, timeout);
  await handle.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await sleep(150);
  await handle.click();
}

const visibleText = (page, id) =>
  page.evaluate((sel) => {
    const node = [...document.querySelectorAll(sel)].find((n) => n.getClientRects().length > 0);
    return node ? node.innerText : '';
  }, tid(id));

// Medida, não calculada: a largura que o documento realmente ocupa.
async function assertWidth(page, where, expected = VIEWPORT.width) {
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  if (width !== expected) fail(`${where}: largura do documento ${width}, esperado ${expected}`);
}

const pathOf = (page) => new URL(page.url()).pathname;
// Semeia o estado com o app parado (numa página estática do mesmo endereço): com o app de pé, uma gravação dele
// ainda na fila poderia passar por cima da semente.
async function seed(page, base, value) {
  await page.goto(`${base}/legal.css`, { waitUntil: 'load', timeout: 60000 });
  await page.evaluate(
    (key, state, consentKey) => {
      localStorage.setItem(key, JSON.stringify(state));
      localStorage.setItem(consentKey, 'denied'); // o aviso de cookies do site já respondido
    },
    STORAGE_KEY,
    value,
    AD_CONSENT_KEY
  );
}
const savedState = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || '{}'), STORAGE_KEY);

(async () => {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const server = process.env.TARGET_URL ? { url: process.env.TARGET_URL, stop() {} } : await startServer();
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--lang=pt-BR'] });
  const errors = [];
  try {
    const page = await browser.newPage();
    page.on('pageerror', (error) => errors.push(String(error)));
    await page.setViewport(VIEWPORT);
    await page.setRequestInterception(true);
    const net = { audio: 0, otherApi: new Set(), blocked: new Set() };
    routeNetwork(page, 'ok', net);
    await page.evaluateOnNewDocument(instrument, RATE);
    await seed(page, server.url, seedState());
    await page.goto(`${server.url}/`, { waitUntil: 'networkidle2', timeout: 60000 });

    // 1. Home: o cartão da sessão está na primeira tela, sem rolar, e vem antes do da Cena-Âncora.
    await waitShown(page, 'open-session', 30000);
    await waitShown(page, 'open-anchor-scene', 30000);
    const home = await page.evaluate(() => {
      const card = document.querySelector('[data-testid="open-session"]');
      const anchor = document.querySelector('[data-testid="open-anchor-scene"]');
      const rect = card.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return {
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        right: rect.right,
        height: window.innerHeight,
        anchorTop: anchor.getBoundingClientRect().top,
        before: !!(card.compareDocumentPosition(anchor) & Node.DOCUMENT_POSITION_FOLLOWING),
        reachable: !!hit && card.contains(hit),
        text: card.innerText,
      };
    });
    if (home.top < 0 || home.bottom > home.height || home.left < 0 || home.right > VIEWPORT.width || !home.reachable) {
      fail(`cartão da sessão fora da primeira tela: ${JSON.stringify(home)}`);
    }
    if (!home.before || home.bottom > home.anchorTop) fail(`cartão da sessão não vem antes do da Cena-Âncora: ${JSON.stringify(home)}`);
    if (!/Sessão 1/.test(home.text)) fail(`cartão sem "Sessão 1": ${home.text}`);
    if (!/7 min/.test(home.text)) fail(`cartão sem "7 min": ${home.text}`);
    if (!/dia [1-7] de 7/i.test(home.text)) fail(`cartão sem o dia da jornada: ${home.text}`);
    if ((await visibleText(page, 'session-streak')) !== '0') fail(`usuária nova com sequência ${await visibleText(page, 'session-streak')}`);
    if (/Feita hoje|Responder/.test(home.text)) fail(`cartão fora do estado "ouvir" antes da sessão: ${home.text}`);
    await assertWidth(page, 'Home');
    await page.screenshot({ path: path.join(SHOT_DIR, '01-home.png') });

    // 2. ⓘ abre a explicação e não abre a sessão.
    await click(page, 'session-info');
    await waitShown(page, 'session-info-sheet', 10000);
    const info = await visibleText(page, 'session-info-sheet');
    if (!/fone/i.test(info) || !/7 minutos/.test(info)) fail(`explicação incompleta: ${info}`);
    if (pathOf(page) !== '/') fail(`ⓘ navegou para ${pathOf(page)}`);
    await assertWidth(page, 'explicação');
    await sleep(400); // a explicação entra em fade
    const closeReachable = await page.$eval(tid('session-info-close'), (button) => {
      const rect = button.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return rect.bottom <= window.innerHeight && !!hit && button.contains(hit);
    });
    if (!closeReachable) fail('o botão de fechar a explicação está coberto ou fora da tela');
    await page.screenshot({ path: path.join(SHOT_DIR, '02-info.png') });
    // Tocar dentro da folha (num texto) não fecha; tocar no fundo fecha; o botão também.
    const inside = await page.$eval(tid('session-info-sheet'), (el) => {
      const rect = el.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + 30 };
    });
    await page.mouse.click(inside.x, inside.y);
    await sleep(500);
    if (!(await shown(page, 'session-info-sheet'))) fail('tocar dentro da explicação fechou a explicação');
    const sheetLabel = await page.$eval(tid('session-info-sheet'), (el) => {
      const button = el.closest('[role="button"]');
      return button ? button.getAttribute('aria-label') || 'botão' : '';
    });
    if (sheetLabel) fail(`a explicação está dentro de um botão ("${sheetLabel}"): o leitor de tela só lê o botão`);
    await page.mouse.click(6, 6);
    await page.waitForSelector(tid('session-info-sheet'), { hidden: true, timeout: 10000 })
      .catch(() => fail('tocar no fundo não fechou a explicação'));
    await click(page, 'session-info');
    await waitShown(page, 'session-info-sheet', 10000);
    await sleep(400);
    await click(page, 'session-info-close');
    await page.waitForSelector(tid('session-info-sheet'), { hidden: true, timeout: 10000 });

    // 3. Um toque abre a sessão já tocando (sem ▶), no endereço da sessão.
    await click(page, 'open-session');
    await waitShown(page, 'session-ring', 20000, 'a sessão não abriu tocando');
    if (pathOf(page) !== '/despertar/ouvir/session') fail(`o cartão abriu ${pathOf(page)}, esperado /despertar/ouvir/session`);
    if (await shown(page, 'session-start')) fail('a sessão aberta pelo cartão pediu o ▶');
    await assertWidth(page, 'sessão tocando');
    await page.screenshot({ path: path.join(SHOT_DIR, '03-sessao.png') });

    // 4. Sem nenhum toque, ela chega sozinha ao check-in.
    await waitShown(page, 'session-checkin', 120000, 'a sessão não chegou ao check-in em 120 s');
    if (!net.audio) fail('a voz da Celeste não foi pedida durante a sessão');
    await page.screenshot({ path: path.join(SHOT_DIR, '04-checkin.png') });

    // 5. Check-in por texto: enviar desligado sem texto, uma linha e enviar, "Volta amanhã" com a sequência em 1.
    const sendDisabled = await page.$eval(tid('checkin-send'), (el) => el.getAttribute('aria-disabled') === 'true' || el.disabled === true);
    if (!sendDisabled) fail('enviar ligado com o campo vazio');
    await click(page, 'checkin-text');
    await page.type(tid('checkin-text'), NOTE);
    await click(page, 'checkin-send');
    await waitShown(page, 'checkin-done', 10000, 'o check-in enviado não mostrou "Volta amanhã"');
    const done = await visibleText(page, 'checkin-done');
    if (!/Volta amanhã/.test(done)) fail(`check-in enviado sem "Volta amanhã": ${done}`);
    if ((await visibleText(page, 'checkin-streak')) !== '1') fail(`sequência depois do check-in: ${await visibleText(page, 'checkin-streak')}`);
    await assertWidth(page, 'check-in enviado');
    await page.screenshot({ path: path.join(SHOT_DIR, '05-checkin-enviado.png') });

    // 6. De volta à Home: cartão em "Feita hoje · volta amanhã" e o dia gravado uma vez.
    await click(page, 'session-close');
    await page
      .waitForFunction(
        () => {
          const card = [...document.querySelectorAll('[data-testid="open-session"]')].find((node) => node.getClientRects().length);
          return !!card && card.innerText.includes('Feita hoje');
        },
        { timeout: 15000 }
      )
      .catch(() => fail('a Home não mostrou o cartão em "Feita hoje" depois do check-in'));
    if (pathOf(page) !== '/') fail(`fechar a sessão levou a ${pathOf(page)}, esperado a Home`);
    if (!(await shown(page, 'session-state-tomorrow'))) fail('o cartão não está no estado "volta amanhã"');
    if ((await visibleText(page, 'session-streak')) !== '1') fail(`sequência na Home: ${await visibleText(page, 'session-streak')}`);
    await assertWidth(page, 'Home depois da sessão');
    await page.screenshot({ path: path.join(SHOT_DIR, '06-home-feita.png') });
    const today = localDay();
    const saved = await savedState(page);
    const ds = saved.dailySession || {};
    if (ds.number !== 1 || ds.heardOn !== today || ds.answeredOn !== today) {
      fail(`dailySession depois do check-in: ${JSON.stringify({ number: ds.number, heardOn: ds.heardOn, answeredOn: ds.answeredOn })}`);
    }
    const checkins = (ds.checkins || []).filter((item) => item.number === 1);
    if (checkins.length !== 1 || checkins[0].text !== NOTE || checkins[0].via !== 'text' || checkins[0].day !== today) {
      fail(`check-in gravado errado: ${JSON.stringify(ds.checkins)}`);
    }
    const anchor = (saved.manifestations || []).find((item) => item.id === 'm-sessao') || {};
    if (JSON.stringify(anchor.sessions) !== JSON.stringify([today])) fail(`sessions: ${JSON.stringify(anchor.sessions)}, esperado [${today}]`);
    if (!saved.guidedSession || saved.guidedSession.lastDoneOn !== today) {
      fail(`guidedSession.lastDoneOn = ${JSON.stringify(saved.guidedSession)}, esperado ${today}`);
    }

    // 7. Feita hoje, o toque continua abrindo a sessão (reouvir); parar volta à Home sem contar de novo.
    await click(page, 'open-session');
    await waitShown(page, 'session-ring', 20000, 'feita hoje, o cartão não abriu a sessão tocando');
    await click(page, 'session-stop');
    await page.waitForFunction(() => location.pathname === '/', { timeout: 10000 }).catch(() => fail('parar a sessão não voltou à Home'));
    const again = await savedState(page);
    if (JSON.stringify(((again.manifestations || []).find((item) => item.id === 'm-sessao') || {}).sessions) !== JSON.stringify([today])) {
      fail('reouvir e parar mudou os dias contados');
    }

    // 8. Aberta a frio (link, lembrete, recarga): um único ▶; o despertar comum segue no endereço dele.
    await page.goto(`${server.url}/despertar/ouvir/session`, { waitUntil: 'networkidle2', timeout: 60000 });
    await waitShown(page, 'session-start', 20000, '/despertar/ouvir/session aberta a frio não mostrou o ▶');
    if (await shown(page, 'session-ring')) fail('a sessão aberta a frio já estava tocando sem toque');
    await page.goto(`${server.url}/despertar/ouvir`, { waitUntil: 'networkidle2', timeout: 60000 });
    await page.waitForFunction(() => document.body.innerText.includes('Ouvir meu despertar'), { timeout: 20000 })
      .catch(() => fail('/despertar/ouvir deixou de abrir o despertar comum'));

    // 9. Tela estreita (320x480), no estado mais largo ("Feita hoje"): o dia da jornada aparece inteiro e nada sai
    // do cartão. Medido nos elementos, não lido do texto.
    await page.setViewport({ width: 320, height: 480, deviceScaleFactor: 1 });
    await page.goto(`${server.url}/`, { waitUntil: 'networkidle2', timeout: 60000 });
    await waitShown(page, 'open-session', 30000);
    const narrow = await page.evaluate(() => {
      const card = document.querySelector('[data-testid="open-session"]');
      const day = card.querySelector('[data-testid="session-day"]');
      const box = card.getBoundingClientRect();
      const outside = [...card.querySelectorAll('*')].filter((node) => {
        const rect = node.getBoundingClientRect();
        return rect.width > 0 && (rect.left < box.left - 0.5 || rect.right > box.right + 0.5 || rect.bottom > box.bottom + 0.5);
      }).length;
      return {
        left: box.left,
        right: box.right,
        outside,
        dayCut: day.scrollWidth > day.clientWidth + 1 || day.scrollHeight > day.clientHeight + 1,
        done: card.innerText.includes('Feita hoje'),
      };
    });
    if (!narrow.done) fail('320x480: o cartão deveria estar em "Feita hoje"');
    if (narrow.left < 0 || narrow.right > 320 || narrow.outside || narrow.dayCut) {
      fail(`320x480: cartão cortado ou vazando: ${JSON.stringify(narrow)}`);
    }
    await assertWidth(page, 'Home 320x480', 320);
    await page.screenshot({ path: path.join(SHOT_DIR, '07-home-320x480.png') });
    await page.setViewport(VIEWPORT);

    // 10. Sem Cena-Âncora não há sessão: o cartão não aparece e o link direto mostra o estado vazio.
    await seed(page, server.url, { ...seedState(), anchorSceneId: null, manifestations: [], morningRitual: {}, dailySession: null });
    await page.goto(`${server.url}/`, { waitUntil: 'networkidle2', timeout: 60000 });
    await waitShown(page, 'open-profile', 30000);
    await sleep(800);
    if (await page.$(tid('open-session'))) fail('sem Cena-Âncora o cartão da sessão apareceu');
    await page.screenshot({ path: path.join(SHOT_DIR, '08-home-sem-ancora.png') });
    await page.goto(`${server.url}/despertar/ouvir/session`, { waitUntil: 'networkidle2', timeout: 60000 });
    await waitShown(page, 'session-empty', 20000, 'sem Cena-Âncora o link direto não mostrou o estado vazio');

    if (errors.length) fail(`erro de página: ${errors[0]}`);
    if (net.blocked.size) fail(`a página tentou sair para: ${[...net.blocked].join(', ')}`);
    console.log('e2e sessao: ok');
  } finally {
    await browser.close();
    server.stop();
  }
})().catch((error) => {
  console.error(`e2e sessao: FALHOU - ${String(error.message || error).slice(0, 600)}`);
  process.exit(1);
});
