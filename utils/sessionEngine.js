// Motor da sessão diária (spec 6): recebe eventos de áudio e devolve comandos. Puro: nenhum timer e nenhum relógio
// próprio. O relógio é a posição da trilha (`bed_time`, a cada ~250 ms): o item seguinte começa quando a trilha passa
// do fim do item atual + a música dele (`gapMs`). Trilha pausada congela tudo; um salto da trilha (JS parado) anda um
// item por vez, porque o item novo espera a voz dele acabar.
//
// eventos:  start | voice_ended | voice_failed | bed_time { seconds } | bed_paused | bed_resumed | bed_lost | stop
//           (voice_ended/voice_failed podem trazer `index`: o fim atrasado de um item antigo é ignorado)
// comandos: play { index } | show_text { index, seconds } | pause_voice | resume_voice
//           | fade_out (só no `stop`: saiu antes do fim, não marca nada) | done (fim natural: marcar ouvida e check-in)
// bed_lost: a trilha parou sem a tela pedir e não voltou (no site: o Safari do iPhone pode fazer isso quando a voz
// começa). Não é pausa: a voz segue e o fim ou a falha dela já chama o item seguinte (a música entre os itens vira 0);
// na música entre dois itens, segue na hora. O primeiro `bed_time` depois disso mostra que a trilha voltou e as pausas
// voltam.
// phase: idle | voice (esperando o fim da voz) | rest (texto na tela e/ou música até `until`) | done | stopped

export function createEngine(items) {
  return { items: Array.isArray(items) ? items : [], index: -1, phase: 'idle', until: 0, bed: 0, paused: false, lost: false };
}

function advance(engine) {
  const index = engine.index + 1;
  if (index >= engine.items.length) return { engine: { ...engine, index, phase: 'done' }, commands: [{ type: 'done' }] };
  return { engine: { ...engine, index, phase: 'voice' }, commands: [{ type: 'play', index }] };
}

export function sessionEngineStep(engine, event) {
  const same = { engine, commands: [] };
  const { type, index, seconds } = event || {};
  if (engine.phase === 'done' || engine.phase === 'stopped') return same;
  const item = engine.items[engine.index];
  const current = engine.phase === 'voice' && (index === undefined || index === engine.index);

  switch (type) {
    case 'start':
      return engine.phase === 'idle' ? advance(engine) : same;
    case 'voice_ended':
      if (!current) return same;
      return engine.lost ? advance(engine) : { engine: { ...engine, phase: 'rest', until: engine.bed + item.gapMs / 1000 }, commands: [] };
    case 'voice_failed':
      // Uma falha nunca para a sessão: o texto fica na tela pelo tempo estimado e a música segue. Sem a trilha não
      // há relógio para esse tempo: segue como um fim de voz.
      if (!current) return same;
      return engine.lost
        ? advance(engine)
        : {
            engine: { ...engine, phase: 'rest', until: engine.bed + item.seconds + item.gapMs / 1000 },
            commands: [{ type: 'show_text', index: engine.index, seconds: item.seconds }],
          };
    case 'bed_time': {
      if (!Number.isFinite(seconds)) return same;
      const next = { ...engine, bed: seconds, lost: false };
      return !next.paused && next.phase === 'rest' && seconds >= next.until ? advance(next) : { engine: next, commands: [] };
    }
    case 'bed_paused':
      return engine.paused
        ? same
        : { engine: { ...engine, paused: true }, commands: engine.phase === 'voice' ? [{ type: 'pause_voice' }] : [] };
    case 'bed_resumed':
      return engine.paused
        ? { engine: { ...engine, paused: false }, commands: engine.phase === 'voice' ? [{ type: 'resume_voice' }] : [] }
        : same;
    case 'bed_lost': {
      if (engine.lost) return same;
      // na música entre dois itens não há voz cujo fim chame o seguinte: segue já
      const next = { ...engine, lost: true };
      return next.phase === 'rest' && !next.paused ? advance(next) : { engine: next, commands: [] };
    }
    case 'stop':
      return { engine: { ...engine, phase: 'stopped' }, commands: [{ type: 'fade_out' }] };
    default:
      return same;
  }
}
