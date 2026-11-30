// Sessão diária: existe sessão para tocar? E o registro do dia (ouvir + responder) na manifestação âncora.
// O roteiro e o tempo ficam em utils/sessionTimeline.js; a regra do dia, em utils/dailySession.js.
import { answerCheckin } from './dailySession';
import { bridgeDoneOn, normalizeLivingMirror } from './livingMirror';
import { anchorManifestationForState } from './personalJourney';
import { wakeSequenceOptionsForState } from './wakeSequence';
import { daysSinceEpoch, journeyForDay } from './weeklyJourney';

/** Existe sessão para tocar? A mesma regra da linha do tempo (Cena-Âncora), sem montar os itens. */
export const hasGuidedSession = (state, lang) =>
  !!state && wakeSequenceOptionsForState(state, lang).some((option) => option.kind === 'anchor');

/**
 * Registro do dia numa transformação só, na manifestação âncora: marca a prática (como logSession), a ponte com a
 * micro-ação do dia (formato de toggleBridgeCompletion; uma por dia) e a nota (formato de addEvidence).
 * Sem âncora ou com dia inválido devolve o mesmo state.
 */
export function applyGuidedSessionDone(state, { day, note, bridge, now } = {}) {
  if (daysSinceEpoch(day) === null) return state;
  const anchor = anchorManifestationForState(state);
  if (!anchor) return state;
  const journey = journeyForDay(day);
  const step =
    bridge === true && journey && !bridgeDoneOn(anchor, day) ? journey.day.action[state.lang === 'en' ? 'en' : 'pt'] : '';
  const body = String(note || '').trim().slice(0, 280);

  const manifestations = state.manifestations.map((m) => {
    if (m !== anchor) return m;
    const sessions = m.sessions.includes(day) ? m.sessions : [...m.sessions, day];
    const next = { ...m, sessions };
    if (!m.completedAt && sessions.length >= m.goalDays) next.completedAt = day;
    if (step) {
      const mirror = normalizeLivingMirror(m.livingMirror);
      next.livingMirror = {
        ...mirror,
        bridgeCompletions: [
          { id: `bridge-${m.id}-${mirror.chapter}-${day}`, date: day, step, chapter: mirror.chapter, completedAt: now },
          ...mirror.bridgeCompletions,
        ].slice(0, 90),
      };
    }
    if (body) {
      next.evidence = [
        { id: `e-${Date.parse(now)}`, text: body, createdAt: now },
        ...(Array.isArray(m.evidence) ? m.evidence : []),
      ];
    }
    return next;
  });
  return { ...state, manifestations, guidedSession: { ...state.guidedSession, lastDoneOn: day } };
}

/**
 * A resposta do check-in numa transformação só: guarda a resposta e conta o dia em que ela OUVIU (`countedDay`),
 * nunca o dia da resposta. Sem ter ouvido, já respondida ou com menos de 2 letras devolve o mesmo state.
 */
export function applySessionCheckin(state, { day, text, via, now } = {}) {
  const { ds, countedDay } = answerCheckin(state && state.dailySession, { day, text, via });
  if (!countedDay) return state;
  return applyGuidedSessionDone({ ...state, dailySession: ds }, { day: countedDay, now });
}
