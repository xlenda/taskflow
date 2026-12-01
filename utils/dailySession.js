// Sessão diária (spec 2026-11-30, seções 4 e 7). Tarefa 2: limites dos textos pessoais, validação e os modelos
// locais (sem consentimento de texto por IA, ou com a IA fora). Tarefa 5: a regra do dia (ouvir + responder).
// CommonJS de propósito: o servidor (api/gerar-cena.js, Tarefa 10) lê os mesmos limites.
const { CARE_SIGNALS } = require('../api/_celeste-prompts');

const DAILY_TEXT_LIMITS = Object.freeze({
  recognition: Object.freeze([180, 320]),
  affirmation: Object.freeze([60, 130]),
  closing: Object.freeze([90, 190]),
  checkin: 600,
});

const inRange = (text, [min, max]) => typeof text === 'string' && text.length >= min && text.length <= max;

function validDailyTexts(texts) {
  return Boolean(
    texts &&
      inRange(texts.recognition, DAILY_TEXT_LIMITS.recognition) &&
      Array.isArray(texts.affirmations) &&
      texts.affirmations.length === 3 &&
      texts.affirmations.every((text) => inRange(text, DAILY_TEXT_LIMITS.affirmation)) &&
      inRange(texts.closing, DAILY_TEXT_LIMITS.closing)
  );
}

const clean = (value, max) =>
  typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
const comparable = (text) =>
  String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const pick = (bank, index) => bank[((index % bank.length) + bank.length) % bank.length];

// Words that carry nothing of hers ("ontem", "really"); an adverb in -mente/-ly says little too. A capitalized word
// may be a name (another person's never comes back), so only lowercase words are quoted.
const STOP_WORDS = {
  pt: new Set(('ontem hoje amanha muito muita muitos muitas mais menos para pela pelo pelos pelas porque quando como onde ' +
    'estou estava esteve tenho tinha tive isso isto essa esse esta este aquilo coisa coisas tudo nada tambem sempre ' +
    'ainda depois antes fazer fazendo dele dela deles delas eles elas nosso nossa minha meus minhas sobre mesmo mesma ' +
    'entao assim agora acho achei sinto senti vezes pouco pouca foram seria sido sendo algo alguma algum cada todo toda ' +
    'todos todas outra outro outros outras quase dias semana').split(' ')),
  en: new Set(('yesterday today tomorrow really about because when that this these those with have just very much more ' +
    'some thing things were been would could should there their them they what which while even though also still ' +
    'after before felt feel into from your mine myself again maybe kind sort pretty quite than then only over well ' +
    'went being does doing done made make every other another almost days week').split(' ')),
};

function herWord(text, lang) {
  const words = text.match(/\p{L}+/gu) || [];
  if (words.length < 3) return '';
  const adverb = lang === 'en' ? /ly$/ : /mente$/;
  return words
    .filter((word) => word.length >= 4 && word.length <= 24 && word === word.toLocaleLowerCase())
    .filter((word) => !STOP_WORDS[lang].has(comparable(word)) && !adverb.test(word))
    .reduce((best, word) => (word.length > best.length ? word : best), '');
}

// pt and en written natively. {w} = one word of her check-in, {d} = her desire, in curly quotes.
const BANKS = {
  pt: {
    leads: [
      'Da sua resposta de ontem, uma palavra merece voltar: “{w}”.',
      'Ontem você trouxe a palavra “{w}”, e ela diz mais do que parece.',
      'Entre tudo o que você contou ontem, ficou uma palavra: “{w}”.',
      'Ontem, no meio da sua resposta, apareceu “{w}”.',
      'Uma palavra sua de ontem continua aqui com você: “{w}”.',
    ],
    firstLeads: [
      'Você chegou até aqui com um desejo dito com todas as letras, e isso já pede coragem.',
      'Começar é um passo inteiro: você parou, olhou para dentro e deu nome ao que quer.',
      'Dar nome ao que você deseja, como você fez, é coisa de quem leva a própria vida a sério.',
    ],
    // first session: nothing from a day before yet, so no "came back", no "answered"
    firstValues: [
      'Isso mostra cuidado consigo: você separou um tempo só seu para olhar para o que quer.',
      'Isso pede um esforço de verdade, daquele que quase ninguém vê e que mesmo assim conta.',
    ],
    shortLeads: [
      'Ontem você respondeu com as palavras que tinha, e isso conta.',
      'Ontem você voltou e respondeu do seu jeito, sem precisar caprichar.',
    ],
    values: [
      'Só de olhar para o próprio dia com essa honestidade, você mostrou cuidado consigo.',
      'Mesmo com o que pesou, você voltou, e voltar também é uma forma de coragem.',
      'Isso mostra um esforço de verdade, daquele que quase ninguém vê e que mesmo assim conta.',
      'Tem constância nisso: você aparece para si, dia após dia, sem precisar de plateia.',
      'Responder, ainda mais num dia cheio, é um gesto de respeito por quem você é.',
    ],
    desireLines: [
      'E você segue escolhendo “{d}”, no seu tempo.',
      'É assim que “{d}” continua vivo: em gestos como esse.',
      'O seu desejo, “{d}”, continua sendo seu, e você cuida dele com calma.',
      'Você continua do lado de “{d}”, sem pressa e sem cobrança.',
    ],
    plainDesireLines: [
      'E você segue cuidando do que deseja, no seu tempo, sem cobrança.',
      'O que você deseja continua sendo seu, e você cuida disso com calma.',
    ],
    affirmations: [
      'Eu me trato com a paciência que ofereço a quem amo, mesmo nos dias corridos.',
      'Eu reconheço o esforço que ninguém vê e dou a ele o valor que ele tem.',
      'Eu mereço cuidar do que desejo com calma, sem provar nada a ninguém.',
      'Eu posso dar um passo pequeno e me orgulhar dele por inteiro.',
      'Eu ocupo o meu lugar com tranquilidade, sem pedir desculpas por existir.',
      'Meu valor não depende do resultado de hoje; ele mora em quem eu sou.',
      'Eu escolho me olhar com gentileza, inclusive nos dias em que erro.',
      'Eu confio no que já atravessei e levo essa força para as escolhas de agora.',
      'Eu me permito descansar sem culpa, porque pausa também é cuidado.',
      'Eu celebro o que fiz hoje, mesmo que pareça pequeno aos olhos de fora.',
      'Minha voz importa, e eu me dou o direito de usá-la com calma e firmeza.',
      'Eu cuido de mim como cuido de quem amo: com atenção e sem cobrança.',
      'Eu acolho o que sinto sem me julgar e sigo no ritmo que consigo sustentar.',
      'Eu tenho valor do jeito que sou agora, sem precisar virar outra pessoa.',
      'Eu deixo ir o que não é meu para carregar e fico com o que me faz bem.',
      'Eu me escuto antes de responder ao mundo, e isso me devolve o centro.',
      'Eu dou crédito ao caminho que fiz até aqui, com os desvios e os recomeços.',
      'Eu protejo o meu tempo como quem protege algo precioso, porque ele é.',
    ],
    desireAffirmations: [
      'Eu cuido de “{d}” com calma, um gesto por vez, sem me cobrar perfeição.',
      'Eu me dou permissão para querer “{d}” sem culpa e sem pedir licença.',
      'Eu sigo do lado de “{d}” com paciência e respeito pelo meu tempo.',
    ],
    closingLeads: [
      'Você merece cuidar do que deseja com calma, sem provar nada. O gesto de hoje é simples.',
      'O seu valor não depende do que acontece hoje, e um gesto pequeno mostra isso.',
      'Você merece o carinho que oferece aos outros, e ele pode começar agora.',
      'Nada precisa ser grande para contar. Hoje, um gesto basta.',
      'Você já faz mais do que imagina. Para hoje, fica um convite pequeno.',
      'Cuidar de você é um direito, não um prêmio. Um gesto só, hoje.',
    ],
    gestures: [
      'Antes de dormir, diga em voz alta uma coisa que você fez bem hoje.',
      'Separe dez minutos só seus, sem tela, e repare como o corpo agradece.',
      'Escreva uma frase gentil sobre você e deixe onde possa ver amanhã cedo.',
    ],
    care: {
      recognition:
        'O que você contou ontem foi recebido com cuidado, sem pressa e sem julgamento. Você não precisa dar conta de tudo agora; estar aqui já é o bastante por hoje. Se o peso estiver grande, falar com alguém de confiança ou com um profissional pode ajudar.',
      affirmations: [
        'Eu posso ir devagar hoje e, ainda assim, me tratar com respeito.',
        'Eu mereço cuidado agora, do jeito que estou, sem precisar dar conta de tudo.',
        'Eu posso pedir ajuda e aceitar companhia quando o dia fica pesado demais.',
      ],
      closing:
        'Hoje, um gesto só: respire devagar três vezes e, se puder, mande uma mensagem para alguém de confiança.',
    },
  },
  en: {
    leads: [
      'One word from your answer yesterday deserves to come back: “{w}”.',
      'Yesterday you used the word “{w}”, and it says more than it seems.',
      'Out of everything you shared yesterday, one word stayed: “{w}”.',
      'Yesterday, right in the middle of your answer, there was “{w}”.',
      'A word of yours from yesterday is still here with you: “{w}”.',
    ],
    firstLeads: [
      'You came this far with a wish you were willing to name, and that already takes courage.',
      'Starting is a whole step: you stopped, looked inward, and gave a name to what you want.',
      'Naming what you want, the way you just did, means you take your own life seriously.',
    ],
    firstValues: [
      'That shows care for yourself: you set aside time of your own to look at what you want.',
      'That takes real effort, the kind almost nobody sees and that counts all the same.',
    ],
    shortLeads: [
      'Yesterday you answered with the words you had, and that counts.',
      'Yesterday you came back and answered in your own way, no polish needed.',
    ],
    values: [
      'Just looking at your own day that honestly is a way of taking care of yourself.',
      'Even with what weighed on you, you came back, and coming back is its own kind of courage.',
      'That is real effort, the kind almost nobody sees and that counts all the same.',
      'There is steadiness in it: you keep showing up for yourself, no audience required.',
      'Answering, especially on a full day, is a quiet act of respect for who you are.',
    ],
    desireLines: [
      'And you keep choosing “{d}”, at your own pace.',
      'This is how “{d}” stays alive: in moments like this one.',
      'Your wish, “{d}”, is still yours, and you are tending it calmly.',
      'You are still on the side of “{d}”, with no rush and no pressure.',
    ],
    plainDesireLines: [
      'And you keep tending what you want, at your own pace, with no pressure.',
      'What you want is still yours, and you are looking after it calmly.',
    ],
    affirmations: [
      'I treat myself with the patience I offer the people I love, even on busy days.',
      'I notice the effort nobody else sees, and I give it the credit it deserves.',
      'I deserve to tend what I want calmly, with nothing to prove to anyone.',
      'I can take one small step and be fully proud of it.',
      'I take up my space with ease, without apologizing for being here.',
      'My worth does not hang on how today turns out; it lives in who I am.',
      'I choose to look at myself kindly, including on the days I get things wrong.',
      'I trust what I have already come through and bring that strength to my choices now.',
      'I let myself rest without guilt, because a pause is also a form of care.',
      'I celebrate what I did today, even if it looks small from the outside.',
      'My voice matters, and I give myself the right to use it calmly and firmly.',
      'I look after myself the way I look after the people I love: closely and gently.',
      'I welcome what I feel without judging it and move at a pace I can sustain.',
      'I am worth care exactly as I am now, without having to become someone else.',
      'I set down what is not mine to carry and keep what does me good.',
      'I listen to myself before I answer the world, and it brings me back to center.',
      'I give credit to the road that brought me here, detours and fresh starts included.',
      'I protect my time like something precious, because that is exactly what it is.',
    ],
    desireAffirmations: [
      'I tend “{d}” calmly, one gesture at a time, without demanding perfection of myself.',
      'I give myself permission to want “{d}” without guilt or apology.',
      'I stay on the side of “{d}” with patience and respect for my own timing.',
    ],
    closingLeads: [
      'You deserve to tend what you want calmly, with nothing to prove. Today’s gesture is simple.',
      'Your worth does not depend on how today goes, and one small gesture can show it.',
      'You deserve the warmth you give everyone else, and it can start right now.',
      'Nothing has to be big to count. Today, one gesture is enough.',
      'You already do more than you think. For today, just one small invitation.',
      'Caring for yourself is a right, not a reward. One gesture, today.',
    ],
    gestures: [
      'Before bed, say out loud one thing you did well today.',
      'Take ten minutes that are only yours, no screen, and notice how your body thanks you.',
      'Write one kind sentence about yourself and leave it somewhere you can see it in the morning.',
    ],
    care: {
      recognition:
        'What you shared yesterday was received with care, with no rush and no judgment. You do not have to handle everything right now; being here is enough for today. If the weight feels heavy, talking to someone you trust or to a professional can help.',
      affirmations: [
        'I can go slowly today and still treat myself with care and respect.',
        'I deserve care right now, just as I am, without having to handle everything.',
        'I can ask for help and accept company when the day feels heavy.',
      ],
      closing:
        'Today, just one gesture: breathe slowly three times and, if you can, send a message to someone you trust.',
    },
  },
};

const fill = (template, values) => template.replace(/\{(\w)\}/g, (_, key) => values[key] || '');
const join = (...parts) => parts.filter(Boolean).join(' ');

// The fixed welcome text (spec 4, "Cuidado"): no encouragement, no advice. The server returns it too (care: true).
function careDailyTexts(lang) {
  const locale = lang === 'en' ? 'en' : 'pt';
  const { care } = BANKS[locale];
  return { ...care, affirmations: [...care.affirmations], lang: locale, source: 'local', care: true };
}

// The three personal texts of a session without the AI: deterministic by `number` (same session, same texts), from
// her desire, her check-in word and the week's micro-action. Same contract as the AI (DAILY_TEXT_LIMITS).
function localDailyTexts({ desire, lang, checkinText, journeyAction, usedAffirmations, number } = {}) {
  const locale = lang === 'en' ? 'en' : 'pt';
  const bank = BANKS[locale];
  const n = Number.isFinite(number) ? Math.abs(Math.floor(number)) : 1;
  const checkin = clean(checkinText, DAILY_TEXT_LIMITS.checkin);
  // a risk signal in either language, whatever the app language (she may answer in the other one), as on the server
  if (checkin && (CARE_SIGNALS.pt.test(checkin) || CARE_SIGNALS.en.test(checkin))) return careDailyTexts(locale);
  const [recognitionMin, recognitionMax] = DAILY_TEXT_LIMITS.recognition;
  const ownDesire = clean(desire, 240).replace(/[.!?;,:\s]+$/, '');
  const word = checkin ? herWord(checkin, locale) : '';
  const lead = word
    ? fill(pick(bank.leads, n), { w: word })
    : pick(checkin ? bank.shortLeads : bank.firstLeads, n);
  const values = checkin ? bank.values : bank.firstValues;
  const value = pick(values, n + Math.floor(n / values.length));
  let recognition = join(lead, value, ownDesire ? fill(pick(bank.desireLines, n + 1), { d: ownDesire }) : '');
  if (!ownDesire || recognition.length > recognitionMax) recognition = join(lead, value, pick(bank.plainDesireLines, n));
  if (recognition.length < recognitionMin) recognition = join(recognition, pick(values, n + 1));

  const used = new Set((Array.isArray(usedAffirmations) ? usedAffirmations : []).map(comparable));
  const [affirmationMin, affirmationMax] = DAILY_TEXT_LIMITS.affirmation;
  const start = n * 3;
  const candidates = [
    pick(bank.affirmations, start),
    ownDesire ? fill(pick(bank.desireAffirmations, n), { d: ownDesire }) : '',
    ...bank.affirmations.map((_, offset) => pick(bank.affirmations, start + 1 + offset)),
  ];
  const affirmations = [];
  for (const text of candidates) {
    if (affirmations.length === 3) break;
    if (text.length < affirmationMin || text.length > affirmationMax) continue;
    const key = comparable(text);
    if (used.has(key) || affirmations.some((item) => comparable(item) === key)) continue;
    affirmations.push(text);
  }

  // one gesture: the week's micro-action when it fits, else a small gesture of the bank; the first lead (in turn)
  // that brings the closing inside its limits
  const [closingMin, closingMax] = DAILY_TEXT_LIMITS.closing;
  const action = clean(journeyAction && typeof journeyAction === 'object' ? journeyAction[locale] : journeyAction, 120);
  const gesture = action || pick(bank.gestures, n);
  const leads = bank.closingLeads.map((_, offset) => pick(bank.closingLeads, n + offset));
  const closing =
    leads.map((item) => join(item, gesture)).find((text) => text.length >= closingMin && text.length <= closingMax) ||
    join(leads[0], pick(bank.gestures, n));

  return { recognition, affirmations, closing, lang: locale, source: 'local', care: false };
}

// ---------- Regra do dia (spec 4) ----------
// O dia só conta quando ela OUVE e RESPONDE. O dia contado é o dia em que ouviu (o dia local congelado ao abrir a
// sessão, que a tela passa), uma vez só; sem resposta não há sessão nova. Quem vem da 1.0.2 nasce na sessão 1 (o
// `guidedSession.lastDoneOn` antigo não entra aqui): o dia já contado não conta de novo porque applyGuidedSessionDone
// só acrescenta o dia que ainda não está em `sessions`.
const DAILY_CHECKINS_KEPT = 30;
const DAY_MS = 86400000;

// 'AAAA-MM-DD' de um dia que existe -> ms UTC; qualquer outra coisa -> null.
function dayValue(dayISO) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dayISO));
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toISOString().slice(0, 10) === dayISO ? date.getTime() : null;
}
const isDay = (dayISO) => dayValue(dayISO) !== null;

function nextDayISO(dayISO) {
  const time = dayValue(dayISO);
  return time === null ? null : new Date(time + DAY_MS).toISOString().slice(0, 10);
}

const isTexts = (texts) =>
  Boolean(texts) &&
  typeof texts.recognition === 'string' &&
  Array.isArray(texts.affirmations) &&
  texts.affirmations.every((text) => typeof text === 'string') &&
  typeof texts.closing === 'string';
const checkinOf = (day, number, text, via) => ({
  day,
  number,
  text: clean(text, DAILY_TEXT_LIMITS.checkin),
  via: via === 'voice' ? 'voice' : 'text',
});

// O que vem do armazenamento: a forma válida ou null (o app cria a sessão 1). Resposta sem ter ouvido e próxima sem
// resposta são descartadas; a próxima fica sempre no dia seguinte ao ouvir.
function normalizeDailySession(value) {
  if (!value || !Number.isInteger(value.number) || value.number < 1 || !isTexts(value.texts)) return null;
  const heardOn = isDay(value.heardOn) ? value.heardOn : null;
  const answeredOn = heardOn && isDay(value.answeredOn) ? value.answeredOn : null;
  const next = value.next;
  return {
    number: value.number,
    texts: value.texts,
    heardOn,
    answeredOn,
    next:
      answeredOn && next && next.number === value.number + 1 && isTexts(next.texts)
        ? { number: next.number, texts: next.texts, availableOn: nextDayISO(heardOn) }
        : null,
    checkins: (Array.isArray(value.checkins) ? value.checkins : [])
      .filter((c) => c && isDay(c.day) && Number.isInteger(c.number) && typeof c.text === 'string')
      .map((c) => checkinOf(c.day, c.number, c.text, c.via))
      .slice(-DAILY_CHECKINS_KEPT),
  };
}

function createDailySession(texts) {
  return { number: 1, texts, heardOn: null, answeredOn: null, next: null, checkins: [] };
}

// Ouviu até o fim: grava só a 1ª vez. `number` (o da sessão aberta) impede que o fim de uma sessão reouvida marque a
// seguinte quando a virada da meia-noite troca a sessão no meio. `heardTexts` (os textos que tocaram) ficam como os
// textos da sessão: a IA pode ter respondido enquanto ela ouvia o texto do aparelho, e o relatório e o histórico dizem
// o que ela ouviu. Sem sessão guardada (a 1ª, ouvida antes de nascer), ela nasce aqui com esses textos: sem isso o
// check-in seria recusado em silêncio.
function markHeard(ds, dayISO, number, heardTexts) {
  const heard = isTexts(heardTexts) ? heardTexts : null;
  const base = ds || (heard && (number === undefined || number === 1) ? createDailySession(heard) : null);
  if (!base || base.heardOn || !isDay(dayISO) || (number !== undefined && number !== base.number)) return ds;
  if (!heard) return { ...base, heardOn: dayISO };
  const used = heard.used || base.texts.used;
  return { ...base, heardOn: dayISO, texts: used ? { ...heard, used } : heard };
}

// Os textos da sessão `number` onde ela estiver: a 1ª que nasce, a atual ainda não ouvida, ou a seguinte depois da
// resposta. Qualquer outro caso (ela ouviu no meio do pedido) devolve o mesmo objeto.
function placeSessionTexts(ds, number, texts) {
  if (!ds) return number === 1 ? createDailySession(texts) : ds;
  if (number === ds.number && !ds.heardOn) return { ...ds, texts };
  if (number === ds.number + 1 && ds.answeredOn) return attachNext(ds, texts);
  return ds;
}

// -> { ds, countedDay }: countedDay é o dia em que ouviu; null sem ter ouvido, já respondida ou com menos de 2 letras.
function answerCheckin(ds, { day, text, via } = {}) {
  const checkin = checkinOf(day, ds && ds.number, text, via);
  if (!ds || !ds.heardOn || ds.answeredOn || !isDay(day) || (checkin.text.match(/\p{L}/gu) || []).length < 2) {
    return { ds, countedDay: null };
  }
  return {
    ds: { ...ds, answeredOn: day, checkins: [...(ds.checkins || []), checkin].slice(-DAILY_CHECKINS_KEPT) },
    countedDay: ds.heardOn,
  };
}

// Só depois da resposta. Chamar de novo troca os textos (a IA chegou depois do modelo local).
function attachNext(ds, texts) {
  if (!ds || !ds.heardOn || !ds.answeredOn) return ds;
  return { ...ds, next: { number: ds.number + 1, texts, availableOn: nextDayISO(ds.heardOn) } };
}

// A próxima vira a atual quando chega o dia dela; senão devolve o mesmo objeto.
function rollover(ds, todayISO) {
  if (!ds || !ds.answeredOn || !ds.next || !isDay(todayISO) || todayISO < ds.next.availableOn) return ds;
  return { number: ds.next.number, texts: ds.next.texts, heardOn: null, answeredOn: null, next: null, checkins: ds.checkins };
}

// 'listen' | 'answer' | 'tomorrow'. Com a próxima já disponível diz 'listen': o app faz o rollover antes de tocar.
function sessionCardState(ds, todayISO) {
  if (!ds || !ds.heardOn) return 'listen';
  if (!ds.answeredOn) return 'answer';
  return ds.next && isDay(todayISO) && todayISO >= ds.next.availableOn ? 'listen' : 'tomorrow';
}

module.exports = {
  DAILY_CHECKINS_KEPT,
  DAILY_TEXT_LIMITS,
  answerCheckin,
  attachNext,
  careDailyTexts,
  createDailySession,
  localDailyTexts,
  markHeard,
  nextDayISO,
  normalizeDailySession,
  placeSessionTexts,
  rollover,
  sessionCardState,
  validDailyTexts,
};
