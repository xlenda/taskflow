// Motor da sessão diária (spec 6): recebe eventos de áudio e devolve comandos. Puro: nenhum timer e nenhum relógio
// próprio. O relógio é a posição da trilha (`bed_time`, a cada ~250 ms): o item seguinte começa quando a trilha passa
// do fim do item atual + a música dele (`gapMs`). Trilha pausada congela tudo; um salto da trilha (JS parado) anda um
// item por vez, porque o item novo espera a voz dele acabar.
//
// eventos:  start | voice_ended | voice_failed | bed_time { seconds } | bed_paused | bed_resumed | stop
//           (voice_ended/voice_failed podem trazer `index`: o fim atrasado de um item antigo é ignorado)
// comandos: play { index } | show_text { index, seconds } | pause_voice | resume_voice
//           | fade_out (só no `stop`: saiu antes do fim, não marca nada) | done (fim natural: marcar ouvida e check-in)
// phase: idle | voice (esperando o fim da voz) | rest (texto na tela e/ou música até `until`) | done | stopped

export function createEngine(items) {
  return { items: Array.isArray(items) ? items : [], index: -1, phase: 'idle', until: 0, bed: 0, paused: false };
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
      return current ? { engine: { ...engine, phase: 'rest', until: engine.bed + item.gapMs / 1000 }, commands: [] } : same;
    case 'voice_failed':
      // Uma falha nunca para a sessão: o texto fica na tela pelo tempo estimado e a música segue.
      return current
        ? {
            engine: { ...engine, phase: 'rest', until: engine.bed + item.seconds + item.gapMs / 1000 },
            commands: [{ type: 'show_text', index: engine.index, seconds: item.seconds }],
          }
        : same;
    case 'bed_time': {
      if (!Number.isFinite(seconds)) return same;
      const next = { ...engine, bed: seconds };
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
    case 'stop':
      return { engine: { ...engine, phase: 'stopped' }, commands: [{ type: 'fade_out' }] };
    default:
      return same;
  }
}
