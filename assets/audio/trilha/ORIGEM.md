# Origem das trilhas da sessao

Obra gerada por este script (`scripts/gerar-trilha-sessao.js`), sintetizada do zero com o ffmpeg local (fontes lavfi: sine e anoisesrc).
Nenhuma amostra de terceiros, nenhum banco de sons, nenhuma API. Sem direitos de terceiros.

- Data: 30/11/2026
- ffmpeg: ffmpeg version N-125084-geb7f4b4e79-20260617 Copyright (c) 2000-2026 the FFmpeg developers
- aurora.mp3: camadas de senoides em la (110 Hz e harmonicos), vibrato lento, ruido rosa grave, eco longo
- mare.mp3: o mesmo molde em re (73,42 Hz e harmonicos)
- Saida: MP3 estereo 44,1 kHz, 64 kbps, 540 s, entrada de 3 s e saida suave de 12 s gravadas no arquivo
- Medido: aurora -26,1 LUFS, pico -16,5 dBFS; mare -26,0 LUFS, pico -12,4 dBFS

## Comando completo (regerar: `node scripts/gerar-trilha-sessao.js`)

aurora:

```
ffmpeg -y -v error -filter_complex "sine=frequency=109.835:sample_rate=44100:duration=540,vibrato=f=0.170:d=0.06,tremolo=f=0.100:d=0.45,volume=1[L0];sine=frequency=219.670:sample_rate=44100:duration=540,vibrato=f=0.213:d=0.06,tremolo=f=0.137:d=0.45,volume=0.8[L1];sine=frequency=276.764:sample_rate=44100:duration=540,vibrato=f=0.256:d=0.06,tremolo=f=0.174:d=0.45,volume=0.35[L2];sine=frequency=329.136:sample_rate=44100:duration=540,vibrato=f=0.299:d=0.06,tremolo=f=0.211:d=0.45,volume=0.55[L3];sine=frequency=439.340:sample_rate=44100:duration=540,vibrato=f=0.342:d=0.06,tremolo=f=0.248:d=0.45,volume=0.3[L4];sine=frequency=658.261:sample_rate=44100:duration=540,vibrato=f=0.385:d=0.06,tremolo=f=0.285:d=0.45,volume=0.12[L5];[L0][L1][L2][L3][L4][L5]amix=inputs=6:normalize=0[L];sine=frequency=110.165:sample_rate=44100:duration=540,vibrato=f=0.170:d=0.06,tremolo=f=0.100:d=0.45,volume=1[R0];sine=frequency=220.330:sample_rate=44100:duration=540,vibrato=f=0.213:d=0.06,tremolo=f=0.137:d=0.45,volume=0.8[R1];sine=frequency=277.596:sample_rate=44100:duration=540,vibrato=f=0.256:d=0.06,tremolo=f=0.174:d=0.45,volume=0.35[R2];sine=frequency=330.124:sample_rate=44100:duration=540,vibrato=f=0.299:d=0.06,tremolo=f=0.211:d=0.45,volume=0.55[R3];sine=frequency=440.660:sample_rate=44100:duration=540,vibrato=f=0.342:d=0.06,tremolo=f=0.248:d=0.45,volume=0.3[R4];sine=frequency=660.239:sample_rate=44100:duration=540,vibrato=f=0.385:d=0.06,tremolo=f=0.285:d=0.45,volume=0.12[R5];[R0][R1][R2][R3][R4][R5]amix=inputs=6:normalize=0[R];anoisesrc=color=pink:sample_rate=44100:duration=540:seed=7,lowpass=f=500,highpass=f=60,volume=0.12,tremolo=f=0.1:d=0.4,asplit[nzl][nzr];[L][nzl]amix=inputs=2:normalize=0[Lm];[R][nzr]amix=inputs=2:normalize=0[Rm];[Lm][Rm]join=inputs=2:channel_layout=stereo:map=0.0-FL|1.0-FR,aecho=0.8:0.75:900|1700|2900:0.45|0.35|0.25,lowpass=f=2200,highpass=f=40,volume=0.58,afade=t=in:st=0:d=3,afade=t=out:st=528:d=12,alimiter=limit=0.6:level=disabled[out]" -map "[out]" -t 540 -ac 2 -ar 44100 -c:a libmp3lame -b:a 64k C:\Projetos\TaskFlow\assets\audio\trilha\aurora.mp3
```

mare:

```
ffmpeg -y -v error -filter_complex "sine=frequency=73.310:sample_rate=44100:duration=540,vibrato=f=0.170:d=0.06,tremolo=f=0.100:d=0.45,volume=1[L0];sine=frequency=146.610:sample_rate=44100:duration=540,vibrato=f=0.213:d=0.06,tremolo=f=0.137:d=0.45,volume=0.8[L1];sine=frequency=219.670:sample_rate=44100:duration=540,vibrato=f=0.256:d=0.06,tremolo=f=0.174:d=0.45,volume=0.55[L2];sine=frequency=293.220:sample_rate=44100:duration=540,vibrato=f=0.299:d=0.06,tremolo=f=0.211:d=0.45,volume=0.5[L3];sine=frequency=369.435:sample_rate=44100:duration=540,vibrato=f=0.342:d=0.06,tremolo=f=0.248:d=0.45,volume=0.25[L4];sine=frequency=439.340:sample_rate=44100:duration=540,vibrato=f=0.385:d=0.06,tremolo=f=0.285:d=0.45,volume=0.15[L5];[L0][L1][L2][L3][L4][L5]amix=inputs=6:normalize=0[L];sine=frequency=73.530:sample_rate=44100:duration=540,vibrato=f=0.170:d=0.06,tremolo=f=0.100:d=0.45,volume=1[R0];sine=frequency=147.050:sample_rate=44100:duration=540,vibrato=f=0.213:d=0.06,tremolo=f=0.137:d=0.45,volume=0.8[R1];sine=frequency=220.330:sample_rate=44100:duration=540,vibrato=f=0.256:d=0.06,tremolo=f=0.174:d=0.45,volume=0.55[R2];sine=frequency=294.100:sample_rate=44100:duration=540,vibrato=f=0.299:d=0.06,tremolo=f=0.211:d=0.45,volume=0.5[R3];sine=frequency=370.545:sample_rate=44100:duration=540,vibrato=f=0.342:d=0.06,tremolo=f=0.248:d=0.45,volume=0.25[R4];sine=frequency=440.660:sample_rate=44100:duration=540,vibrato=f=0.385:d=0.06,tremolo=f=0.285:d=0.45,volume=0.15[R5];[R0][R1][R2][R3][R4][R5]amix=inputs=6:normalize=0[R];anoisesrc=color=pink:sample_rate=44100:duration=540:seed=7,lowpass=f=500,highpass=f=60,volume=0.12,tremolo=f=0.1:d=0.4,asplit[nzl][nzr];[L][nzl]amix=inputs=2:normalize=0[Lm];[R][nzr]amix=inputs=2:normalize=0[Rm];[Lm][Rm]join=inputs=2:channel_layout=stereo:map=0.0-FL|1.0-FR,aecho=0.8:0.75:900|1700|2900:0.45|0.35|0.25,lowpass=f=2200,highpass=f=40,volume=0.53,afade=t=in:st=0:d=3,afade=t=out:st=528:d=12,alimiter=limit=0.6:level=disabled[out]" -map "[out]" -t 540 -ac 2 -ar 44100 -c:a libmp3lame -b:a 64k C:\Projetos\TaskFlow\assets\audio\trilha\mare.mp3
```
