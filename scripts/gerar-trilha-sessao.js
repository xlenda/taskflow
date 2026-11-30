// Gera as duas trilhas da sessao diaria (aurora em la, mare em re) so com o ffmpeg local (lavfi).
// Uso: node scripts/gerar-trilha-sessao.js [aurora|mare]   (sem argumento gera as duas)
const { spawnSync } = require('child_process');
const path = require('path');

const DUR = 540;
const OUT = path.join(__dirname, '..', 'assets', 'audio', 'trilha');
// [frequencia Hz, ganho]: camadas afinadas; esquerda e direita levemente dessintonizadas (coro lento)
const TRACKS = {
  aurora: { gain: 0.58, layers: [[110, 1], [220, 0.8], [277.18, 0.35], [329.63, 0.55], [440, 0.3], [659.25, 0.12]] },
  mare: { gain: 0.53, layers: [[73.42, 1], [146.83, 0.8], [220, 0.55], [293.66, 0.5], [369.99, 0.25], [440, 0.15]] },
};

function graph({ layers, gain }) {
  const parts = [];
  const side = (tag, det) => {
    const labels = layers.map(([f, g], i) => {
      const l = `${tag}${i}`;
      const rate = (0.17 + i * 0.043).toFixed(3); // vibrato lento, diferente por camada
      const swell = (0.1 + i * 0.037).toFixed(3); // respiracao lenta de volume
      parts.push(`sine=frequency=${(f * det).toFixed(3)}:sample_rate=44100:duration=${DUR},vibrato=f=${rate}:d=0.06,tremolo=f=${swell}:d=0.45,volume=${g}[${l}]`);
      return `[${l}]`;
    });
    parts.push(`${labels.join('')}amix=inputs=${layers.length}:normalize=0[${tag}]`);
  };
  side('L', 0.9985);
  side('R', 1.0015);
  // ruido rosa grave, bem baixo, filtrado
  parts.push(`anoisesrc=color=pink:sample_rate=44100:duration=${DUR}:seed=7,lowpass=f=500,highpass=f=60,volume=0.12,tremolo=f=0.1:d=0.4,asplit[nzl][nzr]`);
  parts.push('[L][nzl]amix=inputs=2:normalize=0[Lm]');
  parts.push('[R][nzr]amix=inputs=2:normalize=0[Rm]');
  parts.push('[Lm][Rm]join=inputs=2:channel_layout=stereo:map=0.0-FL|1.0-FR,'
    + 'aecho=0.8:0.75:900|1700|2900:0.45|0.35|0.25,lowpass=f=2200,highpass=f=40,'
    + `volume=${gain},afade=t=in:st=0:d=3,afade=t=out:st=${DUR - 12}:d=12,alimiter=limit=0.6:level=disabled[out]`);
  return parts.join(';');
}

for (const name of process.argv[2] ? [process.argv[2]] : Object.keys(TRACKS)) {
  const out = path.join(OUT, `${name}.mp3`);
  const args = ['-y', '-v', 'error', '-filter_complex', graph(TRACKS[name]), '-map', '[out]',
    '-t', String(DUR), '-ac', '2', '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '64k', out];
  console.log(`ffmpeg ${args.map((a) => (/[ |[]/.test(a) ? `"${a}"` : a)).join(' ')}\n`);
  const r = spawnSync('ffmpeg', args, { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status || 1);
}
