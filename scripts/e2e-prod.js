// Portão E2E do Celeste: percorre o onboarding INTEIRO em produção (ou TARGET_URL),
// verifica cada tela de chips, o paywall e a entrada no app principal.
// Nasceu de um bug real (08/2026): chips não apareciam porque o navegador
// estrangulava os timers do efeito de digitação em aba de fundo.
// Uso: node scripts/e2e-prod.js   (CHROME_PATH pra sobrescrever o Chrome)
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');
const { CLOUD_CONSENT_VERSION } = require('../constants/cloudConsent');
const { assertBundleCloudConfig } = require('./bundle-nuvem');
const { liveProviderBilling, providerBillingWarning } = require('./deploy-celeste-guards');

const URL = process.env.TARGET_URL || 'https://celeste-jet-two.vercel.app';
const USE_GEMINI = process.env.E2E_GEMINI === '1';
const CHROME =
  process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const SHOT_DIR = path.join(__dirname, 'e2e-shots');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const visibleLeafFn = `
  (t) => {
    const els = [...document.querySelectorAll('div, span, button')];
    return els.find(e => {
      if (e.children.length !== 0 || e.textContent.trim() !== t || e.offsetParent === null) return false;
      let n = e;
      for (let i = 0; i < 8 && n; i++) {
        const st = getComputedStyle(n);
        if (st.visibility === 'hidden' || parseFloat(st.opacity) < 0.5) return false;
        n = n.parentElement;
      }
      return true;
    }) || null;
  }
`;

async function waitAndClick(page, text, timeout = 30000, hooks = {}) {
  await page.waitForFunction(`(${visibleLeafFn})(${JSON.stringify(text)}) !== null`, {
    timeout,
    polling: 300,
  });
  await page.evaluate(
    `(() => { const el = (${visibleLeafFn})(${JSON.stringify(text)}); el.scrollIntoView({ block: 'center', inline: 'center' }); })()`
  );
  await sleep(250);
  const box = await page.evaluate(
    `(() => { const el = (${visibleLeafFn})(${JSON.stringify(text)}); const r = el.getBoundingClientRect(); return { x: r.x + r.width/2, y: r.y + r.height/2 }; })()`
  );
  if (typeof hooks.beforeClick === 'function') await hooks.beforeClick();
  await page.mouse.click(box.x, box.y);
  if (typeof hooks.afterClick === 'function') await hooks.afterClick();
  console.log(`  [click] ${text}`);
}

async function waitForText(page, fragment, timeout = 30000) {
  await page.waitForFunction(
    `[...document.querySelectorAll('div')].some(e => e.offsetParent !== null && e.textContent.includes(${JSON.stringify(fragment)}))`,
    { timeout, polling: 300 }
  );
}

async function waitForHome(page, timeout = 30000) {
  await page.waitForSelector('[data-testid="celeste-mascot-home"]', {
    visible: true,
    timeout,
  });
}

async function waitForAffirmationInDeck(page, fragment, maxCards = 12) {
  for (let index = 0; index < maxCards; index += 1) {
    const visible = await page.evaluate(
      (text) => [...document.querySelectorAll('div')].some(
        (element) => element.offsetParent !== null && element.textContent.includes(text)
      ),
      fragment
    );
    if (visible) return;

    const advanced = await page.evaluate(() => {
      const counter = [...document.querySelectorAll('div, span')].find(
        (element) =>
          element.offsetParent !== null &&
          element.children.length === 0 &&
          /^\d+\s*\/\s*\d+$/.test(element.textContent.trim())
      );
      if (!counter || !counter.parentElement) return false;
      const siblings = [...counter.parentElement.children]
        .filter((element) => element !== counter && element.offsetParent !== null);
      const nextButton = siblings[siblings.length - 1];
      if (!nextButton) return false;
      nextButton.click();
      return true;
    });
    if (!advanced) break;
    await sleep(250);
  }
  throw new Error(`Afirmacao pessoal nao apareceu no deck: ${fragment.slice(0, 80)}`);
}

async function clickTestId(page, testId, timeout = 30000) {
  const selector = `[data-testid="${testId}"]`;
  await page.waitForSelector(selector, { visible: true, timeout });
  await page.$eval(selector, (el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await sleep(180);
  await page.click(selector);
  console.log(`  [click] ${testId}`);
}

// o mesmo testID pode existir numa tela escondida da pilha (share-open-visao em Visões e no player): clica no que está
// à vista
async function clickVisibleTestId(page, testId, timeout = 30000) {
  const handle = await page.waitForFunction(
    (id) => [...document.querySelectorAll(`[data-testid="${id}"]`)].find((node) => node.getClientRects().length > 0) || false,
    { timeout, polling: 200 },
    testId
  );
  const element = handle.asElement();
  await element.evaluate((node) => node.scrollIntoView({ block: 'center', inline: 'center' }));
  await sleep(180);
  await element.click();
  console.log(`  [click] ${testId}`);
}

async function pressTestId(page, testId, timeout = 30000) {
  const selector = `[data-testid="${testId}"]`;
  await page.waitForSelector(selector, { visible: true, timeout });
  await page.focus(selector);
  await page.keyboard.press('Enter');
  console.log(`  [enter] ${testId}`);
}

async function typeAnswer(page, text) {
  await page.waitForFunction(
    `[...document.querySelectorAll('input, textarea')].some(e => e.offsetParent !== null)`,
    { timeout: 20000, polling: 200 }
  );
  await sleep(300);
  const box = await page.evaluate(() => {
    const el = [...document.querySelectorAll('input, textarea')].find((e) => e.offsetParent !== null);
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await page.mouse.click(box.x, box.y);
  await page.keyboard.type(text, { delay: 20 });
  await page.keyboard.press('Enter');
  console.log(`  [type] ${text}`);
}

async function assertChips(page, labels, screen, timeout = 30000) {
  await page
    .waitForFunction(
      `${JSON.stringify(labels)}.every(t => (${visibleLeafFn})(t) !== null)`,
      { timeout, polling: 200 }
    )
    .catch(() => null);
  const found = await page.evaluate(
    `${JSON.stringify(labels)}.map(t => (${visibleLeafFn})(t) !== null)`
  );
  if (found.some((f) => !f)) {
    throw new Error(`CHIPS AUSENTES em ${screen}: ${JSON.stringify(labels)} -> ${JSON.stringify(found)}`);
  }
  console.log(`  [chips ok] ${screen}`);
}

// Compartilhar: abre pelo share-open-<campanha> (o que está à vista), confere a prévia e o que chegou no
// navigator.share (espião do teste, não do app): o cartão JPEG 1080×1920 de verdade (decodificado, não vazio), o
// vídeo mp4 e o link sozinho, cada um no mesmo gesto do toque e com o link exato da campanha (só utm; o link sozinho
// conta como imagem, mesmo depois do vídeo). Com a folha aberta nenhuma cena anima por trás (o gravador é a vez dela).
async function assertShare(page, campaign, { saveCard = false } = {}) {
  const expected = (medium) =>
    `https://celeste-jet-two.vercel.app/?utm_source=compartilhar&utm_medium=${medium}&utm_campaign=${campaign}`;
  const linkOf = (text) => (String(text || '').match(/https:\/\/\S+/) || [''])[0];
  const sent = (kind) =>
    page.waitForFunction((wanted) => window.__celesteShares.find((entry) => entry.kind === wanted) || false, {
      timeout: 20000,
      polling: 100,
    }, kind);
  const nothingLiveBehind = async (moment) => {
    const live = await page.$$eval(
      '[data-testid="cena-viva"][data-active="true"], [data-testid="reveal-cena-viva"][data-active="true"]',
      (nodes) => nodes.length
    );
    if (live) throw new Error(`${campaign}: ${live} cena(s) animando por trás da folha (${moment})`);
  };
  await page.evaluate(() => {
    window.__celesteShares = [];
  });
  await clickVisibleTestId(page, `share-open-${campaign}`);
  await page.waitForSelector('[data-testid="share-sheet-preview"]', { visible: true, timeout: 15000 });
  if (await page.evaluate(() => window.__celesteShares.length)) throw new Error(`${campaign}: algo saiu antes do toque`);
  await nothingLiveBehind('folha aberta');
  await page.waitForFunction(
    () => {
      const button = document.querySelector('[data-testid="share-image"]');
      return !!button && button.getAttribute('aria-disabled') !== 'true' && button.getAttribute('aria-label') === 'Compartilhar imagem';
    },
    { timeout: 30000, polling: 200 }
  );
  await clickTestId(page, 'share-image');
  const image = await (await sent('image')).jsonValue();
  // spec §8: JPEG 1080×1920 (não só "9:16 de 720 px ou mais")
  if (image.type !== 'image/jpeg' || image.width !== 1080 || image.height !== 1920 || image.colors < 12) {
    throw new Error(`${campaign}: cartão não é um JPEG 1080×1920 de verdade: ${JSON.stringify({ ...image, dataUrl: undefined })}`);
  }
  if (!image.activated) throw new Error(`${campaign}: a imagem foi compartilhada fora do gesto`);
  if (linkOf(image.text) !== expected('imagem')) throw new Error(`${campaign}: link da imagem errado: ${image.text}`);
  // o vídeo grava desde que a folha abriu; pronto, o toque compartilha o mp4
  await page.waitForFunction(
    () => document.querySelector('[data-testid="share-video"]')?.getAttribute('aria-label') === 'Compartilhar vídeo',
    { timeout: 45000, polling: 250 }
  );
  await nothingLiveBehind('vídeo gravado');
  await clickTestId(page, 'share-video');
  const video = await (await sent('video')).jsonValue();
  if (video.type !== 'video/mp4' || video.size < 50 * 1024 || !new RegExp(`^celeste-share-${campaign}-\\d+\\.mp4$`).test(video.name)) {
    throw new Error(`${campaign}: vídeo inválido: ${JSON.stringify(video)}`);
  }
  if (!video.activated) throw new Error(`${campaign}: o vídeo foi compartilhado fora do gesto`);
  if (linkOf(video.text) !== expected('video')) throw new Error(`${campaign}: link do vídeo errado: ${video.text}`);
  // logo depois do vídeo, o link sozinho: utm_medium=imagem
  await page.waitForFunction(() => document.querySelector('[data-testid="share-link"]')?.getAttribute('aria-disabled') !== 'true', {
    timeout: 15000,
    polling: 100,
  });
  await clickTestId(page, 'share-link');
  const link = await (await sent('text')).jsonValue();
  if (!link.activated) throw new Error(`${campaign}: o link foi compartilhado fora do gesto`);
  if (linkOf(link.text) !== expected('imagem')) throw new Error(`${campaign}: link sozinho errado (depois do vídeo): ${link.text}`);
  if (saveCard) {
    fs.writeFileSync(path.join(SHOT_DIR, `share-card-${campaign}.jpg`), Buffer.from(image.dataUrl.split(',')[1], 'base64'));
  }
  await clickTestId(page, 'share-sheet-close');
  await page.waitForSelector('[data-testid="share-sheet"]', { hidden: true, timeout: 10000 });
  console.log(
    `  [compartilhar ok] ${campaign}: cartão ${image.width}×${image.height} ${image.type}, vídeo ${Math.round(video.size / 1024)} KB ${video.type}, links utm exatos, nada animando por trás`
  );
}

// o botão de compartilhar fica fora do card: não cobre a cena (o texto do card mora nela) nem o rótulo da cena pronta
async function assertShareOpenerClear(page, campaign) {
  const covered = await page.evaluate((id) => {
    const button = document.querySelector(`[data-testid="${id}"]`);
    if (!button) return ['botão ausente'];
    const b = button.getBoundingClientRect();
    const hit = (r) => r.width > 0 && r.height > 0 && b.left < r.right && r.left < b.right && b.top < r.bottom && r.top < b.bottom;
    const found = [];
    document.querySelectorAll('[data-testid="cena-viva"], [data-testid="reveal-cena-viva"]').forEach((node) => {
      if (hit(node.getBoundingClientRect())) found.push(node.getAttribute('data-testid'));
    });
    [...document.querySelectorAll('div, span')]
      .filter((node) => node.children.length === 0 && node.textContent.trim() === 'Cena inspirada nas suas respostas')
      .forEach((node) => {
        if (hit(node.getBoundingClientRect())) found.push('rótulo da cena pronta');
      });
    return found;
  }, `share-open-${campaign}`);
  if (covered.length) throw new Error(`share-open-${campaign} cobre: ${covered.join(', ')}`);
}

// espião de voz (roda na página): anota quando a fala do aparelho ou um elemento de áudio começa
function installVoiceSpy() {
  window.__celesteVoiceStarts = [];
  const record = (kind) => window.__celesteVoiceStarts.push({ kind, at: performance.now() });
  if (window.SpeechSynthesis && SpeechSynthesis.prototype.speak) {
    const speak = SpeechSynthesis.prototype.speak;
    SpeechSynthesis.prototype.speak = function spiedSpeak(utterance) {
      record('speech');
      return speak.call(this, utterance);
    };
  }
  if (window.HTMLMediaElement) {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function spiedPlay(...args) {
      record('media');
      return play.apply(this, args);
    };
  }
}

// a voz da Celeste de mentira para a história (a ElevenLabs nunca é chamada): o WAV de prévia de uma narradora com
// a fala repetida 4× (~20 s), para a voz seguir tocando durante todas as checagens mesmo numa máquina lenta
const STORY_VOICE = (() => {
  const preview = fs.readFileSync(path.join(__dirname, '..', 'assets', 'audio', 'previews', 'luma-pt.wav'));
  if (preview.toString('ascii', 36, 40) !== 'data') throw new Error('Prévia WAV fora do formato esperado');
  const samples = preview.subarray(44, 44 + preview.readUInt32LE(40));
  const data = Buffer.concat([samples, samples, samples, samples]);
  const header = Buffer.from(preview.subarray(0, 44));
  header.writeUInt32LE(36 + data.length, 4);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
})();

// sessão anônima de mentira: o teste nunca cria conta no Supabase de verdade
function storySession() {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const id = '00000000-0000-4000-8000-0000000000e2';
  return {
    access_token: `${part({ alg: 'none', typ: 'JWT' })}.${part({ aud: 'authenticated', role: 'authenticated', sub: id, exp: 4102444800 })}.e2e`,
    token_type: 'bearer',
    expires_in: 2147483647,
    expires_at: 4102444800,
    refresh_token: 'celeste-e2e-historia',
    user: { id, aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'anonymous' }, user_metadata: {}, is_anonymous: true },
  };
}

const storyTextShown = (tab, story) =>
  tab.evaluate(
    (text) =>
      [...document.querySelectorAll('div')].some(
        (node) => node.offsetParent !== null && node.children.length === 0 && node.textContent.replace(/\s+/g, ' ').trim() === text
      ),
    story
  );

// "Sua história" em vídeo, como a usuária nova encontra na Cena-Âncora: parada, a cena com o começo da história e o
// ▶; o ▶ começa a voz no MESMO toque (o Safari descarta som pedido depois) e as palavras surgem na cena da história,
// subindo com a voz — nunca na capa, que fica parada (uma cena animada por vez); reduzir movimento para a cena e as
// palavras seguem; "Ler o texto" abre a história inteira. Numa aba própria, com dublês só para a voz da Celeste e a
// sessão anônima (nada pago, nenhuma conta real); o resto vai ao site de verdade. O armazenamento volta como estava.
async function assertStoryVideo(browser, page, runtimeErrors) {
  const { anchorId, story, storage } = await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('@stella_state_v2') || '{}');
    const anchor = (saved.manifestations || []).find((item) => item?.id === saved.anchorSceneId);
    const text = anchor && (typeof anchor.story === 'string' ? anchor.story : anchor.story?.pt);
    return { anchorId: anchor?.id || '', story: String(text || '').replace(/\s+/g, ' ').trim(), storage: Object.entries(localStorage) };
  });
  if (!anchorId || !story) throw new Error('Sem a Cena-Âncora (e a história dela) para abrir em vídeo');
  const tab = await browser.newPage();
  tab.on('pageerror', (error) => runtimeErrors.push(`história: ${String(error)}`));
  await tab.evaluateOnNewDocument(installVoiceSpy);
  const voiceRequests = [];
  await tab.setRequestInterception(true);
  tab.on('request', (request) => {
    let pathname = '';
    try {
      pathname = new globalThis.URL(request.url()).pathname;
    } catch (_error) {}
    const respond = (response) => request.respond(response).catch(() => {});
    if (request.method() === 'POST' && pathname.endsWith('/auth/v1/signup')) {
      respond({ status: 200, contentType: 'application/json', body: JSON.stringify(storySession()) });
    } else if (request.method() === 'POST' && pathname === '/api/gerar-audio') {
      voiceRequests.push(pathname);
      respond({ status: 200, contentType: 'audio/wav', headers: { 'Cache-Control': 'no-store' }, body: STORY_VOICE });
    } else if (request.method() === 'POST' && /^\/api\/(?:gerar|traduzir|transformar)-/.test(pathname)) {
      // imagem, cena e tradução pessoais: nada pago no teste (a cena pronta das respostas continua)
      respond({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'automated_request_blocked' }) });
    } else {
      request.continue().catch(() => {});
    }
  });
  const STORY = '[data-testid="manifestation-story-video"]';
  const NARRATED = `${STORY} [data-testid="narrated-scene"]`;
  const SCENE = `${NARRATED} [data-testid="cena-viva"]`;
  const progressNow = () => tab.$eval(NARRATED, (node) => Number(node.getAttribute('data-progress')));
  // espera com o motivo da falha dito (sem ele, um TimeoutError não diz qual promessa da história quebrou)
  const expect = (waiting, failure) =>
    waiting.catch((error) => {
      throw new Error(`${failure} (${String(error).slice(0, 120)})`);
    });
  // a legenda da voz sobe (abaixo de 1: o começo parado da história tem progress 1)
  const risesFrom = (from, failure) =>
    expect(
      tab.waitForFunction(
        (selector, value) => {
          const progress = Number(document.querySelector(selector)?.getAttribute('data-progress'));
          return progress > value && progress < 1;
        },
        { timeout: 10000, polling: 100 },
        NARRATED,
        from
      ),
      failure
    );
  try {
    await tab.goto(new globalThis.URL(`/m/${anchorId}`, URL).toString(), { waitUntil: 'networkidle2', timeout: 60000 });
    // parada: a IMAGEM da cena (sem CenaViva: no app, nenhuma WebView a mais), o começo da história, o ▶ e o rótulo
    await expect(tab.waitForSelector(`${STORY} img`, { visible: true, timeout: 30000 }), 'Sua história sem a imagem da cena');
    await expect(
      tab.waitForFunction(
        (selector) => (document.querySelector(selector)?.textContent || '').includes('Cena inspirada nas suas respostas'),
        { timeout: 20000, polling: 200 },
        STORY
      ),
      'Sua história sem o rótulo honesto da cena pronta'
    );
    const stopped = await tab.evaluate((block) => {
      const story = document.querySelector(block);
      const opening = [...story.querySelectorAll('div')].find(
        (node) =>
          node.children.length === 0 &&
          node.textContent.trim().length > 40 &&
          !node.textContent.includes('Cena inspirada nas suas respostas')
      );
      return {
        opening: opening ? opening.textContent.replace(/\s+/g, ' ').trim() : '',
        scenesInStory: story.querySelectorAll('[data-testid="cena-viva"]').length,
        scenesOnPage: document.querySelectorAll('[data-testid="cena-viva"]').length,
        play: document.querySelector('[data-testid="manifestation-story-play"]')?.getAttribute('aria-label') || '',
        read: document.querySelector('[data-testid="manifestation-story-read"]')?.getAttribute('aria-expanded'),
      };
    }, STORY);
    if (
      !stopped.opening ||
      !story.startsWith(stopped.opening) ||
      stopped.opening.length >= story.length ||
      stopped.scenesInStory !== 0 ||
      stopped.scenesOnPage !== 1 ||
      stopped.play !== 'Ouvir a narrativa' ||
      stopped.read !== 'false' ||
      (await storyTextShown(tab, story))
    ) {
      throw new Error(`Sua história parada sem a imagem com o começo e o ▶ (uma cena viva só, a da capa): ${JSON.stringify({ ...stopped, story: story.length })}`);
    }
    // o ▶ começa a voz no MESMO toque: o áudio é destravado ali, antes de qualquer espera (consentimento, rede)
    await tab.$eval('[data-testid="manifestation-story-play"]', (el) => el.scrollIntoView({ block: 'center' }));
    await sleep(180);
    // nenhum quadro em branco do ▶ até a cena pintar: a cena viva nasce transparente, então a imagem parada (carregada)
    // fica por baixo enquanto ela monta e sobe. Quadro a quadro (requestAnimationFrame), até o canvas da cena da
    // história ter pixels: quadro sem a imagem e sem a cena pintada = em branco
    await tab.evaluate((block) => {
      const story = document.querySelector(block);
      const watch = { frames: 0, booting: 0, blank: 0, painted: false };
      window.__storyFrames = watch;
      const stillShown = () =>
        [...story.querySelectorAll('img')].some(
          (img) => img.complete && img.naturalWidth > 0 && img.getBoundingClientRect().width > 0
        );
      const scenePainted = () => {
        const canvas = story.querySelector('[data-testid="cena-viva"] canvas');
        if (!canvas || !canvas.width) return false;
        try {
          return canvas.getContext('2d').getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data[3] > 0;
        } catch (_error) {
          return false;
        }
      };
      const frame = () => {
        if (scenePainted()) {
          watch.painted = true;
          return;
        }
        watch.frames += 1;
        if (story.querySelector('[data-testid="narrated-scene"]')) watch.booting += 1;
        if (!stillShown()) watch.blank += 1;
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }, STORY);
    const tapAt = await tab.evaluate(() => performance.now());
    await tab.click('[data-testid="manifestation-story-play"]');
    const voiceStart = await (
      await expect(
        tab.waitForFunction((since) => window.__celesteVoiceStarts.find((start) => start.at >= since) || false, { timeout: 5000, polling: 20 }, tapAt),
        'A voz da história não começou no toque do ▶'
      )
    ).jsonValue();
    const voiceDelay = Math.round(voiceStart.at - tapAt);
    if (voiceDelay > 1000) throw new Error(`A voz da história começou ${voiceDelay} ms depois do ▶ (máximo 1 s)`);
    // usuária nova: a voz da Celeste pede a permissão da nuvem uma vez
    await waitAndClick(tab, 'Ativar voz e imagens', 15000);
    await expect(
      tab.waitForSelector(`${SCENE}[data-active="true"]`, { visible: true, timeout: 30000 }),
      'A história não começou a tocar na cena dela'
    );
    const frames = await (
      await expect(
        tab.waitForFunction(() => window.__storyFrames.painted && window.__storyFrames, { timeout: 10000, polling: 50 }),
        'A cena da história tocou sem pintar o canvas'
      )
    ).jsonValue();
    if (!frames.booting || frames.blank) {
      throw new Error(`Sua história piscou do ▶ até a cena pintar (quadros sem a imagem parada e sem a cena): ${JSON.stringify(frames)}`);
    }
    console.log(`  [história ok] do ▶ à cena pintada sem quadro em branco: a imagem por baixo em ${frames.booting} quadro(s) da cena subindo`);
    const captionStart = await progressNow();
    await risesFrom(captionStart, 'A legenda da história não subiu com a voz');
    await sleep(1200);
    const captionLater = await progressNow();
    const playing = await tab.evaluate((scene, block) => ({
      pause: document.querySelector('[data-testid="manifestation-story-play"]')?.getAttribute('aria-label') || '',
      scenesOnPage: document.querySelectorAll('[data-testid="cena-viva"]').length,
      scenesInHero: document.querySelectorAll('[data-testid="manifestation-personal-visual"] [data-testid="cena-viva"]').length,
      activeInStory: document.querySelectorAll(`${scene}[data-active="true"]`).length,
      wordsInHero: !!document.querySelector('[data-testid="manifestation-personal-visual"] [data-testid="narrated-scene"]'),
      label: document.querySelector(scene)?.getAttribute('aria-label') || '',
      honest: (document.querySelector(block)?.textContent || '').includes('Cena inspirada nas suas respostas'),
    }), SCENE, STORY);
    if (
      !(captionLater > captionStart) ||
      playing.pause !== 'Pausar a narrativa' ||
      playing.scenesOnPage !== 1 ||
      playing.scenesInHero !== 0 ||
      playing.activeInStory !== 1 ||
      playing.wordsInHero ||
      playing.label.length <= stopped.opening.length ||
      !playing.honest ||
      !voiceRequests.length
    ) {
      throw new Error(`História sem palavras subindo com a voz na cena dela: ${JSON.stringify({ captionStart, captionLater, ...playing, label: playing.label.length, voice: voiceRequests.length })}`);
    }
    await (await tab.$(STORY)).screenshot({ path: path.join(SHOT_DIR, 'historia-video.png') });
    console.log(`  [história ok] voz começou ${voiceDelay} ms após o ▶; legenda ${captionStart} → ${captionLater} na cena da história; capa parada`);
    // reduzir movimento com a voz tocando: nenhuma cena anima e as palavras continuam subindo
    await tab.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await expect(
      tab.waitForFunction(() => !document.querySelector('[data-testid="cena-viva"][data-active="true"]'), { timeout: 10000, polling: 100 }),
      'Reduzir movimento: a cena da história seguiu animando'
    );
    // parada porque o movimento foi reduzido, não porque a voz acabou
    const stillPlaying = await tab.$eval('[data-testid="manifestation-story-play"]', (node) => node.getAttribute('aria-label'));
    if (stillPlaying !== 'Pausar a narrativa') throw new Error('A voz da história acabou antes da checagem de reduzir movimento');
    await risesFrom(await progressNow(), 'Reduzir movimento: as palavras pararam de seguir a voz');
    await tab.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
    console.log('  [história ok] reduzir movimento: cena parada, palavras seguindo a voz');
    // "Ler o texto": a história inteira, que até aqui ficou guardada
    if (await storyTextShown(tab, story)) throw new Error('A história inteira apareceu antes de "Ler o texto"');
    await clickTestId(tab, 'manifestation-story-read');
    await expect(
      tab.waitForFunction(
        () => document.querySelector('[data-testid="manifestation-story-read"]')?.getAttribute('aria-expanded') === 'true',
        { timeout: 10000, polling: 100 }
      ),
      '"Ler o texto" não abriu'
    );
    if (!(await storyTextShown(tab, story))) throw new Error('"Ler o texto" não mostrou a história inteira');
    console.log(`  [história ok] "Ler o texto" abre a história inteira (${story.length} letras)`);
  } catch (error) {
    await tab.screenshot({ path: path.join(SHOT_DIR, 'historia-falha.png') }).catch(() => {});
    throw error;
  } finally {
    await tab.close().catch(() => {});
    await page
      .evaluate((entries) => {
        localStorage.clear();
        entries.forEach(([key, value]) => localStorage.setItem(key, value));
      }, storage)
      .catch(() => {}); // um erro aqui não esconde o erro da história
  }
}

// produção (E2E_GEMINI=1): no smoke da interface as rotas pagas respondem 403 sem sair do navegador (só o
// transformador de sonhos segue de verdade) e toda rota paga tentada fica anotada com a fase do consentimento
const paidPathsBlockedInUiSmoke = new Set([
  '/api/gerar-cena',
  '/api/traduzir-cena',
  '/api/gerar-audio',
  '/api/gerar-visual',
]);
const paidApiPaths = new Set([
  ...paidPathsBlockedInUiSmoke,
  '/api/transformar-sonho',
]);
// o pathname vem de globalThis.URL: o `URL` deste arquivo é o endereço testado (uma string) e, com ele, o new URL
// lançava, o erro era engolido e nenhuma rota paga era bloqueada nem anotada
function paidRequestGuard(attempts, phaseNow) {
  return (request) => {
    let pathname = '';
    try {
      pathname = new globalThis.URL(request.url()).pathname;
    } catch (_error) {}
    if (request.method() === 'POST' && paidApiPaths.has(pathname)) {
      attempts.push({ pathname, phase: phaseNow() });
    }
    if (request.method() === 'POST' && paidPathsBlockedInUiSmoke.has(pathname)) {
      void request.respond({
        status: 403,
        contentType: 'application/json',
        headers: { 'Cache-Control': 'no-store' },
        body: JSON.stringify({ error: 'automated_request_blocked' }),
      }).catch(() => {});
      return;
    }
    void request.continue().catch(() => {});
  };
}

// Espião do sonho na nuvem (gancho do teste): anota status e corpo de cada resposta de /api/transformar-sonho lendo uma
// CÓPIA do corpo. O app descarta a resposta de erro sem ler o corpo (`dream_api_503`) e, nesse caso, o Chrome nunca
// termina de carregar a resposta: o response.json() do Puppeteer espera para sempre (09/11: 1h30 parado no "Tentar
// reflexão em nuvem" de produção, com a página respondendo normalmente; medido com e sem interceptação).
function installDreamResponseSpy() {
  window.__celesteDreamResponses = [];
  const originalFetch = window.fetch;
  window.fetch = function dreamSpiedFetch(...args) {
    let pathname = '';
    try {
      // string, URL ou Request (um invólucro acima do espião pode chamar fetch(new URL(...)))
      const target = typeof Request !== 'undefined' && args[0] instanceof Request ? args[0].url : String(args[0]);
      pathname = new URL(target, location.href).pathname;
    } catch (_error) {}
    if (pathname !== '/api/transformar-sonho') return originalFetch.apply(this, args);
    const entry = { at: Date.now(), status: null, payload: null, error: null, done: false };
    window.__celesteDreamResponses.push(entry);
    return originalFetch.apply(this, args).then(
      (response) => {
        entry.status = response.status;
        response
          .clone()
          .text()
          .then((text) => {
            try {
              entry.payload = JSON.parse(text);
            } catch (_error) {}
            entry.done = true;
          })
          .catch((error) => {
            entry.error = String((error && error.name) || error);
            entry.done = true;
          });
        return response;
      },
      (error) => {
        entry.error = String((error && error.name) || error);
        entry.done = true;
        throw error;
      }
    );
  };
}

// o sonho caiu no gerador local: toca em "Tentar reflexão em nuvem" e espera o sonho da nuvem, olhando a resposta do
// pedido que ESSE toque fez (pelo espião da página, nunca pelo corpo via Puppeteer). O 503 provider_billing é a cobrança
// do Gemini (a conta do dono, não o deploy): devolve 'billing' (PULADO; o E2E fecha com o mesmo aviso alto do smoke).
// Qualquer outro erro do servidor falha na hora, sem esperar o prazo.
async function retryDreamCloud(page, timeout = 30000) {
  await page.waitForSelector('[data-testid="dream-cloud-fallback"]', { visible: true, timeout: 10000 });
  await page.waitForSelector('[data-testid="retry-dream-cloud"]', { visible: true, timeout: 10000 });
  const index = await page.evaluate(() => window.__celesteDreamResponses.length);
  await clickTestId(page, 'retry-dream-cloud');
  const clickedAt = Date.now();
  const deadline = clickedAt + timeout;
  for (;;) {
    const seen = await page.evaluate((wanted) => {
      const entries = JSON.parse(localStorage.getItem('@stella_state_v2') || '{}').morningRitual?.entries || [];
      return {
        cloud: entries[0]?.generatorVersion === 'celeste-dream-v3',
        response: window.__celesteDreamResponses[wanted] || null,
      };
    }, index);
    if (seen.cloud) break;
    const response = seen.response;
    if (!response && Date.now() > clickedAt + 10000) {
      throw new Error(
        'Sonho: nenhum pedido a /api/transformar-sonho em 10 s após "Tentar reflexão em nuvem" ' +
          '(botão sem pedido, ou o BotID barrou no cliente antes do fetch)'
      );
    }
    if (response && response.error) {
      throw new Error(
        response.error === 'AbortError'
          ? 'Sonho na nuvem: o app desistiu antes da resposta (API_TIMEOUT_MS de services/transformDream.js)'
          : `Sonho na nuvem falhou no navegador: ${response.error}`
      );
    }
    if (response && response.done && response.status >= 400) {
      if (liveProviderBilling({ status: response.status, payload: response.payload })) {
        await page.waitForSelector('[data-testid="dream-cloud-fallback"]', { visible: true, timeout: 10000 });
        return 'billing';
      }
      throw new Error(
        `Sonho na nuvem falhou no servidor: HTTP ${response.status} ${(response.payload && response.payload.error) || 'sem_erro'}`
      );
    }
    if (Date.now() > deadline) {
      const seenLabel = response ? `HTTP ${response.status}, corpo ${response.done ? 'lido' : 'pendente'}` : 'sem resposta';
      throw new Error(`Sonho na nuvem não chegou em ${timeout / 1000} s (espião: ${seenLabel})`);
    }
    await sleep(200);
  }
  await page.waitForSelector('[data-testid="dream-cloud-fallback"]', { hidden: true, timeout: 10000 });
  return 'cloud';
}

// local (sem nuvem de verdade): o mesmo passo de produção num perfil à parte (armazenamento isolado, nuvem permitida,
// sessão anônima e transformador de mentira). No "Tentar de novo", 503 provider_billing tem de virar PULADO e um 503
// qualquer falha na hora; a 1ª chamada recebe o outro erro, para provar que só conta a resposta do novo toque.
async function assertDreamCloudPolicy(browser, page) {
  const storage = await page.evaluate(() => Object.entries(localStorage));
  for (const [error, firstError] of [
    ['provider_billing', 'generation_unavailable'],
    ['generation_unavailable', 'provider_billing'],
  ]) {
    let dreamCalls = 0;
    const context = await browser.createBrowserContext();
    try {
      const tab = await context.newPage();
      await tab.evaluateOnNewDocument((entries, version) => {
        if (sessionStorage.getItem('__celeste_dream_probe') === '1') return;
        entries.forEach(([key, value]) => localStorage.setItem(key, value));
        const saved = JSON.parse(localStorage.getItem('@stella_state_v2') || '{}');
        saved.profile = {
          ...saved.profile,
          cloudConsentVersion: version,
          cloudPersonalization: true,
          cloudDreamConsent: true,
          cloudAdultConfirmed: true,
        };
        localStorage.setItem('@stella_state_v2', JSON.stringify(saved));
        sessionStorage.setItem('__celeste_dream_probe', '1');
      }, storage, CLOUD_CONSENT_VERSION);
      await tab.evaluateOnNewDocument(installDreamResponseSpy);
      await tab.setRequestInterception(true);
      tab.on('request', (request) => {
        let pathname = '';
        try {
          pathname = new globalThis.URL(request.url()).pathname;
        } catch (_error) {}
        // a sessão de mentira vem de outra origem (Supabase): precisa do CORS, senão o app nunca chega ao transformador
        const cors = {
          'Access-Control-Allow-Origin': request.headers().origin || '*',
          'Access-Control-Allow-Headers': '*',
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
        };
        const respond = (status, body) =>
          request
            .respond({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) })
            .catch(() => {});
        if (pathname.endsWith('/auth/v1/signup') && request.method() === 'OPTIONS') {
          request.respond({ status: 204, headers: cors }).catch(() => {});
        } else if (request.method() !== 'POST') {
          request.continue().catch(() => {});
        } else if (pathname.endsWith('/auth/v1/signup')) {
          respond(200, storySession());
        } else if (pathname === '/api/transformar-sonho') {
          dreamCalls += 1;
          respond(503, { error: dreamCalls === 1 ? firstError : error });
        } else if (paidApiPaths.has(pathname)) {
          respond(403, { error: 'automated_request_blocked' });
        } else {
          request.continue().catch(() => {});
        }
      });
      await tab.goto(URL, { waitUntil: 'networkidle2', timeout: 60000 });
      await clickTestId(tab, 'open-dream-journal');
      await tab.waitForSelector('[data-testid="dream-report-input"]', { visible: true, timeout: 20000 });
      await tab.type('[data-testid="dream-report-input"]', 'Eu caminhava por um jardim tranquilo.', { delay: 5 });
      await clickTestId(tab, 'dream-feeling-calm');
      await clickTestId(tab, 'transform-dream');
      const started = Date.now();
      const outcome = await retryDreamCloud(tab).catch((failure) => failure);
      const seconds = (Date.now() - started) / 1000;
      if (dreamCalls !== 2) throw new Error(`Sonho: esperava 2 chamadas ao transformador (1ª + tentar de novo), vieram ${dreamCalls}`);
      if (error === 'provider_billing' && outcome !== 'billing') {
        throw new Error(`Sonho: 503 provider_billing não virou PULADO (${String(outcome).slice(0, 160)})`);
      }
      if (error !== 'provider_billing' && !(outcome instanceof Error && outcome.message.includes(`HTTP 503 ${error}`) && seconds < 10)) {
        throw new Error(`Sonho: 503 ${error} não falhou na hora (${seconds.toFixed(1)} s: ${String(outcome).slice(0, 160)})`);
      }
      console.log(`  [sonho na nuvem ok] 503 ${error} de mentira: ${error === 'provider_billing' ? 'PULADO' : 'falhou'} em ${seconds.toFixed(1)} s`);
    } finally {
      await context.close().catch(() => {});
    }
  }
}

async function main() {
  await assertBundleCloudConfig(URL);
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: USE_GEMINI ? false : 'new',
    ...(USE_GEMINI ? { ignoreDefaultArgs: ['--enable-automation'] } : {}),
    args: [
      '--no-sandbox',
      '--window-size=420,900',
      '--lang=pt-BR',
      ...(USE_GEMINI
        ? ['--disable-blink-features=AutomationControlled', '--window-position=-32000,-32000']
        : []),
    ],
    defaultViewport: { width: 420, height: 900 },
  });
  const page = await browser.newPage();
  global.__page = page;
  const paidUiSmokeAttempts = [];
  let uiSmokeCloudPhase = 'before-consent';
  if (USE_GEMINI) {
    await page.evaluateOnNewDocument(() => {
      try {
        Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
      } catch (_error) {}
    });
    await page.setRequestInterception(true);
    page.on('request', paidRequestGuard(paidUiSmokeAttempts, () => uiSmokeCloudPhase));
  }
  await page.evaluateOnNewDocument(() => {
    window.__celesteVibrationCalls = [];
    const vibrationSpy = (pattern) => {
      window.__celesteVibrationCalls.push(pattern);
      return true;
    };
    try {
      Object.defineProperty(window.navigator, 'vibrate', {
        configurable: true,
        value: vibrationSpy,
      });
    } catch (_) {
      Object.defineProperty(Navigator.prototype, 'vibrate', {
        configurable: true,
        value: vibrationSpy,
      });
    }
  });
  // Espião de voz: anota quando a fala do aparelho ou um elemento de áudio começa,
  // para provar que a 3ª estrela do despertar (e o ▶ da história) inicia a voz dentro do toque.
  await page.evaluateOnNewDocument(installVoiceSpy);
  // Espião do sonho na nuvem: o passo "Tentar reflexão em nuvem" lê status e corpo por aqui (ver installDreamResponseSpy)
  await page.evaluateOnNewDocument(installDreamResponseSpy);
  // Espião do compartilhar (gancho do teste): o navigator.share descreve o que recebeu — imagem decodificada (largura,
  // altura, cores, data URL), vídeo (tipo, tamanho, nome) —, o texto do envio e se o toque ainda valia como gesto
  await page.evaluateOnNewDocument(() => {
    window.__celesteShares = [];
    const describe = async (file, text, activated) => {
      const entry = { name: file.name, type: file.type, size: file.size, text, activated, kind: 'file' };
      if (/^image\//.test(file.type)) {
        const bitmap = await createImageBitmap(file);
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext('2d');
        context.drawImage(bitmap, 0, 0);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        const colors = new Set();
        for (let i = 0; i < pixels.length && colors.size < 64; i += 4 * 4099) {
          colors.add(`${pixels[i] >> 3},${pixels[i + 1] >> 3},${pixels[i + 2] >> 3}`);
        }
        const dataUrl = await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.readAsDataURL(file);
        });
        Object.assign(entry, { kind: 'image', width: bitmap.width, height: bitmap.height, colors: colors.size, dataUrl });
      } else if (/^video\//.test(file.type)) {
        entry.kind = 'video';
      }
      return entry;
    };
    const share = function spiedShare(data) {
      const activated = !!(navigator.userActivation && navigator.userActivation.isActive);
      const files = (data && data.files) || [];
      const text = (data && data.text) || '';
      return Promise.all(files.map((file) => describe(file, text, activated))).then((entries) => {
        if (!files.length) window.__celesteShares.push({ kind: 'text', text, activated });
        entries.forEach((entry) => window.__celesteShares.push(entry));
      });
    };
    Object.defineProperty(Navigator.prototype, 'share', { configurable: true, value: share });
    Object.defineProperty(Navigator.prototype, 'canShare', {
      configurable: true,
      value: (data) => !!data && Array.isArray(data.files) && data.files.length > 0,
    });
  });
  const fontErrors = [];
  const runtimeErrors = [];
  page.on('pageerror', (error) => runtimeErrors.push(String(error)));
  page.on('console', (m) => {
    if (/OTS parsing|Failed to decode downloaded font/.test(m.text())) fontErrors.push(m.text());
  });

  await page.goto(URL, { waitUntil: 'networkidle2', timeout: 60000 });

  const openingSkip = await page
    .waitForSelector('[data-testid="celeste-opening-skip"]', { visible: true, timeout: 3000 })
    .catch(() => null);
  if (openingSkip) {
    await clickTestId(page, 'celeste-opening-skip');
  }

  // A abertura completa preserva os intersticiais documentados antes do chat.
  // Nada aqui asserta URL: o linking do navegador muda o path por tela.
  await waitAndClick(page, 'Continuar', 30000);
  await page.waitForFunction(
    () => /funciona melhor com Notificações|código de indicação/.test(document.body.innerText),
    { timeout: 30000, polling: 300 }
  );
  if (await page.evaluate(() => document.body.innerText.includes('código de indicação'))) {
    throw new Error('A pergunta de código de indicação voltou ao funil');
  }
  await waitForText(page, 'funciona melhor com Notificações', 30000);
  await waitAndClick(page, 'Continuar');

  // Prova comportamental da digitação: o toque termina só a frase atual. A
  // pergunta seguinte precisa voltar a animar a última letra e emitir pulsos
  // de 8 ms, cobrindo a regressão em que `instant` persistia pelo fluxo inteiro.
  await page.waitForSelector('[data-testid="onboarding-question-area"]', {
    visible: true,
    timeout: 30000,
  });
  await page.waitForFunction(
    () =>
      Array.isArray(window.__celesteVibrationCalls) &&
      window.__celesteVibrationCalls.filter((duration) => duration === 8).length >= 3,
    { timeout: 15000, polling: 50 }
  );
  await page.waitForSelector('[data-testid="typing-character-pulse"]', {
    visible: true,
    timeout: 5000,
  });
  await page.click('[data-testid="onboarding-question-area"]');
  console.log('  [click] onboarding-question-area (concluir introdução)');
  await sleep(100);
  const pulsesAfterIntroSkip = await page.evaluate(() => window.__celesteVibrationCalls.length);
  await page.waitForFunction(
    (previousCount) =>
      Array.isArray(window.__celesteVibrationCalls) &&
      window.__celesteVibrationCalls.length >= previousCount + 3,
    { timeout: 15000, polling: 50 },
    pulsesAfterIntroSkip
  );
  await page.waitForSelector('[data-testid="typing-character-pulse"]', {
    visible: true,
    timeout: 5000,
  });
  const typingPulseDurations = await page.evaluate(
    (from) => window.__celesteVibrationCalls.slice(from),
    pulsesAfterIntroSkip
  );
  if (!typingPulseDurations.length || typingPulseDurations.some((duration) => duration !== 8)) {
    throw new Error(`Pulso da digitação divergente: ${JSON.stringify(typingPulseDurations)}`);
  }
  console.log('  [haptics ok] movimento visual + pulsos de 8 ms continuaram na pergunta seguinte');

  await waitForText(page, 'que mude na sua vida', 30000); // pergunta 1 = o desejo
  const onboardingProgress = await page.$eval('[data-testid="onboarding-progress"]', (element) => ({
    now: Number(element.getAttribute('aria-valuenow')),
    label: element.getAttribute('aria-label'),
    visibleText: document.body.innerText,
  }));
  if (onboardingProgress.now !== 7 || onboardingProgress.label !== 'Progresso da conversa') {
    throw new Error(`Barra de progresso divergente: ${JSON.stringify(onboardingProgress)}`);
  }
  if (/\b\d+\s+de\s+28\b/i.test(onboardingProgress.visibleText)) {
    throw new Error('O total de perguntas nao deve aparecer no funil');
  }
  await assertChips(page, ['Ter mais paz e equilíbrio', 'Outra resposta'], 'desejo');
  await waitAndClick(page, 'Ter mais paz e equilíbrio');
  await waitAndClick(page, 'Continuar');
  await waitForText(page, 'importa tanto');
  await waitAndClick(page, 'Pular'); // pergunta não essencial tem "Pular" no canto
  await waitForText(page, 'parece estar no seu caminho');
  await assertChips(page, ['Tempo ou energia', 'Outra resposta'], 'obstáculo');
  await waitAndClick(page, 'Outra resposta');
  await typeAnswer(page, 'Tempo');
  await waitAndClick(page, 'Continuar');
  await waitForText(page, 'como devo te chamar');
  await typeAnswer(page, 'Teste');
  await waitForText(page, 'Onde você mora', 30000); // welcome-name auto-avança antes
  await typeAnswer(page, 'Guarulhos');

  await waitForText(page, 'Quantos anos você tem');
  await assertChips(page, ['25–34', 'Prefiro não responder'], 'faixa etária');
  await waitAndClick(page, '25–34');
  await waitForText(page, 'Qual é o seu gênero');
  await sleep(800);
  await assertChips(page, ['Feminino', 'Masculino', 'Não-binário', 'Prefiro não dizer'], 'gênero');
  await waitAndClick(page, 'Prefiro não dizer');
  await waitForText(page, 'Qual é a sua sexualidade');
  await assertChips(page, ['Heterossexual', 'Bissexual', 'Outra resposta'], 'sexualidade');
  await waitAndClick(page, 'Bissexual');

  await waitForText(page, 'filhos');
  await sleep(800);
  await assertChips(page, ['Sim', 'Não'], 'filhos');
  await waitAndClick(page, 'Não');
  await waitForText(page, 'pessoas mais importantes', 30000);
  await sleep(800);
  await waitAndClick(page, 'Continuar');

  await waitForText(page, 'O que você faz da vida');
  await assertChips(page, ['Sou autônomo(a) ou freelancer', 'Estou empreendendo', 'Outra resposta'], 'trabalho');
  await waitAndClick(page, 'Sou autônomo(a) ou freelancer');
  await waitForText(page, 'Como você se sente em relação ao seu trabalho');
  await sleep(800);
  await assertChips(
    page,
    ['Amo', 'Está bom por enquanto', 'Estou pronto para algo novo', 'Estou construindo algo em paralelo'],
    'relação com o trabalho'
  );
  await waitAndClick(page, 'Estou pronto para algo novo');
  await waitForText(page, 'Qual é o seu estado civil');
  await sleep(800);
  await assertChips(page, ['Solteiro(a)', 'Em um relacionamento', 'Casado(a)', 'É complicado'], 'estado civil');
  await waitAndClick(page, 'Solteiro(a)');
  await waitForText(page, 'algo do seu passado');
  await waitAndClick(page, 'Pular');
  await waitForText(page, 'o que eu deveria saber para te entender melhor');
  await typeAnswer(page, 'Sou criativo e persistente');

  await waitForText(page, 'Visualizações personalizadas', 30000); // tela de valor
  await sleep(500);
  await waitAndClick(page, 'Continuar');
  await waitForText(page, 'onde você está morando', 40000); // statement "sonhe maior" auto-avança antes
  await assertChips(page, ['Na praia ou no litoral', 'Em outro país', 'Outra resposta'], 'lugar dos sonhos');
  await waitAndClick(page, 'Na praia ou no litoral');
  await waitForText(page, 'tipo de casa');
  await sleep(1200);
  await assertChips(page, ['Vila à Beira-Mar', 'Cabana'], 'casa dos sonhos');
  await waitAndClick(page, 'Vila à Beira-Mar');
  await waitAndClick(page, 'Continuar');

  await waitForText(page, 'Conheça o seu futuro eu', 30000);
  await waitAndClick(page, 'Continuar');
  await waitForText(page, 'que tipo de parceiro(a) você quer atrair', 30000);
  await assertChips(page, ['Emocionalmente maduro(a)', 'Outra resposta'], 'parceiro');
  await waitAndClick(page, 'Outra resposta');
  await typeAnswer(page, 'Reciprocidade e calma');
  await waitAndClick(page, 'Continuar');
  await waitForText(page, 'Existe uma pessoa específica', 30000);
  await sleep(800);
  await assertChips(page, ['Sim', 'Não'], 'pessoa específica');
  await waitAndClick(page, 'Sim');
  await waitForText(page, 'nome da pessoa que você está manifestando', 30000);
  await typeAnswer(page, 'Alex');

  // O Traço Celeste é o gatilho proprietário: a história pessoal não aparece
  // antes das três estrelas e se revela depois do gesto completo.
  await waitForText(page, 'SUA PRIMEIRA CENA-ÂNCORA', 40000);
  const onboardingCloudState = await page.evaluate(() => {
    const profile = JSON.parse(localStorage.getItem('@stella_state_v2') || '{}').profile || {};
    return {
      version: profile.cloudConsentVersion ?? null,
      personalization: profile.cloudPersonalization === true,
      adult: profile.cloudAdultConfirmed === true,
      narration: profile.cloudNarrationConsent === true,
      dream: profile.cloudDreamConsent === true,
    };
  });
  if (
    onboardingCloudState.version !== null ||
    onboardingCloudState.personalization ||
    onboardingCloudState.adult ||
    onboardingCloudState.narration ||
    onboardingCloudState.dream
  ) {
    throw new Error(`Onboarding ativou nuvem sem consentimento posterior: ${JSON.stringify(onboardingCloudState)}`);
  }
  const generationSourceHandle = await page.waitForFunction(
    (allowGemini) => {
      const saved = JSON.parse(localStorage.getItem('@stella_state_v2') || '{}');
      const source = saved.manifestations?.[0]?.generation?.source;
      if (source === 'local') return source;
      if (allowGemini && source === 'celeste-ai') return source;
      return false;
    },
    { timeout: 30000, polling: 300 },
    false
  );
  const generationSource = await generationSourceHandle.jsonValue();
  // A chamada direta feita pelo deploy comprova o Gemini e sua base ao vivo.
  // No fluxo da pessoa, demora/indisponibilidade deve aceitar o fallback local
  // testado em vez de transformar resiliência em uma falsa falha de produto.
  console.log(`  [scene] origem=${generationSource}`);
  await waitForText(page, 'SEU TRAÇO CELESTE');
  const leakedBeforeTrace = await page.$('[data-testid="anchor-scene-content"], [data-testid="reveal-cena-viva"]');
  if (leakedBeforeTrace) throw new Error('Cena-Âncora apareceu antes de completar o Traço Celeste');
  await page.screenshot({ path: path.join(SHOT_DIR, 'trace-before.png') });
  await pressTestId(page, 'trace-star-1');
  await waitForText(page, '1 de 3 estrelas acesas');
  await clickTestId(page, 'trace-star-2');
  await waitForText(page, '2 de 3 estrelas acesas');
  if (await page.$('[data-testid="reveal-cena-viva"]')) throw new Error('Cena viva apareceu antes da 3ª estrela');
  await clickTestId(page, 'trace-star-3');
  await waitForText(page, 'Sua Cena-Âncora está aberta');
  // Cena viva: a imagem carregou e está tocando (estrelas → sol). O onboarding não liga a nuvem, então é a cena
  // pronta escolhida pelas respostas, com o rótulo honesto.
  await page.waitForSelector('[data-testid="reveal-cena-viva"][data-active="true"]', { visible: true, timeout: 20000 });
  await waitForText(page, 'Cena inspirada nas suas respostas');
  await sleep(3500); // a frase entra depois do sol (2,4 s a 3,3 s da intro)
  await (await page.$('[data-testid="reveal-cena-viva"]')).screenshot({ path: path.join(SHOT_DIR, 'reveal-cena-viva.png') });
  await waitForText(page, 'Ter mais paz e equilíbrio');
  await waitForText(page, 'Sua ponte para hoje');
  // Compartilhar a Cena-Âncora: o botão fica fora da cena e do rótulo; cartão e vídeo com a cena pronta
  await assertShareOpenerClear(page, 'ancora');
  await assertShare(page, 'ancora', { saveCard: true });
  // A URL carrega o id e anchorOpenedAt persiste: F5 retoma a cena aberta sem
  // pedir o ritual de novo nem adivinhar outra história.
  await sleep(700);
  await page.reload({ waitUntil: 'networkidle2', timeout: 60000 });
  await waitForText(page, 'Sua Cena-Âncora está aberta', 40000);
  await waitForText(page, '3 de 3 estrelas acesas');
  await waitForText(page, 'Sua ponte para hoje');
  await page.setViewport({ width: 390, height: 664 });
  const bridgeLayout = await page.$eval('[data-testid="anchor-bridge-input"]', (element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
  }));
  if (bridgeLayout.scrollHeight > bridgeLayout.clientHeight + 2) {
    throw new Error(`Ponte para hoje ficou cortada no iPhone: ${JSON.stringify(bridgeLayout)}`);
  }
  await page.screenshot({ path: path.join(SHOT_DIR, 'reveal.png') });
  const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  if (mobileOverflow) throw new Error('Reveal tem rolagem horizontal no celular');

  await page.setViewport({ width: 1440, height: 900 });
  await sleep(500);
  const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  if (desktopOverflow) throw new Error('Reveal tem rolagem horizontal no desktop');
  await page.screenshot({ path: path.join(SHOT_DIR, 'reveal-desktop.png') });
  await page.setViewport({ width: 420, height: 900 });
  await waitAndClick(page, 'Guardar minha Cena-Âncora');

  await waitForText(page, 'Um começo transparente', 40000);
  await waitForText(page, 'Acesso aberto nesta versão');
  await waitForText(page, 'Nenhum teste começa');
  await page.screenshot({ path: path.join(SHOT_DIR, 'paywall.png') });
  await waitAndClick(page, 'Entrar no Celeste');
  await waitForHome(page, 20000);
  await waitForText(page, 'Ter mais paz e equilíbrio', 20000); // Home abre COM a manifestação criada, não vazia
  await page.waitForFunction(
    `JSON.parse(localStorage.getItem('@stella_state_v2') || '{}').onboardingDone === true`,
    { timeout: 15000, polling: 200 }
  );
  // A entrada precisa sobreviver a um F5 imediato, não apenas funcionar em memória.
  await page.reload({ waitUntil: 'networkidle2', timeout: 60000 });
  await waitForText(page, 'Manifestar', 30000);
  await waitForText(page, 'Ter mais paz e equilíbrio', 20000);
  await sleep(2000);
  await page.screenshot({ path: path.join(SHOT_DIR, 'app.png') });

  // Plano Celeste no site (bug real de 20/10/2026): "Ativar" precisa ativar e a
  // prática da vez precisa abrir pela Home e ficar registrada como concluída.
  await clickTestId(page, 'open-practice-plan');
  await page.waitForSelector('[data-testid="practice-plan-screen"]', { visible: true, timeout: 20000 });
  await clickTestId(page, 'activate-practice-plan');
  await waitForText(page, 'Plano ativo', 15000);
  await page.waitForSelector('[data-testid="practice-plan-now"]', { visible: true, timeout: 15000 });
  await page.goto(URL, { waitUntil: 'networkidle2', timeout: 60000 });
  await waitForHome(page, 30000);
  await clickTestId(page, 'home-practice-now');
  await page.waitForSelector('[data-testid="practice-ritual-screen"]', { visible: true, timeout: 20000 });
  if (await page.evaluate(() => document.body.innerText.includes('Adiar 10 min'))) {
    throw new Error('Adiar 10 min apareceu no site, onde nao existe lembrete para adiar');
  }
  await clickTestId(page, 'practice-confirm-vision-read');
  for (let repetition = 1; repetition <= 2; repetition += 1) {
    await clickTestId(page, 'practice-accessible-confirm');
    await sleep(700);
  }
  await page.waitForSelector('[data-testid="practice-ritual-complete"]', { visible: true, timeout: 15000 });
  await page
    .waitForFunction(
      () => ((JSON.parse(localStorage.getItem('@stella_state_v2') || '{}').practicePlan || {}).receipts || []).length === 1,
      { timeout: 15000, polling: 300 }
    )
    .catch(() => {
      throw new Error('Pratica do Plano no site nao foi registrada como concluida');
    });
  console.log('  [plano ok] ativou no site, abriu pela Home e registrou a pratica');
  await assertShare(page, 'pratica');
  await page.goto(URL, { waitUntil: 'networkidle2', timeout: 60000 });
  await waitForHome(page, 30000);

  // O ritual diário deve nascer da resposta real do onboarding e abrir em um
  // toque, sem substituir nem duplicar os 3S que já fazem parte da jornada.
  await clickTestId(page, 'open-daily-ritual');
  await page.waitForSelector('[data-testid="daily-ritual-screen"]', {
    visible: true,
    timeout: 20000,
  });
  await waitForText(page, 'Seu minuto Celeste', 20000);
  await waitForText(page, 'Ter mais paz e equilíbrio', 20000);
  const ritualOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1
  );
  if (ritualOverflow) throw new Error('Ritual de um minuto tem rolagem horizontal no celular');
  await page.screenshot({ path: path.join(SHOT_DIR, 'ritual-diario.png') });
  await page.goBack({ waitUntil: 'networkidle2', timeout: 60000 });
  await waitForText(page, 'Manifestar', 30000);

  // O despertar é uma sequência montada pela pessoa. No web ela salva a
  // escolha sem fingir que o navegador criou um alarme do sistema.
  await clickTestId(page, 'open-affirmation-alarm');
  await waitForText(page, 'Meu despertar', 20000);
  await waitForText(page, 'No site você pode preparar e ouvir', 20000);
  // Os 3 tipos: Cena-Âncora e visão (cena viva + história narrada), depois a frase própria.
  const clickFirstMatch = async (selector) => {
    await page.waitForSelector(selector, { visible: true, timeout: 15000 });
    await page.$eval(selector, (el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
    await sleep(180);
    await page.click(selector);
    console.log(`  [click] ${selector}`);
  };
  await clickTestId(page, 'wake-sequence-add');
  await clickTestId(page, 'wake-picker-tab-anchor');
  await clickFirstMatch('[data-testid^="wake-picker-item-anchor:"]');
  await clickTestId(page, 'wake-picker-tab-vision');
  await clickFirstMatch('[data-testid^="wake-picker-item-"][data-testid*=":vision:"]');
  await clickTestId(page, 'wake-picker-tab-affirmation');
  const customWake = 'Eu acordo confiante e pronta para viver um dia extraordinário.';
  await page.waitForSelector('[data-testid="custom-alarm-affirmation"]', { visible: true });
  await page.type('[data-testid="custom-alarm-affirmation"]', customWake, { delay: 12 });
  await clickTestId(page, 'save-custom-alarm-affirmation');
  await clickTestId(page, 'wake-picker-close');
  await page.waitForSelector('[data-testid="custom-alarm-affirmation"]', { hidden: true, timeout: 15000 });
  await page.waitForSelector('[data-testid="wake-sequence-item-2"]', { visible: true, timeout: 15000 });
  await page.waitForFunction((text) => document.body.innerText.includes(text), { timeout: 15000 }, customWake);
  await page.$eval('[data-testid="alarm-time-input"]', (input) => {
    input.focus();
    input.select();
  });
  await page.keyboard.press('Backspace');
  await sleep(150);
  await page.keyboard.type('0630', { delay: 12 });
  await sleep(500);
  const alarmDraftValue = await page.$eval('[data-testid="alarm-time-input"]', (input) => input.value);
  if (alarmDraftValue !== '06:30') {
    throw new Error(`HorÃ¡rio do despertador nÃ£o aceitou 06:30: ${JSON.stringify(alarmDraftValue)}`);
  }
  await clickTestId(page, 'activate-affirmation-alarm');
  await waitForText(page, 'Escolha salva neste aparelho', 15000);
  const webAlarmState = await page.evaluate(() => {
    const ritual = JSON.parse(localStorage.getItem('@stella_state_v2') || '{}').morningRitual || {};
    const control = document.querySelector('[data-testid="activate-affirmation-alarm"]');
    const switchParts = control ? [control, ...control.querySelectorAll('*')] : [];
    return {
      enabled: ritual.reminderEnabled === true,
      disabled: switchParts.some(
        (part) => part.disabled === true || part.getAttribute('aria-disabled') === 'true'
      ),
      time: ritual.reminderTime,
      phrase: ritual.wakeAffirmationText,
      sequence: (ritual.wakeSequence || []).map((entry) => (typeof entry === 'string' ? entry : entry && entry.id)),
    };
  });
  // 1.0.3: the alarm sound is the FIRST item of the sequence, of any kind (here the Anchor Scene, cut at a sentence
  // end, <= 280 characters); her own phrase stays in the sequence as the third item.
  if (
    webAlarmState.enabled ||
    webAlarmState.disabled ||
    webAlarmState.time !== '06:30' ||
    !String(webAlarmState.sequence[0] || '').startsWith('anchor:') ||
    !webAlarmState.sequence.includes('custom') ||
    typeof webAlarmState.phrase !== 'string' ||
    !webAlarmState.phrase.trim() ||
    webAlarmState.phrase.length > 280
  ) {
    throw new Error(`Web não salvou o rascunho corretamente: ${JSON.stringify(webAlarmState)}`);
  }

  // Ouvir agora: o Traço Celeste abre a sequência e a 3ª estrela inicia a voz no mesmo
  // toque (Safari do iPhone descarta som pedido depois). Nada toca antes dela.
  const wakePosition = (prefix) =>
    page.waitForFunction(
      (text) => (document.querySelector('[data-testid="wake-position"]')?.textContent || '').startsWith(text),
      { timeout: 15000, polling: 100 },
      prefix
    );
  await clickTestId(page, 'wake-listen-now');
  await page.waitForSelector('[data-testid="wake-sequence-screen"]', { visible: true, timeout: 20000 });
  await waitForText(page, 'SEU TRAÇO CELESTE', 20000);
  const voicesBeforeTrace = await page.evaluate(() => window.__celesteVoiceStarts.length);
  await clickTestId(page, 'trace-star-1');
  await waitForText(page, '1 de 3 estrelas acesas');
  await clickTestId(page, 'trace-star-2');
  await waitForText(page, '2 de 3 estrelas acesas');
  if ((await page.evaluate(() => window.__celesteVoiceStarts.length)) !== voicesBeforeTrace) {
    throw new Error('A voz do despertar começou antes da 3ª estrela');
  }
  await page.$eval('[data-testid="trace-star-3"]', (el) => el.scrollIntoView({ block: 'center' }));
  await sleep(180);
  const thirdStarAt = await page.evaluate(() => performance.now());
  await page.click('[data-testid="trace-star-3"]');
  const firstVoice = await (
    await page.waitForFunction(
      (since) => window.__celesteVoiceStarts.find((start) => start.at >= since) || false,
      { timeout: 5000, polling: 20 },
      thirdStarAt
    )
  ).jsonValue();
  const voiceDelay = Math.round(firstVoice.at - thirdStarAt);
  if (voiceDelay > 1000) throw new Error(`A voz começou ${voiceDelay} ms depois da 3ª estrela (máximo 1 s)`);
  console.log(`  [despertar ok] voz (${firstVoice.kind}) começou ${voiceDelay} ms após a 3ª estrela`);
  await page.waitForSelector('[data-testid="wake-player"]', { visible: true, timeout: 15000 });
  await wakePosition('1 de 3');
  // Narração com vídeo e palavras: a cena viva toca e a legenda avança com a voz (palavra por palavra, pelos
  // avisos da voz do aparelho); a história em texto sai de baixo enquanto ela conta; uma cena animando só.
  await page.waitForSelector('[data-testid="narrated-scene"] [data-testid="cena-viva"][data-active="true"]', {
    visible: true,
    timeout: 20000,
  });
  const captionNow = () =>
    page.$eval('[data-testid="narrated-scene"]', (node) => Number(node.getAttribute('data-progress')));
  const captionStart = await captionNow();
  await page.waitForFunction(
    (from) => Number(document.querySelector('[data-testid="narrated-scene"]')?.getAttribute('data-progress')) > from,
    { timeout: 10000, polling: 100 },
    captionStart
  );
  await sleep(1500);
  const captionLater = await captionNow();
  const narratedState = await page.evaluate(() => ({
    playing: !!document.querySelector('[data-testid="wake-pause"]'),
    activeScenes: document.querySelectorAll('[data-testid="cena-viva"][data-active="true"]').length,
    label: document.querySelector('[data-testid="narrated-scene"] [data-testid="cena-viva"]')?.getAttribute('aria-label') || '',
    storyText: [...document.querySelectorAll('[data-testid="wake-player"] div')].some(
      (node) => node.children.length === 0 && node.textContent.length > 120
    ),
  }));
  if (
    !(captionLater > captionStart) ||
    !narratedState.playing ||
    narratedState.activeScenes !== 1 ||
    narratedState.label.length < 40 ||
    narratedState.storyText
  ) {
    throw new Error(`Narração sem palavras acompanhando a voz: ${JSON.stringify({ captionStart, captionLater, ...narratedState, label: narratedState.label.length })}`);
  }
  console.log(`  [narração ok] legenda ${captionStart} → ${captionLater} com a voz tocando; texto inteiro no rótulo`);
  const voicesBeforeNext = await page.evaluate(() => window.__celesteVoiceStarts.length);
  await clickTestId(page, 'wake-next');
  await wakePosition('2 de 3');
  await page.waitForFunction(
    (count) => window.__celesteVoiceStarts.length > count,
    { timeout: 3000, polling: 50 },
    voicesBeforeNext
  );
  await page.waitForSelector('[data-testid="narrated-scene"]', { visible: true, timeout: 20000 });
  await clickTestId(page, 'wake-next');
  await wakePosition('3 de 3');
  await page.waitForSelector('[data-testid="wake-phrase-card"]', { visible: true, timeout: 15000 });
  await waitForText(page, customWake, 15000);
  // A frase curta pode terminar sozinha antes do toque; os dois caminhos chegam ao fim.
  if (await page.$('[data-testid="wake-next"]')) await page.click('[data-testid="wake-next"]');
  await page.waitForSelector('[data-testid="wake-complete"]', { visible: true, timeout: 20000 });
  await page.screenshot({ path: path.join(SHOT_DIR, 'despertar-ouvir.png') });
  await clickTestId(page, 'wake-back');
  await waitForText(page, 'Meu despertar', 20000);

  // O relato continua privado no diario. Reflexao e afirmacao usam sentimento
  // e tema sem recontar a cena, e a transformacao persiste seu recibo tecnico.
  await clickTestId(page, 'affirmation-alarm-back');
  await waitForText(page, 'Manifestar', 20000);
  if (USE_GEMINI) {
    const assertNoPaidAttemptBeforeConsent = () => {
      const attemptsBeforeCloudConsent = paidUiSmokeAttempts.filter(
        (attempt) => attempt.phase === 'before-consent'
      );
      if (attemptsBeforeCloudConsent.length) {
        throw new Error(
          `API paga tentada antes do consentimento: ${attemptsBeforeCloudConsent
            .map((attempt) => attempt.pathname)
            .join(', ')}`
        );
      }
    };
    assertNoPaidAttemptBeforeConsent();
    await clickTestId(page, 'open-profile');
    await waitForText(page, 'Processamento opcional em nuvem', 20000);
    await clickTestId(page, 'profile-gemini-switch');
    await waitForText(page, 'Confirme que você tem 18 anos ou mais', 15000);
    await waitAndClick(page, 'Tenho 18+ · Permitir', 30000, {
      beforeClick: () => {
        assertNoPaidAttemptBeforeConsent();
        uiSmokeCloudPhase = 'confirming-consent';
      },
      afterClick: () => {
        uiSmokeCloudPhase = 'after-consent';
      },
    });
    await page.waitForFunction(
      `(version) => { const p = JSON.parse(localStorage.getItem('@stella_state_v2') || '{}').profile || {}; return p.cloudConsentVersion === version && p.cloudPersonalization === true && p.cloudDreamConsent === true && p.cloudAdultConfirmed === true; }`,
      { timeout: 15000, polling: 200 },
      CLOUD_CONSENT_VERSION
    );
    await page.goBack({ waitUntil: 'networkidle2', timeout: 60000 });
    await waitForText(page, 'Manifestar', 20000);
  } else {
    await assertDreamCloudPolicy(browser, page);
  }
  await clickTestId(page, 'open-dream-journal');
  await waitForText(page, 'Meus sonhos', 20000);
  await page.waitForSelector('[data-testid="dream-report-input"]', {
    visible: true,
    timeout: 20000,
  });
  const dreamReport = 'Eu estava em uma casa perto do mar.';
  await page.type('[data-testid="dream-report-input"]', dreamReport, { delay: 12 });
  await clickTestId(page, 'dream-feeling-calm');
  await clickTestId(page, 'transform-dream');
  await page.click('[data-testid="transform-dream"]');
  const dreamResultTimeout = USE_GEMINI ? 30000 : 15000;
  await page.waitForFunction(
    () => {
      const text = (document.querySelector('[data-testid="dream-personalized-affirmation"]')?.innerText || '')
        .trim()
        .toLowerCase();
      return text.length >= 24 && !text.includes('casa perto do mar');
    },
    { timeout: dreamResultTimeout, polling: 200 }
  );
  const dreamVersionHandle = await page.waitForFunction(
    (allowCloudVersion) => {
      const entries = JSON.parse(localStorage.getItem('@stella_state_v2') || '{}').morningRitual?.entries || [];
      const entry = entries[0];
      if (!entry || entry.dreamAnchor !== '') return false;
      if (entry.generatorVersion === 'dream-local-v4') return entry.generatorVersion;
      if (allowCloudVersion && entry.generatorVersion === 'celeste-dream-v3') {
        return entry.generatorVersion;
      }
      return false;
    },
    { timeout: dreamResultTimeout, polling: 200 },
    USE_GEMINI
  );
  const dreamVersion = await dreamVersionHandle.jsonValue();
  const dreamCloudSkipped =
    USE_GEMINI && dreamVersion === 'dream-local-v4' && (await retryDreamCloud(page)) === 'billing';
  if (dreamCloudSkipped) {
    console.log('  [sonho] nuvem PULADO (cobranca do Gemini, 503 provider_billing): fica o sonho local com "Tentar reflexão em nuvem"');
  }
  await sleep(900);
  // o sonho ganhou a cena viva: sem imagem do sonho, a cena pronta, com o rótulo honesto
  await page.waitForSelector('[data-testid="dream-cena-viva"]', { visible: true, timeout: 15000 });
  await waitForText(page, 'Cena inspirada nas suas respostas', 15000).catch(() => {
    throw new Error('Cena pronta do sonho sem o rótulo "Cena inspirada nas suas respostas"');
  });
  console.log('  [cena viva ok] sonho: cena pronta com o rótulo honesto');
  await assertShareOpenerClear(page, 'sonho');
  await assertShare(page, 'sonho');
  const matchingDreams = await page.evaluate((report) => {
    const entries = JSON.parse(localStorage.getItem('@stella_state_v2') || '{}').morningRitual?.entries || [];
    return entries.filter((entry) => entry.dream === report).length;
  }, dreamReport);
  if (matchingDreams !== 1) {
    throw new Error(`Clique duplo criou ${matchingDreams} copias do mesmo sonho`);
  }
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    [...document.querySelectorAll('*')]
      .filter((element) => element.scrollHeight > element.clientHeight + 20)
      .forEach((element) => { element.scrollTop = 0; });
  });
  await page.setViewport({ width: 320, height: 480 });
  await sleep(400);
  const dreamOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  if (dreamOverflow) throw new Error('Sonhos tem rolagem horizontal em 320x480');
  await page.screenshot({ path: path.join(SHOT_DIR, 'sonhos-320x480.png') });
  await page.setViewport({ width: 420, height: 900 });
  await clickTestId(page, 'morning-ritual-back');
  await waitForText(page, 'Manifestar', 20000);

  // A permissão dos processadores é reversível: desligar não pede confirmação;
  // religar exige uma confirmação nova de 18+ e de envio ao provedor.
  await clickTestId(page, 'open-profile');
  await waitForText(page, 'Processamento opcional em nuvem', 20000);
  const geminiInitiallyOn = await page.evaluate(
    (consentVersion) => {
      const profile = JSON.parse(localStorage.getItem('@stella_state_v2') || '{}').profile || {};
      return profile.cloudConsentVersion === consentVersion &&
        profile.cloudPersonalization === true &&
        profile.cloudAdultConfirmed === true;
    },
    CLOUD_CONSENT_VERSION
  );
  if (geminiInitiallyOn) {
    await clickTestId(page, 'profile-gemini-switch');
    await page.waitForFunction(
      `(() => { const p = JSON.parse(localStorage.getItem('@stella_state_v2') || '{}').profile || {}; return p.cloudPersonalization === false && p.cloudAdultConfirmed === false; })()`,
      { timeout: 15000, polling: 200 }
    );
  }
  await clickTestId(page, 'profile-gemini-switch');
  await waitForText(page, 'Confirme que você tem 18 anos ou mais', 15000);
  await waitAndClick(page, 'Tenho 18+ · Permitir');
  await page.waitForFunction(
    `(version) => { const p = JSON.parse(localStorage.getItem('@stella_state_v2') || '{}').profile || {}; return p.cloudConsentVersion === version && p.cloudPersonalization === true && p.cloudAdultConfirmed === true; }`,
    { timeout: 15000, polling: 200 },
    CLOUD_CONSENT_VERSION
  );
  await clickTestId(page, 'profile-gemini-switch');
  await page.waitForFunction(
    `(() => { const p = JSON.parse(localStorage.getItem('@stella_state_v2') || '{}').profile || {}; return p.cloudPersonalization === false && p.cloudAdultConfirmed === false; })()`,
    { timeout: 15000, polling: 200 }
  );
  const staleConsentDialog = await page.evaluate(() =>
    document.body.innerText.includes('Permitir processamento em nuvem?')
  );
  if (staleConsentDialog) throw new Error('Desligar a personalização Gemini abriu confirmação indevida');
  await page.goBack({ waitUntil: 'networkidle2', timeout: 60000 });
  await waitForText(page, 'Manifestar', 20000);

  // Comunidade começa vazia e nunca inventa depoimentos. Sem conta/backend, o
  // envio vira rascunho local e a autora consegue apagá-lo imediatamente.
  await waitAndClick(page, 'Comunidade');
  await waitForText(page, 'Ainda não há relatos publicados', 20000);
  await waitAndClick(page, 'Contar o que aconteceu');
  await clickTestId(page, 'community-kind-evidence');
  await clickTestId(page, 'community-circle-coragem-confianca');
  const story = 'Percebi que comecei a agir com mais confiança durante esta semana.';
  const storyInput = await page.waitForSelector('[data-testid="community-story-input"]', { visible: true, timeout: 15000 });
  await storyInput.type(story, { delay: 10 });
  await waitAndClick(page, 'Salvar neste aparelho');
  await waitForText(page, 'Rascunho salvo neste aparelho', 20000);
  await waitForText(page, story, 20000);
  await waitAndClick(page, 'Apagar este relato');
  await waitForText(page, 'Um rascunho local é apagado deste aparelho', 15000);
  await waitAndClick(page, 'Apagar');
  await waitForText(page, 'Seu relato pode começar aqui', 20000);
  await waitAndClick(page, 'Manifestar');
  await waitForHome(page, 20000);

  // A Âncora, as seis afirmações presentes e a reflexão do sonho têm papéis
  // distintos. O deck deve usar a suíte 6+6 pessoal e manter o sonho separado.
  const personalDeck = await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('@stella_state_v2') || '{}');
    const manifestations = Array.isArray(saved.manifestations) ? saved.manifestations : [];
    const anchor = manifestations.find((item) => item?.id === saved.anchorSceneId) ||
      manifestations.find((item) => item?.origin === 'onboarding-anchor');
    const lang = saved.lang === 'en' ? 'en' : 'pt';
    const affirmations = anchor?.journeySuiteByLang?.[lang]?.affirmations || [];
    const dreamAffirmation = saved.morningRitual?.entries?.[0]?.affirmation || '';
    return {
      affirmations: affirmations.map((item) => ({ category: item.category, text: item.text })),
      dreamAffirmation,
    };
  });
  const expectedCategories = ['Love', 'Wealth', 'Career', 'Health', 'Confidence', 'Peace'];
  if (
    personalDeck.affirmations.length !== expectedCategories.length ||
    personalDeck.affirmations.some(
      (item, index) => item.category !== expectedCategories[index] || !item.text
    )
  ) {
    throw new Error(`Suíte pessoal 6+6 inválida: ${JSON.stringify(personalDeck.affirmations)}`);
  }
  if (!personalDeck.dreamAffirmation) throw new Error('Sonho não salvou sua afirmação própria');
  await waitAndClick(page, 'Afirmações');
  await waitForText(page, 'Dos seus sonhos');
  await waitForAffirmationInDeck(page, personalDeck.affirmations[0].text);

  // Cena viva nos cards, um animado por vez: o card da vez (e a visão em foco) anima; os outros ficam parados.
  // Sem nuvem não existe imagem pessoal, então a cena pintada é a cena pronta das respostas (praia).
  const personalVisuals = await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('@stella_state_v2') || '{}');
    return (saved.manifestations || []).reduce(
      (total, item) => total + Object.keys(item.journeyVisuals || {}).length + (item.visual ? 1 : 0),
      0
    );
  });
  if (personalVisuals !== 0) throw new Error(`E2E sem nuvem gerou imagem pessoal: ${personalVisuals}`);
  const cardScenes = () =>
    page.$$eval('[data-testid="cena-viva"]', (nodes) =>
      nodes.map((node) => {
        const canvas = node.querySelector('canvas');
        const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        const colors = new Set();
        for (let i = 0; i < pixels.length && colors.size < 40; i += 4 * 997) {
          colors.add(`${pixels[i]},${pixels[i + 1]},${pixels[i + 2]}`);
        }
        return { active: node.getAttribute('data-active') === 'true', painted: colors.size >= 20 };
      })
    );
  const assertOneLiveCard = async (where) => {
    await page.waitForSelector('[data-testid="cena-viva"][data-active="true"]', { visible: true, timeout: 20000 });
    const scenes = await cardScenes();
    const live = scenes.filter((scene) => scene.active);
    if (live.length !== 1 || !live[0].painted) {
      throw new Error(`${where}: esperava 1 card com a cena pronta animando, veio ${JSON.stringify(scenes)}`);
    }
    // cena pronta (não a imagem dela) sempre com o rótulo honesto
    await waitForText(page, 'Cena inspirada nas suas respostas', 10000).catch(() => {
      throw new Error(`${where}: cena pronta no card sem o rótulo "Cena inspirada nas suas respostas"`);
    });
    console.log(`  [cena viva ok] ${where}: 1 card animado de ${scenes.length} cena(s), cena pronta pintada e rotulada`);
  };
  await assertOneLiveCard('Afirmações');
  await assertShareOpenerClear(page, 'afirmacao');
  await assertShare(page, 'afirmacao', { saveCard: true });
  await waitAndClick(page, 'Dos seus sonhos');
  await waitForText(page, personalDeck.dreamAffirmation, 20000);
  await assertOneLiveCard('Afirmações (sonho)');
  await waitAndClick(page, 'Visões');
  await waitForText(page, 'Deslize até a visão', 20000);
  await assertOneLiveCard('Visões');
  await assertShareOpenerClear(page, 'visao');
  await assertShare(page, 'visao');
  // "Reduzir movimento": imagem parada, nenhuma cena animando
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.waitForFunction(
    () => !document.querySelector('[data-testid="cena-viva"][data-active="true"]'),
    { timeout: 10000, polling: 100 }
  );
  await sleep(600);
  const stillScenes = await cardScenes();
  if (!stillScenes.length || stillScenes.some((scene) => scene.active)) {
    throw new Error(`Reduzir movimento deixou cena animando: ${JSON.stringify(stillScenes)}`);
  }
  console.log(`  [cena viva ok] reduzir movimento: ${stillScenes.length} cena(s) parada(s), nenhuma animando`);
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
  await assertOneLiveCard('Visões (movimento de volta)');
  // o player da visão em foco (tocando no card, como ela abriria): o compartilhar de lá também chega certo (visao)
  const focusedVisionTitle = await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('@stella_state_v2') || '{}');
    const anchor = (saved.manifestations || []).find((item) => item?.id === saved.anchorSceneId);
    return anchor?.journeySuiteByLang?.pt?.visions?.[0]?.title || '';
  });
  if (!focusedVisionTitle) throw new Error('Visão em foco sem título para abrir o player');
  const focusedVisionCard = await page.waitForFunction(
    (title) =>
      [...document.querySelectorAll('[role="button"]')].find(
        (node) => node.getAttribute('aria-label') === title && node.getClientRects().length > 0
      ) || false,
    { timeout: 15000, polling: 200 },
    focusedVisionTitle
  );
  await focusedVisionCard.asElement().click();
  await page.waitForSelector('[data-testid="vision-player-stage"]', { visible: true, timeout: 20000 });
  await assertShare(page, 'visao');
  await waitAndClick(page, 'Manifestar');
  await waitForHome(page, 20000);

  // Falha de armazenamento não pode parecer sucesso. Força quota/permissão
  // negada, confirma o aviso global e depois prova que o botão tenta novamente.
  await page.evaluate(() => {
    const storageProto = Object.getPrototypeOf(window.localStorage);
    window.__celesteOriginalSetItem = storageProto.setItem;
    storageProto.setItem = () => {
      throw new Error('storage-blocked-for-e2e');
    };
  });
  const openedPersonalManifestation = await page.evaluate(() => {
    const card = [...document.querySelectorAll('[role="button"], button')].find((element) =>
      /ainda não praticada hoje/i.test(element.getAttribute('aria-label') || '')
    );
    if (!card) return false;
    card.scrollIntoView({ block: 'center', inline: 'center' });
    card.click();
    return true;
  });
  if (!openedPersonalManifestation) {
    throw new Error('Card da manifestação pessoal não ficou acessível na Home');
  }
  await waitForText(page, 'Sua narrativa em áudio', 30000);
  await waitAndClick(page, 'Marcar a prática de hoje');
  await waitForText(page, 'Não conseguimos guardar suas últimas mudanças', 30000);
  await page.evaluate(() => {
    Object.getPrototypeOf(window.localStorage).setItem = window.__celesteOriginalSetItem;
    delete window.__celesteOriginalSetItem;
    localStorage.setItem('__celeste_retry_probe', 'ok');
    localStorage.removeItem('__celeste_retry_probe');
  });
  await clickTestId(page, 'celeste-storage-persist-retry');
  try {
    await page.waitForSelector('[data-testid="celeste-storage-persist-retry"]', {
      hidden: true,
      timeout: 15000,
    });
  } catch (_error) {
    const retryState = await page.evaluate(() => {
      const button = document.querySelector('[data-testid="celeste-storage-persist-retry"]');
      const saved = JSON.parse(localStorage.getItem('@stella_state_v2') || '{}');
      return {
        buttonText: button?.innerText || button?.textContent || null,
        buttonDisabled: button?.getAttribute('aria-disabled') || button?.disabled || false,
        sessions: saved.manifestations?.map((item) => item.sessions) || [],
      };
    });
    throw new Error(`Nova tentativa de persistencia nao concluiu: ${JSON.stringify(retryState)}`);
  }
  const retriedPracticePersisted = await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('@stella_state_v2') || '{}');
    return saved.manifestations?.some((item) => Array.isArray(item.sessions) && item.sessions.length > 0);
  });
  if (!retriedPracticePersisted) throw new Error('A nova tentativa sumiu com a pratica pendente');

  // Manifestação: a Cena-Âncora compartilha como ancora; outra manifestação, como afirmacao (a mesma escolha do
  // despertar). A desta tela é a Cena-Âncora do onboarding; a outra entra como cópia dela com outro id.
  await assertShare(page, 'ancora');
  const otherManifestationId = await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('@stella_state_v2') || '{}');
    const anchor = (saved.manifestations || []).find((item) => item?.id === saved.anchorSceneId);
    if (!anchor) return null;
    const other = { ...anchor, id: 'e2e-outra-manifestacao', origin: 'e2e', title: 'Outra manifestação' };
    localStorage.setItem('@stella_state_v2', JSON.stringify({ ...saved, manifestations: [...saved.manifestations, other] }));
    return other.id;
  });
  if (!otherManifestationId) throw new Error('Sem a Cena-Âncora para copiar como outra manifestação');
  await page.goto(new globalThis.URL(`/m/${otherManifestationId}`, URL).toString(), { waitUntil: 'networkidle2', timeout: 60000 });
  await waitForText(page, 'Outra manifestação', 30000);
  const anchorOpener = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="share-open-ancora"]')].some((node) => node.getClientRects().length > 0)
  );
  if (anchorOpener) throw new Error('Manifestação que não é a Cena-Âncora compartilha como ancora');
  await assertShare(page, 'afirmacao');
  await assertStoryVideo(browser, page, runtimeErrors);

  if (fontErrors.length) {
    throw new Error(`FONTE DOS ÍCONES quebrada em produção: ${fontErrors[0]}`);
  }
  if (runtimeErrors.length) {
    throw new Error(`Erro JavaScript durante o fluxo principal: ${runtimeErrors[0]}`);
  }

  // Backup antigo ou adulterado não pode derrubar a revelação. Este era um bug
  // real: `personalizedWith` como string passava pela importação e quebrava no
  // `.map()`. O load defensivo deve normalizar o campo para uma lista vazia.
  const imported = await browser.newPage();
  const importedErrors = [];
  imported.on('pageerror', (error) => importedErrors.push(String(error)));
  await imported.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await imported.evaluate(() => {
    localStorage.setItem(
      '@stella_state_v2',
      JSON.stringify({
        lang: 'pt',
        onboardingDone: false,
        profile: {},
        manifestations: [
          {
            id: 'm-imported',
            title: 'Cena importada',
            category: 'Peace',
            lang: 'pt',
            story: 'Uma história legível continua protegida.',
            affirmation: 'Eu escolho clareza.',
            anchorIdentity: ['valor inválido de backup'],
            anchorStep: { bad: true },
            anchorOpenedAt: new Date().toISOString(),
            personalizedWith: 'onde quer morar',
            sessions: [],
            evidence: [],
          },
        ],
        favoriteAffirmations: [],
        affirmationDates: [],
        savedVisions: [],
        visionPlays: [],
      })
    );
  });
  const revealUrl = new globalThis.URL('/revelacao/m-imported', URL).toString();
  await imported.goto(revealUrl, { waitUntil: 'networkidle2', timeout: 60000 });
  await imported.waitForFunction(
    `document.body.innerText.includes('Uma história legível continua protegida.')`,
    { timeout: 30000 }
  );
  if (importedErrors.length) throw new Error(`Reveal de backup corrompido falhou: ${importedErrors[0]}`);
  await imported.close();

  const missingReveal = await browser.newPage();
  const missingRevealErrors = [];
  missingReveal.on('pageerror', (error) => missingRevealErrors.push(String(error)));
  await missingReveal.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await missingReveal.evaluate(() => {
    localStorage.setItem(
      '@stella_state_v2',
      JSON.stringify({
        lang: 'pt',
        onboardingDone: false,
        profile: {},
        manifestations: [],
        favoriteAffirmations: [],
        affirmationDates: [],
        savedVisions: [],
        visionPlays: [],
      })
    );
  });
  const missingRevealUrl = new globalThis.URL('/revelacao/nao-existe', URL).toString();
  await missingReveal.goto(missingRevealUrl, { waitUntil: 'networkidle2', timeout: 60000 });
  await missingReveal.waitForSelector('[data-testid="missing-anchor-scene"]', {
    visible: true,
    timeout: 15000,
  });
  await waitAndClick(missingReveal, 'Voltar ao início', 15000);
  await missingReveal.waitForFunction(
    () => location.pathname === '/bem-vindo',
    { timeout: 15000, polling: 100 }
  );
  if (missingRevealErrors.length) {
    throw new Error(`Deep link de cena inexistente falhou: ${missingRevealErrors[0]}`);
  }
  await missingReveal.close();

  const duplicateTemplate = await browser.newPage();
  const duplicateTemplateErrors = [];
  duplicateTemplate.on('pageerror', (error) => duplicateTemplateErrors.push(String(error)));
  await duplicateTemplate.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await duplicateTemplate.evaluate(() => {
    localStorage.setItem(
      '@stella_state_v2',
      JSON.stringify({
        lang: 'pt',
        onboardingDone: true,
        profile: {},
        manifestations: [],
        favoriteAffirmations: [],
        affirmationDates: [],
        savedVisions: [],
        visionPlays: [],
      })
    );
  });
  const templateUrl = new globalThis.URL('/m?templateId=fy-1', URL).toString();
  await duplicateTemplate.goto(templateUrl, { waitUntil: 'networkidle2', timeout: 60000 });
  await waitForText(duplicateTemplate, 'Esta manifestação não está mais aqui.', 15000);
  const stateAtMissingTemplate = await duplicateTemplate.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('@stella_state_v2') || '{}');
    return {
      manifestations: Array.isArray(saved.manifestations) ? saved.manifestations.length : -1,
      leakedStartButton: !!document.querySelector('[data-testid="start-manifestation"]'),
    };
  });
  if (stateAtMissingTemplate.manifestations !== 0 || stateAtMissingTemplate.leakedStartButton) {
    throw new Error('Deep link legado materializou uma sugestao generica');
  }

  await waitAndClick(duplicateTemplate, 'Voltar', 15000);
  await duplicateTemplate.waitForSelector('[data-testid="celeste-mascot-home"]', {
    visible: true,
    timeout: 15000,
  });
  await duplicateTemplate.waitForFunction(
    () => location.pathname === '/' || location.pathname === '',
    { timeout: 15000, polling: 100 }
  );
  const legacyTemplateResult = await duplicateTemplate.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('@stella_state_v2') || '{}');
    const manifestationCards = [...document.querySelectorAll('[role="button"], button')].filter((element) =>
      /ainda não praticada hoje/i.test(element.getAttribute('aria-label') || '')
    ).length;
    return {
      manifestations: Array.isArray(saved.manifestations) ? saved.manifestations.length : -1,
      manifestationCards,
      leakedTemplateId: document.body.innerText.includes('fy-1'),
    };
  });
  if (
    legacyTemplateResult.manifestations !== 0 ||
    legacyTemplateResult.manifestationCards !== 0 ||
    legacyTemplateResult.leakedTemplateId
  ) {
    throw new Error(
      `Template legado vazou: ${JSON.stringify(legacyTemplateResult)}`
    );
  }
  if (duplicateTemplateErrors.length) {
    throw new Error(`Erro no bloqueio do template legado: ${duplicateTemplateErrors[0]}`);
  }
  await duplicateTemplate.close();

  if (dreamCloudSkipped) console.warn(providerBillingWarning(['transformar-sonho (Portao E2E)']));
  console.log(
    `✅ E2E COMPLETO PASSOU: onboarding + persistência + idempotência + links órfãos + app principal${
      dreamCloudSkipped ? ' (sonho na nuvem PULADO: cobranca do Gemini)' : ''
    }`
  );
  await browser.close();
}

// rodado direto (node scripts/e2e-prod.js) é o E2E; importado, só expõe o guarda das rotas pagas (portão da esteira)
module.exports = { paidRequestGuard };
if (require.main === module) main().catch(async (e) => {
  console.error('❌ E2E FALHOU:', String(e).slice(0, 400));
  try {
    if (global.__page) {
      const dump = await global.__page.evaluate(() =>
        document.body.innerText.replace(/\n+/g, ' | ').slice(0, 400)
      );
      console.log('TELA NO MOMENTO DO ERRO:', dump);
      await global.__page.screenshot({ path: path.join(SHOT_DIR, 'falha.png') });
    }
  } catch (_) {}
  process.exit(1);
});
