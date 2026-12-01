// Linha do tempo da sessão diária de 7 minutos (spec 5): a ordem dos itens, de onde vem cada voz e a mola que fecha
// os 420 s com música por baixo, sem silêncio longo. O tempo dos clipes gravados entra por `clipSeconds`
// ({ [clipId]: segundos } da voz e do idioma, lidos do manifesto); sem ele, estimado a 14 letras/s mais as pausas.
import { SESSION_LIBRARY, libraryClipId } from '../constants/sessionLibrary';
import { CHARS_PER_SECOND } from './captionProgress';
import { wakeSequenceOptionsForState } from './wakeSequence';
import { journeyForDay } from './weeklyJourney';

export const SESSION_TARGET_SECONDS = 420;
export const SESSION_RANGE_SECONDS = [405, 435];
export const GAP_RANGE_MS = [3000, 8000];
export const MAX_FILLERS = 3;
export const FILLER_THRESHOLD_SECONDS = 21;
export const REPEAT_RATE = 0.85;
export const BED_VOLUME = 0.28;

const AFTER_REPEAT_GAP_MS = 4000; // 4 s de música depois da repetição lenta de cada afirmação
// Onde os respiros entram, nesta ordem: depois da cena, depois da viagem, antes do fechamento.
const FILLER_SLOTS = [['anchor', 1], ['viagem', 1], ['fechamento', 0]];
const BREAK = /<break time="([\d.]+)s"\s*\/>/g;

/** Giro da biblioteca pelo número da sessão: a mesma abertura + viagem + encerramento só volta depois de 27. */
export function libraryPick(number) {
  const n = Math.max(0, Math.floor(Number(number)) || 0);
  const count = (segment) => SESSION_LIBRARY[segment].length;
  const a = count('abertura');
  return {
    abertura: n % a,
    viagem: (n + Math.floor(n / a)) % count('viagem'),
    encerramento: (n + Math.floor(n / (a * count('viagem')))) % count('encerramento'),
    respiro: n % count('respiro'),
    ponte_cena: n % count('ponte_cena'),
    ponte_afirmacoes: n % count('ponte_afirmacoes'),
    repita: n % count('repita'),
  };
}

// O texto vai sem a marcação de pausa (a voz do aparelho leria a marcação); a pausa conta no tempo estimado.
const spoken = (text) => text.replace(BREAK, ' ').replace(/\s+/g, ' ').trim();
function estimateSeconds(text) {
  let pauses = 0;
  text.replace(BREAK, (_, seconds) => {
    pauses += Number(seconds);
    return '';
  });
  return spoken(text).length / CHARS_PER_SECOND + pauses;
}

export const timelineSeconds = (items) =>
  (Array.isArray(items) ? items : []).reduce((total, item) => total + item.seconds + item.gapMs / 1000, 0);

/**
 * Itens na ordem em que tocam; [] sem Cena-Âncora.
 * -> [{ id, kind, source: 'library'|'personal'|'cached'|'journey', clipId?, text, lang, rate, gapMs, seconds }]
 * `gapMs` é a música depois do item, antes do seguinte.
 */
export function buildSessionTimeline({ state, lang, dailyTexts, number, dayISO, clipSeconds } = {}) {
  const anchor = state ? wakeSequenceOptionsForState(state, lang).find((option) => option.kind === 'anchor') : null;
  if (!anchor) return [];
  const L = lang === 'en' ? 'en' : 'pt';
  const texts = dailyTexts || {};
  const personalLang = texts.lang === 'en' || texts.lang === 'pt' ? texts.lang : L;
  const pick = libraryPick(number);
  const known = clipSeconds || {};
  const timed = (clipId, text) => (known[clipId] > 0 ? known[clipId] : estimateSeconds(text));

  const library = (segment, offset = 0) => {
    const index = (pick[segment] + offset) % SESSION_LIBRARY[segment].length;
    const clipId = libraryClipId(segment, index);
    const text = SESSION_LIBRARY[segment][index][L];
    return { kind: segment, source: 'library', clipId, text: spoken(text), lang: L, rate: 1, seconds: timed(clipId, text) };
  };
  const personal = (kind, value, rate = 1) => {
    const text = typeof value === 'string' ? value.trim() : '';
    return { kind, source: 'personal', text, lang: personalLang, rate, seconds: estimateSeconds(text) / rate };
  };
  const journey = journeyForDay(dayISO);
  const affirmations = Array.isArray(texts.affirmations) ? texts.affirmations : [];

  const items = [
    library('abertura'),
    personal('reconhecimento', texts.recognition),
    library('ponte_cena'),
    { kind: 'anchor', source: 'cached', text: anchor.text, lang: anchor.lang, rate: 1, seconds: estimateSeconds(anchor.text) },
    library('viagem'),
    library('ponte_afirmacoes'),
    ...affirmations.flatMap((text, i) => [
      personal('affirmation', text),
      library('repita', i),
      personal('affirmation_repeat', text, REPEAT_RATE),
    ]),
    ...(journey
      ? [{
          kind: 'journey',
          source: 'journey',
          clipId: journey.clipId,
          text: journey.day.line[L],
          lang: L,
          rate: 1,
          seconds: timed(journey.clipId, journey.day.line[L]),
        }]
      : []),
    personal('fechamento', texts.closing),
    library('encerramento'),
  ]
    .filter((item) => item.text)
    .map((item) => ({ ...item, gapMs: item.kind === 'affirmation_repeat' ? AFTER_REPEAT_GAP_MS : GAP_RANGE_MS[0] }));

  // A mola: faltando 21 s ou mais entra um respiro (até 3, nunca o mesmo clipe duas vezes na sessão); o resto é
  // dividido por igual entre as músicas, até 8 s.
  const fillerAt = (k) => {
    const [kind, offset] = FILLER_SLOTS[k];
    const found = items.findIndex((item) => item.kind === kind);
    return found < 0 ? items.length - 1 : found + offset;
  };
  const fillers = Math.min(MAX_FILLERS, SESSION_LIBRARY.respiro.length);
  let k = 0;
  for (; k < fillers && SESSION_TARGET_SECONDS - timelineSeconds(items) >= FILLER_THRESHOLD_SECONDS; k += 1) {
    items.splice(fillerAt(k), 0, { ...library('respiro', k), gapMs: GAP_RANGE_MS[0] });
  }
  let missingMs = (SESSION_TARGET_SECONDS - timelineSeconds(items)) * 1000;
  while (missingMs > 1) {
    const open = items.filter((item) => item.gapMs < GAP_RANGE_MS[1]);
    if (!open.length) break;
    const share = missingMs / open.length;
    for (const item of open) {
      const add = Math.min(share, GAP_RANGE_MS[1] - item.gapMs);
      item.gapMs += add;
      missingMs -= add;
    }
  }
  // Sem respiro novo na biblioteca (são 2): o tempo do respiro que faltou vira música, no lugar onde ele entraria.
  if (missingMs > 1 && k < MAX_FILLERS) items[fillerAt(k) - 1].gapMs += missingMs;
  return items.map((item, index) => ({ id: `${item.kind}:${index}`, ...item, gapMs: Math.round(item.gapMs) }));
}
