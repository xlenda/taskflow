import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform } from 'react-native';
import { Asset } from 'expo-asset';
import { File, Paths } from 'expo-file-system';
import {
  createAudioPlayer,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
} from 'expo-audio';
import * as Speech from 'expo-speech';

import { SESSION_TRACKS, SESSION_TRACK_SECONDS } from '../constants/sessionMusic';
import {
  audioKindOf,
  clearNarrationAudioMemoryCache,
  normalizeNarrationText,
  requestNarrationAudio,
  splitNarrationText,
} from '../services/generateNarrationAudio';
import { CHARS_PER_SECOND, letterTimesFromWav, lettersSpoken } from '../utils/captionProgress';
import { BED_VOLUME } from '../utils/sessionTimeline';

const NarrationCtx = createContext(null);
let nativeFileSequence = 0;
let playbackSequence = 0;
let narrationAudioModePromise = null;
const WEB_PLAY_START_TIMEOUT_MS = 1800;
// App only: what the Celeste voice could not say (the server refused the request, the network failed, the spend
// guard said no, the file would not play) the device voice reads, never silently: `voice` turns 'device' and the
// global player says so. The website keeps its "read the text" notices; a stop, an invalid text and a narrator
// sample never fall back.
const DEVICE_VOICE_RATE = 0.9;
// An engine that never reports a start (nor an error) would leave the player "loading" forever: past this, the
// narration ends as device_voice_failed and the screen offers the text.
const DEVICE_VOICE_START_TIMEOUT_MS = 8000;
const NO_DEVICE_VOICE = new Set(['audio_cancelled', 'text_invalid']);

const NARRATION_AUDIO_MODE = Object.freeze({
  playsInSilentMode: true,
  allowsRecording: false,
  interruptionMode: 'doNotMix',
  shouldPlayInBackground: false,
  shouldRouteThroughEarpiece: false,
});

// Daily session (spec 6): a 540 s music bed in a player of its own is the session's clock and keeps the audio session
// alive with the screen locked. Only the bed turns background playback on; freeing it gives NARRATION_AUDIO_MODE back,
// so the rest of the narration never plays in the background.
const SESSION_AUDIO_MODE = Object.freeze({ ...NARRATION_AUDIO_MODE, shouldPlayInBackground: true });
// Nothing personal on the lock screen (no text, no scene photo; the privacy page promises nothing there): the title
// Celeste and play/pause only (no seek, no scrubbing the session's clock).
const LOCK_SCREEN_METADATA = Object.freeze({ title: 'Celeste' });
const LOCK_SCREEN_OPTIONS = Object.freeze({ showSeekForward: false, showSeekBackward: false, isLiveStream: true });
const IDLE_SESSION_BED = Object.freeze({ active: false, playing: false, seconds: 0 });

export const NARRATION_PLAYBACK_RATES = Object.freeze([0.75, 1, 1.25, 1.5]);

// The native audio mode last asked for wins: inside the session it is SESSION_AUDIO_MODE and a narration starting then
// reuses it instead of switching background playback off. The native call goes out now (the executor runs at once),
// before a play() that follows in the same tap.
function setNativeAudioMode(mode, setMode = setAudioModeAsync) {
  const promise = new Promise((resolve) => resolve(setMode(mode)))
    .then(() => true)
    .catch(() => {
      // A later playback can retry a transient native audio-session failure.
      if (narrationAudioModePromise === promise) narrationAudioModePromise = null;
      return false;
    });
  narrationAudioModePromise = promise;
  return promise;
}

function configureNarrationAudioMode(
  setMode = setAudioModeAsync,
  platform = Platform.OS
) {
  if (platform === 'web') return Promise.resolve(true);
  return narrationAudioModePromise || setNativeAudioMode(NARRATION_AUDIO_MODE, setMode);
}

function supportedPlaybackRate(value) {
  const requested = Number(value);
  return NARRATION_PLAYBACK_RATES.includes(requested) ? requested : 1;
}

// A rate for one playback only (the session's slow repeat, 0.85); null = the speed she chose.
function playbackRateOverride(value) {
  const rate = Number(value);
  return Number.isFinite(rate) && rate >= 0.5 && rate <= 2 ? rate : null;
}

const sequenceRate = (sequence, chosen) => (sequence && sequence.rate) || chosen;

function aggregatePlaybackMetrics(chunkProgress, localTime, localDuration) {
  const totalWeight = Math.max(0, Number(chunkProgress.totalWeight) || 0);
  const completedWeight = Math.max(0, Number(chunkProgress.completedWeight) || 0);
  const currentWeight = Math.max(0, Number(chunkProgress.currentWeight) || 0);
  const safeLocalTime = Math.max(0, Number(localTime) || 0);
  const safeLocalDuration = Math.max(0, Number(localDuration) || 0);
  const localRatio = safeLocalDuration
    ? Math.max(0, Math.min(1, safeLocalTime / safeLocalDuration))
    : 0;
  // With the time of each letter (sent by the server with the Celeste voice), the letters she has actually said, a hair
  // short of the whole chunk: the last word starts 0.3-0.8 s before the audio ends, and only the end (finishSequence)
  // takes the narration to 1. Audio cached before the times is proportional to the chunk's time, as before.
  const current = chunkProgress.letters
    ? Math.min(
        lettersSpoken({ letters: chunkProgress.letters, text: chunkProgress.text, seconds: safeLocalTime }),
        currentWeight - 0.01
      )
    : currentWeight * localRatio;
  const progress = totalWeight
    ? Math.max(0, Math.min(1, (completedWeight + current) / totalWeight))
    : 0;
  const totalDuration = safeLocalDuration && currentWeight
    ? (safeLocalDuration * totalWeight) / currentWeight
    : 0;

  return {
    progress,
    elapsedTime: totalDuration * progress,
    totalDuration,
  };
}

function errorCode(error) {
  return error && typeof error.code === 'string' ? error.code : 'audio_unavailable';
}

function narrationError(code) {
  return Object.assign(new Error(code), { code });
}

function webPlaybackFailure(error) {
  const blocked = error && error.name === 'NotAllowedError';
  return {
    ok: false,
    error: blocked ? 'audio_autoplay_blocked' : 'audio_playback_failed',
    recoverable: blocked,
  };
}

function attemptWebPlayback(audio, timeoutMs = WEB_PLAY_START_TIMEOUT_MS) {
  let started;
  try {
    started = audio.play();
  } catch (error) {
    return Promise.resolve(webPlaybackFailure(error));
  }

  if (!started || typeof started.then !== 'function') {
    return Promise.resolve(
      audio.paused === false
        ? { ok: true, error: null, recoverable: false }
        : { ok: false, error: 'audio_playback_start_timeout', recoverable: true }
    );
  }

  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(result);
    };

    timer = setTimeout(
      () =>
        finish({
          ok: false,
          error: 'audio_playback_start_timeout',
          recoverable: true,
        }),
      Math.max(1, Number(timeoutMs) || WEB_PLAY_START_TIMEOUT_MS)
    );

    Promise.resolve(started).then(
      () => finish({ ok: true, error: null, recoverable: false }),
      (error) => finish(webPlaybackFailure(error))
    );
  });
}

function nextPlaybackId() {
  playbackSequence += 1;
  return `celeste-narration-${Date.now()}-${playbackSequence}`;
}

function selectedPlaybackId(value) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 160) : nextPlaybackId();
}

function silentWaveBytes() {
  const sampleCount = 480;
  const bytes = new Uint8Array(44 + sampleCount * 2);
  const view = new DataView(bytes.buffer);
  const ascii = (offset, value) => {
    for (let index = 0; index < value.length; index += 1) {
      view.setUint8(offset + index, value.charCodeAt(index));
    }
  };
  ascii(0, 'RIFF');
  view.setUint32(4, bytes.length - 8, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 24000, true);
  view.setUint32(28, 48000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, 'data');
  view.setUint32(40, sampleCount * 2, true);
  return bytes;
}

const WEB_UNLOCK_WAVE = silentWaveBytes();

function temporaryAudioSource(bytes) {
  // the session clips ship as MP3; the Celeste voice and the samples are WAV
  const mp3 = audioKindOf(bytes) === 'mp3';
  if (Platform.OS === 'web') {
    if (
      typeof Blob === 'undefined' ||
      typeof URL === 'undefined' ||
      typeof URL.createObjectURL !== 'function'
    ) {
      throw narrationError('audio_blob_unavailable');
    }
    const url = URL.createObjectURL(new Blob([bytes], { type: mp3 ? 'audio/mpeg' : 'audio/wav' }));
    return {
      uri: url,
      dispose: () => {
        try {
          URL.revokeObjectURL(url);
        } catch (_error) {}
      },
    };
  }

  nativeFileSequence += 1;
  const file = new File(
    Paths.cache,
    `celeste-narration-${Date.now()}-${nativeFileSequence}.${mp3 ? 'mp3' : 'wav'}`
  );
  file.create({ overwrite: true, intermediates: true });
  file.write(bytes);
  return {
    uri: file.uri,
    dispose: () => {
      try {
        if (file.exists) file.delete();
      } catch (_error) {}
    },
  };
}

export function NarrationProvider({ children }) {
  const player = useAudioPlayer(null, { updateInterval: 200 });
  const status = useAudioPlayerStatus(player);
  const [phase, setPhase] = useState('idle');
  const [error, setError] = useState(null);
  const [activeNarratorId, setActiveNarratorId] = useState(null);
  const [activePlaybackId, setActivePlaybackId] = useState(null);
  const [lastCompletedPlaybackId, setLastCompletedPlaybackId] = useState(null);
  const [playbackRate, setPlaybackRateState] = useState(1);
  const [webProgress, setWebProgress] = useState({ currentTime: 0, duration: 0 });
  // which voice the active narration uses ('cloud' | 'device'), and the device voice's clock (no audio file to time)
  const [voice, setVoice] = useState(null);
  const [deviceClock, setDeviceClock] = useState({ currentTime: 0, duration: 0 });
  // the audio position read on the frame the voice reached a new word (only with the letters' times)
  const [wordClock, setWordClock] = useState(null);
  const [chunkProgress, setChunkProgress] = useState({
    index: 0,
    count: 0,
    completedWeight: 0,
    currentWeight: 0,
    totalWeight: 0,
  });
  const sourceRef = useRef(null);
  const unlockSourceRef = useRef(null);
  const webAudioRef = useRef(null);
  const webUnlockingRef = useRef(false);
  const webUnlockPromiseRef = useRef(null);
  const webEndedHandlerRef = useRef(null);
  const webFailureHandlerRef = useRef(null);
  const sequenceRef = useRef(null);
  const requestRef = useRef(null);
  const prepareRequestRef = useRef(null);
  const prepareEpochRef = useRef(0);
  const requestEpochRef = useRef(0);
  const playbackRateRef = useRef(1);
  const mountedRef = useRef(true);
  const deviceSpeechRef = useRef(null); // the device utterance speaking now
  const statusRef = useRef(status); // the latest player status, for the per-frame clock
  statusRef.current = status;
  // the daily session's music bed: { media (native player | web <audio>), subscription, offset, raw, playing, fade }
  const bedRef = useRef(null);
  const [sessionBed, setSessionBed] = useState(IDLE_SESSION_BED);

  const ensureWebAudio = useCallback(() => {
    if (Platform.OS !== 'web' || typeof Audio === 'undefined') return null;
    if (!webAudioRef.current) {
      const audio = new Audio();
      audio.preload = 'auto';
      audio.playsInline = true;
      audio.playbackRate = playbackRateRef.current;
      if ('preservesPitch' in audio) audio.preservesPitch = true;
      audio.onplaying = () => {
        if (!mountedRef.current || webUnlockingRef.current || !sourceRef.current) return;
        setPhase('playing');
      };
      audio.onwaiting = () => {
        if (!mountedRef.current || webUnlockingRef.current || !sourceRef.current) return;
        setPhase('loading');
      };
      audio.ontimeupdate = () => {
        if (!mountedRef.current || webUnlockingRef.current || !sourceRef.current) return;
        setWebProgress({
          currentTime: Number(audio.currentTime) || 0,
          duration: Number(audio.duration) || 0,
        });
      };
      audio.ondurationchange = audio.ontimeupdate;
      audio.onended = () => {
        if (webUnlockingRef.current || !sourceRef.current) return;
        if (webEndedHandlerRef.current) webEndedHandlerRef.current();
      };
      audio.onerror = () => {
        if (webUnlockingRef.current || !sourceRef.current) return;
        if (webFailureHandlerRef.current) {
          webFailureHandlerRef.current('audio_playback_failed');
        }
      };
      webAudioRef.current = audio;
    }
    return webAudioRef.current;
  }, []);

  const releaseUnlockSource = useCallback(() => {
    const source = unlockSourceRef.current;
    unlockSourceRef.current = null;
    webUnlockPromiseRef.current = null;
    if (source) source.dispose();
  }, []);

  const releaseSource = useCallback(() => {
    const source = sourceRef.current;
    sourceRef.current = null;
    if (Platform.OS === 'web') {
      const audio = webAudioRef.current;
      if (audio) {
        try {
          audio.pause();
          audio.loop = false;
          audio.removeAttribute('src');
          audio.load();
        } catch (_error) {}
      }
      if (mountedRef.current) setWebProgress({ currentTime: 0, duration: 0 });
    } else {
      try {
        player.pause();
        player.replace(null);
      } catch (_error) {}
    }
    if (source) source.dispose();
  }, [player]);

  const cancelRequest = useCallback(() => {
    const controller = requestRef.current;
    requestRef.current = null;
    if (controller) controller.abort();
  }, []);

  const cancelPrepare = useCallback(() => {
    prepareEpochRef.current += 1;
    const controller = prepareRequestRef.current;
    prepareRequestRef.current = null;
    if (controller) controller.abort();
  }, []);

  const silenceDevice = useCallback(() => {
    const utterance = deviceSpeechRef.current;
    if (!utterance) return;
    deviceSpeechRef.current = null;
    utterance.settle('audio_cancelled');
    Speech.stop().catch(() => {});
  }, []);

  const blessWebAudio = useCallback(() => {
    if (Platform.OS !== 'web') return Promise.resolve(true);
    const audio = ensureWebAudio();
    if (!audio) return Promise.resolve(false);

    releaseUnlockSource();
    try {
      const unlockSource = temporaryAudioSource(WEB_UNLOCK_WAVE);
      unlockSourceRef.current = unlockSource;
      webUnlockingRef.current = true;
      audio.loop = true;
      // The samples are all zero, so this is silent without using `muted`.
      // WebKit can otherwise allow only the muted playback and block the later voice.
      audio.muted = false;
      audio.src = unlockSource.uri;
      audio.load();
      const unlocking = attemptWebPlayback(audio).then((result) => {
        if (
          unlockSourceRef.current !== unlockSource ||
          webAudioRef.current !== audio
        ) {
          return false;
        }
        if (result.ok) return true;
        try {
          audio.pause();
        } catch (_error) {}
        webUnlockingRef.current = false;
        releaseUnlockSource();
        return false;
      });
      webUnlockPromiseRef.current = unlocking;
      return unlocking;
    } catch (_error) {
      webUnlockingRef.current = false;
      releaseUnlockSource();
      return Promise.resolve(false);
    }
  }, [ensureWebAudio, releaseUnlockSource]);

  const isCurrentSequence = useCallback(
    (sequence) =>
      mountedRef.current &&
      sequenceRef.current === sequence &&
      requestEpochRef.current === sequence.epoch,
    []
  );

  const failSequence = useCallback(
    (sequence, code) => {
      if (!isCurrentSequence(sequence)) return;
      sequenceRef.current = null;
      const controller = requestRef.current;
      requestRef.current = null;
      if (controller) controller.abort();
      releaseSource();
      releaseUnlockSource();
      silenceDevice();
      webUnlockingRef.current = false;
      setPhase('error');
      setError(code);
      setVoice(null);
      setActiveNarratorId(null);
      setActivePlaybackId(null);
    },
    [isCurrentSequence, releaseSource, releaseUnlockSource, silenceDevice]
  );

  const finishSequence = useCallback(
    (sequence) => {
      if (!isCurrentSequence(sequence)) return;
      const completedId = sequence.playbackId;
      sequenceRef.current = null;
      requestRef.current = null;
      releaseSource();
      releaseUnlockSource();
      webUnlockingRef.current = false;
      setPhase('idle');
      setError(null);
      setVoice(null);
      setActiveNarratorId(null);
      setActivePlaybackId(null);
      setLastCompletedPlaybackId(completedId);
      setChunkProgress({
        index: Math.max(0, sequence.chunks.length - 1),
        count: sequence.chunks.length,
        completedWeight: sequence.totalWeight,
        currentWeight: 0,
        totalWeight: sequence.totalWeight,
      });
    },
    [isCurrentSequence, releaseSource, releaseUnlockSource]
  );

  // The device voice reads chunk `index` from character `from`. It resolves when the voice starts (null) or with
  // the reason it did not; the end of the chunk moves on to the next one, and the last ends the narration like the
  // Celeste voice does.
  const speakDevice = useCallback(
    (sequence, index, from = 0) =>
      new Promise((resolve) => {
        const chunk = sequence.chunks[index];
        const rate = DEVICE_VOICE_RATE * sequenceRate(sequence, playbackRateRef.current);
        const duration = chunk.length / (CHARS_PER_SECOND * rate);
        const startAt = (from / chunk.length) * duration;
        let settled = false;
        let startDeadline = null;
        const settle = (failure) => {
          if (settled) return;
          settled = true;
          clearTimeout(startDeadline);
          resolve(failure);
        };
        const utterance = { startedAt: 0, words: false, startAt, duration, settle };
        deviceSpeechRef.current = utterance;
        sequence.index = index;
        sequence.resumeAt = { index, from }; // Continue starts here (the last word the voice reported)
        const live = () => deviceSpeechRef.current === utterance && isCurrentSequence(sequence);
        const fail = () => {
          if (!live()) return settle('audio_cancelled');
          deviceSpeechRef.current = null;
          failSequence(sequence, 'device_voice_failed');
          return settle('device_voice_failed');
        };
        setChunkProgress({
          index,
          count: sequence.chunks.length,
          completedWeight: sequence.weightOffsets[index],
          currentWeight: sequence.chunkWeights[index],
          totalWeight: sequence.totalWeight,
        });
        setDeviceClock({ currentTime: startAt, duration });
        setPhase('loading');
        startDeadline = setTimeout(() => {
          if (settled) return;
          Speech.stop().catch(() => {});
          fail();
        }, DEVICE_VOICE_START_TIMEOUT_MS);
        try {
          Speech.speak(chunk.slice(from), {
            language: sequence.request.lang === 'en' ? 'en-US' : 'pt-BR',
            rate,
            onStart: () => {
              if (!live()) return settle('audio_cancelled');
              utterance.startedAt = Date.now();
              setPhase('playing');
              return settle(null);
            },
            onBoundary: (event) => {
              if (!live() || !event || event.name === 'sentence') return;
              const at = from + (Number(event.charIndex) || 0);
              const spoken = Math.min(chunk.length, at + (Number(event.charLength) || 0));
              utterance.words = true;
              sequence.resumeAt = { index, from: at };
              setDeviceClock({ currentTime: (spoken / chunk.length) * duration, duration });
            },
            onDone: () => {
              if (!live()) return;
              deviceSpeechRef.current = null;
              if (index + 1 < sequence.chunks.length) speakDevice(sequence, index + 1, 0);
              else finishSequence(sequence);
            },
            onError: fail,
          });
        } catch (_error) {
          fail();
        }
      }),
    [failSequence, finishSequence, isCurrentSequence]
  );

  const startDeviceVoice = useCallback(
    (sequence, index) => {
      sequence.device = true;
      const controller = requestRef.current;
      requestRef.current = null;
      if (controller) controller.abort();
      releaseSource();
      setError(null);
      setVoice('device');
      return speakDevice(sequence, index);
    },
    [releaseSource, speakDevice]
  );

  // Resolves null when the device voice took over, or the failure the narration ended with.
  const failOrSpeak = useCallback(
    (sequence, code, index) => {
      if (
        Platform.OS !== 'web' &&
        sequence.request.mode === 'personal' &&
        !sequence.device &&
        !NO_DEVICE_VOICE.has(code)
      ) {
        return startDeviceVoice(sequence, index);
      }
      failSequence(sequence, code);
      return Promise.resolve(code);
    },
    [failSequence, startDeviceVoice]
  );

  const requestChunk = useCallback((sequence, index) => {
    const existing = sequence.pending.get(index);
    if (existing) return existing;
    const promise = requestNarrationAudio({
      ...sequence.request,
      text: sequence.chunks[index],
      signal: sequence.controller ? sequence.controller.signal : undefined,
    });
    sequence.pending.set(index, promise);
    promise.catch(() => {});
    return promise;
  }, []);

  const playChunk = useCallback(
    async (sequence, index) => {
      const bytes = await requestChunk(sequence, index);
      sequence.pending.delete(index);
      if (!isCurrentSequence(sequence)) throw narrationError('audio_cancelled');

      if (Platform.OS === 'web' && sequence.webUnlockPromise) {
        await sequence.webUnlockPromise;
        if (!isCurrentSequence(sequence)) throw narrationError('audio_cancelled');
      }

      const keepsWebUnlock =
        Platform.OS === 'web' && webUnlockingRef.current && !sourceRef.current;
      if (!keepsWebUnlock) releaseSource();
      const source = temporaryAudioSource(bytes);
      if (!isCurrentSequence(sequence)) {
        source.dispose();
        throw narrationError('audio_cancelled');
      }

      sourceRef.current = source;
      sequence.index = index;
      sequence.nativePlayingIndex = null;
      setChunkProgress({
        index,
        count: sequence.chunks.length,
        completedWeight: sequence.weightOffsets[index],
        currentWeight: sequence.chunkWeights[index],
        totalWeight: sequence.totalWeight,
        // when the server sent them with the voice: the ms each letter of this chunk starts (the caption follows them)
        letters: sequence.request.mode === 'personal' ? letterTimesFromWav(bytes, sequence.chunks[index].length) : null,
        text: sequence.chunks[index],
      });
      let readyForGesture = false;
      if (Platform.OS === 'web') {
        const audio = ensureWebAudio();
        if (!audio) throw narrationError('audio_playback_unavailable');
        webUnlockingRef.current = false;
        audio.loop = false;
        audio.muted = false;
        audio.src = source.uri;
        audio.load();
        audio.playbackRate = sequenceRate(sequence, playbackRateRef.current);
        if ('preservesPitch' in audio) audio.preservesPitch = true;
        releaseUnlockSource();
        const playback = await attemptWebPlayback(audio);
        if (!isCurrentSequence(sequence)) throw narrationError('audio_cancelled');
        if (!playback.ok) {
          if (!playback.recoverable) throw narrationError(playback.error);
          try {
            audio.pause();
          } catch (_error) {}
          // Keep the generated blob and sequence alive for a fresh user gesture.
          setPhase('ready');
          setError(playback.error);
          readyForGesture = true;
        } else {
          setPhase('playing');
          setError(null);
        }
      } else {
        player.replace({ uri: source.uri });
        player.setPlaybackRate(sequenceRate(sequence, playbackRateRef.current), 'high');
        player.play();
        setPhase('loading');
      }

      if (index + 1 < sequence.chunks.length) {
        requestChunk(sequence, index + 1);
      }
      return { ready: readyForGesture };
    },
    [ensureWebAudio, isCurrentSequence, player, releaseSource, releaseUnlockSource, requestChunk]
  );

  const advanceChunk = useCallback(
    async (expectedIndex) => {
      const sequence = sequenceRef.current;
      if (!sequence || !isCurrentSequence(sequence) || sequence.advancing) return;
      if (Number.isInteger(expectedIndex) && sequence.index !== expectedIndex) return;
      if (sequence.endedIndex === sequence.index) return;
      sequence.endedIndex = sequence.index;
      sequence.advancing = true;

      const nextIndex = sequence.index + 1;
      if (nextIndex >= sequence.chunks.length) {
        sequence.advancing = false;
        finishSequence(sequence);
        return;
      }

      setPhase('loading');
      try {
        await playChunk(sequence, nextIndex);
      } catch (playError) {
        if (isCurrentSequence(sequence)) failOrSpeak(sequence, errorCode(playError), nextIndex);
      } finally {
        if (isCurrentSequence(sequence)) sequence.advancing = false;
      }
    },
    [failOrSpeak, finishSequence, isCurrentSequence, playChunk]
  );

  webEndedHandlerRef.current = () => {
    const sequence = sequenceRef.current;
    if (sequence) advanceChunk(sequence.index);
  };
  webFailureHandlerRef.current = (code) => {
    const sequence = sequenceRef.current;
    if (sequence) failSequence(sequence, code);
  };

  const stop = useCallback(
    (expectedPlaybackId) => {
      const sequence = sequenceRef.current;
      if (
        typeof expectedPlaybackId === 'string' &&
        (!sequence || sequence.playbackId !== expectedPlaybackId)
      ) {
        return false;
      }
      requestEpochRef.current += 1;
      sequenceRef.current = null;
      cancelRequest();
      releaseSource();
      releaseUnlockSource();
      silenceDevice();
      webUnlockingRef.current = false;
      if (mountedRef.current) {
        setPhase('idle');
        setError(null);
        setVoice(null);
        setActiveNarratorId(null);
        setActivePlaybackId(null);
        setLastCompletedPlaybackId(null);
        setChunkProgress({
          index: 0,
          count: 0,
          completedWeight: 0,
          currentWeight: 0,
          totalWeight: 0,
        });
      }
      return true;
    },
    [cancelRequest, releaseSource, releaseUnlockSource, silenceDevice]
  );

  const prime = useCallback(() => {
    if (Platform.OS !== 'web') return true;
    requestEpochRef.current += 1;
    sequenceRef.current = null;
    cancelRequest();
    releaseSource();
    releaseUnlockSource();
    webUnlockingRef.current = false;
    setPhase('idle');
    setError(null);
    setActiveNarratorId(null);
    setActivePlaybackId(null);
    setLastCompletedPlaybackId(null);
    return blessWebAudio();
  }, [blessWebAudio, cancelRequest, releaseSource, releaseUnlockSource]);

  // Frees the bed. `restoreMode` gives the usual audio mode back (no background); a new bed taking over keeps its own.
  const releaseSessionBed = useCallback((restoreMode = true) => {
    const bed = bedRef.current;
    bedRef.current = null;
    if (!bed) return;
    try {
      if (bed.web) {
        const audio = bed.media;
        audio.ontimeupdate = null;
        audio.onplaying = null;
        audio.onpause = null;
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
        if (typeof navigator !== 'undefined' && navigator.mediaSession) navigator.mediaSession.metadata = null;
      } else {
        bed.subscription.remove();
        bed.media.pause();
        bed.media.clearLockScreenControls();
        bed.media.remove();
      }
    } catch (_error) {}
    if (restoreMode && Platform.OS !== 'web') setNativeAudioMode(NARRATION_AUDIO_MODE);
  }, []);

  const start = useCallback(
    async (request) => {
      // A session bed still fading out holds the background mode: any other playback frees it at once (the usual mode
      // comes back before the line below reads it), so no narration ever plays in the background.
      if (bedRef.current && bedRef.current.fade) releaseSessionBed();
      if (Platform.OS !== 'web') {
        const audioModeReady = await configureNarrationAudioMode();
        if (!audioModeReady) {
          const code = 'audio_session_unavailable';
          if (mountedRef.current) {
            setPhase('error');
            setError(code);
            setActiveNarratorId(null);
            setActivePlaybackId(null);
            setLastCompletedPlaybackId(null);
          }
          return { ok: false, error: code };
        }
      }

      let chunks;
      try {
        chunks = request.mode === 'personal' ? splitNarrationText(request.text) : [undefined];
      } catch (requestError) {
        const code = errorCode(requestError);
        requestEpochRef.current += 1;
        sequenceRef.current = null;
        cancelRequest();
        releaseSource();
        releaseUnlockSource();
        silenceDevice();
        webUnlockingRef.current = false;
        if (mountedRef.current) {
          setPhase('error');
          setError(code);
          setVoice(null);
          setActiveNarratorId(null);
          setActivePlaybackId(null);
          setLastCompletedPlaybackId(null);
          setChunkProgress({
            index: 0,
            count: 0,
            completedWeight: 0,
            currentWeight: 0,
            totalWeight: 0,
          });
        }
        return { ok: false, error: code };
      }

      const epoch = requestEpochRef.current + 1;
      requestEpochRef.current = epoch;
      cancelRequest();
      sequenceRef.current = null;
      silenceDevice();
      const hasPrimedWebAudio =
        Platform.OS === 'web' &&
        webUnlockingRef.current &&
        Boolean(unlockSourceRef.current) &&
        Boolean(webUnlockPromiseRef.current) &&
        !sourceRef.current;
      let webAudioReady = hasPrimedWebAudio ? webUnlockPromiseRef.current : Promise.resolve(true);
      if (!hasPrimedWebAudio) {
        releaseSource();
        releaseUnlockSource();
        // This runs in the original tap/click stack when start is called directly.
        webAudioReady = blessWebAudio();
      }
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const playbackId = selectedPlaybackId(request.playbackId);
      const { playbackId: _ignoredPlaybackId, text: _ignoredText, rate, ...baseRequest } = request;
      // Each chunk's letters; the space that joins it to the next counts once the next starts, so the weights add up
      // to the narrated text and the caption lands on the letter the voice is on.
      const chunkWeights = chunks.map((chunk) => Math.max(1, String(chunk || '').length));
      const weightOffsets = chunkWeights.map((_, index) =>
        chunkWeights.slice(0, index).reduce((sum, weight) => sum + weight + 1, 0)
      );
      const totalWeight = chunkWeights.reduce((sum, weight) => sum + weight, 0) + chunks.length - 1;
      const sequence = {
        epoch,
        playbackId,
        request: baseRequest,
        chunks,
        index: -1,
        endedIndex: -2,
        nativePlayingIndex: null,
        advancing: false,
        pending: new Map(),
        controller,
        webUnlockPromise: Platform.OS === 'web' ? Promise.resolve(webAudioReady) : null,
        rate: playbackRateOverride(rate),
        chunkWeights,
        weightOffsets,
        totalWeight,
      };
      sequenceRef.current = sequence;
      requestRef.current = controller;
      setPhase('loading');
      setError(null);
      setVoice('cloud');
      setActiveNarratorId(request.narratorId);
      setActivePlaybackId(playbackId);
      setLastCompletedPlaybackId(null);
      setChunkProgress({
        index: 0,
        count: chunks.length,
        completedWeight: 0,
        currentWeight: chunkWeights[0],
        totalWeight,
      });

      try {
        const playback = await playChunk(sequence, 0);
        if (!isCurrentSequence(sequence)) {
          return { ok: false, error: 'audio_cancelled', playbackId };
        }
        return { ok: true, playbackId, ready: Boolean(playback && playback.ready), voice: 'cloud' };
      } catch (requestError) {
        if (!isCurrentSequence(sequence)) return { ok: false, error: 'audio_cancelled', playbackId };
        const failure = await failOrSpeak(sequence, errorCode(requestError), 0);
        return failure
          ? { ok: false, error: failure, playbackId }
          : { ok: true, playbackId, ready: false, voice: 'device' };
      }
    },
    [
      blessWebAudio,
      cancelRequest,
      failOrSpeak,
      isCurrentSequence,
      playChunk,
      releaseSessionBed,
      releaseSource,
      releaseUnlockSource,
      silenceDevice,
    ]
  );

  const playPreview = useCallback(
    (narratorId, lang = 'pt', playbackId) =>
      start({ mode: 'preview', narratorId, lang, playbackId }),
    [start]
  );

  // a session clip shipped in the app (constants/sessionAudio.js): no network, no device voice. `rate` (optional) is
  // for this playback only, as in playPersonal.
  const playBundled = useCallback(
    ({ clipId, narratorId, lang = 'pt', playbackId, rate }) =>
      start({ mode: 'bundled', clipId, narratorId, lang, playbackId, rate }),
    [start]
  );

  // `rate` (optional, 0.5-2): this playback only, e.g. the session's slow repeat at 0.85; without it, the chosen speed
  const playPersonal = useCallback(
    ({ text, narratorId, lang = 'pt', cloudConsent, cloudConsentVersion, adultConfirmed, playbackId, rate }) =>
      start({
        mode: 'personal',
        text,
        narratorId,
        lang,
        cloudConsent,
        cloudConsentVersion,
        adultConfirmed,
        playbackId,
        rate,
      }),
    [start]
  );

  // Downloads the day's personal passages into the narration cache (memory + device), one after another in the order
  // they play, and never touches a player. Each item takes what playPersonal takes ({ text, lang, narratorId,
  // cloudConsent, cloudConsentVersion, adultConfirmed }); true for an item whose every chunk is now cached.
  const ensurePersonalCached = useCallback(async (items) => {
    const ready = [];
    for (const item of Array.isArray(items) ? items : []) {
      try {
        for (const chunk of splitNarrationText(item && item.text)) {
          await requestNarrationAudio({ ...item, mode: 'personal', text: chunk });
        }
        ready.push(true);
      } catch (_error) {
        ready.push(false);
      }
    }
    return ready;
  }, []);

  // Each status of the bed (every 250 ms) is the session's clock, never going back when the file loops. During the
  // fade the volume follows that same clock and the bed is freed at its end (no timer anywhere). A bed still loading
  // or stalled (iPhone: playing false, isBuffering true) counts as playing: only a real pause stops the session.
  const onBedStatus = useCallback(
    (bed, { playing, isBuffering, currentTime, duration }) => {
      if (bedRef.current !== bed) return;
      const raw = Number(currentTime) || 0;
      if (raw + 1 < bed.raw) bed.offset += Number(duration) > 0 ? Number(duration) : SESSION_TRACK_SECONDS;
      bed.raw = raw;
      const seconds = bed.offset + raw;
      if (bed.fade) {
        const faded = (seconds - bed.fade.from) / bed.fade.seconds;
        if (!playing || faded >= 1) releaseSessionBed();
        else bed.media.volume = BED_VOLUME * (1 - faded);
        return;
      }
      bed.playing = Boolean(playing || isBuffering);
      if (mountedRef.current) setSessionBed({ active: true, playing: bed.playing, seconds });
    },
    [releaseSessionBed]
  );

  // The session's one tap. Synchronous on purpose: play() must happen inside the tap (Safari drops the sound of a
  // play() that comes after an await), so nothing here waits. False without a known track. The lock screen shows only
  // LOCK_SCREEN_METADATA, whatever the caller passes.
  const startSessionBed = useCallback(
    ({ trackId } = {}) => {
      const source = SESSION_TRACKS[trackId];
      if (!source) return false;
      releaseSessionBed(false);
      const bed = { media: null, web: Platform.OS === 'web', subscription: null, offset: 0, raw: 0, playing: true, fade: null };
      bedRef.current = bed;
      try {
        if (bed.web) {
          const audio = new Audio();
          bed.media = audio;
          audio.preload = 'auto';
          audio.loop = true;
          audio.volume = BED_VOLUME;
          const report = () =>
            onBedStatus(bed, {
              playing: !audio.paused && !audio.ended,
              currentTime: audio.currentTime,
              duration: audio.duration,
            });
          audio.ontimeupdate = report;
          audio.onplaying = report;
          audio.onpause = report;
          audio.src = Asset.fromModule(source).uri;
          const started = audio.play();
          if (started && typeof started.catch === 'function') {
            // refused by the browser: no bed, so the screen offers its single ▶
            started.catch(() => {
              if (bedRef.current !== bed) return;
              releaseSessionBed();
              if (mountedRef.current) setSessionBed(IDLE_SESSION_BED);
            });
          }
          if (typeof navigator !== 'undefined' && navigator.mediaSession && typeof MediaMetadata === 'function') {
            navigator.mediaSession.metadata = new MediaMetadata(LOCK_SCREEN_METADATA);
          }
          // the voice <audio> is unlocked in this same tap too (unless prime() already did)
          if (!webUnlockingRef.current && !sourceRef.current) blessWebAudio();
        } else {
          setNativeAudioMode(SESSION_AUDIO_MODE);
          const player = createAudioPlayer(source, { keepAudioSessionActive: true, updateInterval: 250 });
          bed.media = player;
          player.loop = true;
          player.volume = BED_VOLUME;
          bed.subscription = player.addListener('playbackStatusUpdate', (status) => onBedStatus(bed, status));
          player.play();
          player.setActiveForLockScreen(true, LOCK_SCREEN_METADATA, LOCK_SCREEN_OPTIONS);
        }
      } catch (_error) {
        releaseSessionBed();
        if (mountedRef.current) setSessionBed(IDLE_SESSION_BED);
        return false;
      }
      if (mountedRef.current) setSessionBed({ active: true, playing: true, seconds: 0 });
      return true;
    },
    [blessWebAudio, onBedStatus, releaseSessionBed]
  );

  const pauseSessionBed = useCallback(() => {
    const bed = bedRef.current;
    if (!bed || bed.fade) return false;
    try {
      bed.media.pause();
      return true;
    } catch (_error) {
      return false;
    }
  }, []);

  const resumeSessionBed = useCallback(() => {
    const bed = bedRef.current;
    if (!bed || bed.fade) return false;
    try {
      const started = bed.media.play();
      if (started && typeof started.catch === 'function') started.catch(() => {});
      return true;
    } catch (_error) {
      return false;
    }
  }, []);

  // The session's end, or leaving it: `sessionBed` goes idle at once; the bed fades out over `fadeMs` on its own clock
  // and is freed at the end, which gives the usual audio mode back. A paused bed (no clock to fade on) goes at once.
  const stopSessionBed = useCallback(
    ({ fadeMs = 6000 } = {}) => {
      const bed = bedRef.current;
      if (mountedRef.current) setSessionBed(IDLE_SESSION_BED);
      if (!bed) return false;
      const seconds = Number(fadeMs) / 1000;
      if (!bed.playing || !(seconds > 0)) releaseSessionBed();
      else if (!bed.fade) bed.fade = { from: bed.offset + bed.raw, seconds };
      return true;
    },
    [releaseSessionBed]
  );

  const preparePersonal = useCallback(
    async ({ text, narratorId, lang = 'pt', cloudConsent, cloudConsentVersion, adultConfirmed }) => {
      const passage = normalizeNarrationText(text);
      if (!passage || passage.length > 280) return { ok: false, error: 'text_invalid' };

      cancelPrepare();
      const epoch = prepareEpochRef.current;
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      prepareRequestRef.current = controller;
      try {
        const bytes = await requestNarrationAudio({
          mode: 'personal',
          text: passage,
          narratorId,
          lang,
          cloudConsent,
          cloudConsentVersion,
          adultConfirmed,
          signal: controller ? controller.signal : undefined,
        });
        if (!mountedRef.current || prepareEpochRef.current !== epoch) {
          return { ok: false, error: 'audio_cancelled' };
        }
        return { ok: true, bytes };
      } catch (requestError) {
        const code = errorCode(requestError);
        return {
          ok: false,
          error:
            !mountedRef.current || prepareEpochRef.current !== epoch ? 'audio_cancelled' : code,
        };
      } finally {
        if (prepareEpochRef.current === epoch) prepareRequestRef.current = null;
      }
    },
    [cancelPrepare]
  );

  const pause = useCallback(() => {
    const deviceSequence = sequenceRef.current;
    if (deviceSequence && deviceSequence.device) {
      // Android speech cannot pause: it stops, and Continue speaks again from the last word it reported.
      if (!deviceSpeechRef.current) return false;
      silenceDevice();
      setPhase('paused');
      return true;
    }
    if (!sourceRef.current) return false;
    try {
      if (Platform.OS === 'web') {
        const audio = webAudioRef.current;
        if (!audio) return false;
        audio.pause();
      } else {
        player.pause();
      }
      setPhase('paused');
      return true;
    } catch (_error) {
      const sequence = sequenceRef.current;
      if (sequence) failSequence(sequence, 'audio_playback_failed');
      return false;
    }
  }, [failSequence, player, silenceDevice]);

  const resume = useCallback(async () => {
    const sequence = sequenceRef.current;
    if (sequence && sequence.device) {
      if (deviceSpeechRef.current || !sequence.resumeAt) return false;
      speakDevice(sequence, sequence.resumeAt.index, sequence.resumeAt.from);
      return true;
    }
    if (!sourceRef.current) return false;
    try {
      if (Platform.OS === 'web') {
        const audio = webAudioRef.current;
        if (!audio) return false;
        const playback = await attemptWebPlayback(audio);
        if (!sequence || !isCurrentSequence(sequence)) return false;
        if (!playback.ok) {
          if (playback.recoverable) {
            try {
              audio.pause();
            } catch (_error) {}
            setPhase('ready');
            setError(playback.error);
            return false;
          }
          throw narrationError(playback.error);
        }
      } else {
        player.play();
      }
      setPhase('playing');
      setError(null);
      return true;
    } catch (playError) {
      if (sequence) failSequence(sequence, errorCode(playError));
      return false;
    }
  }, [failSequence, isCurrentSequence, player, speakDevice]);

  const setPlaybackRate = useCallback(
    (rate) => {
      const nextRate = supportedPlaybackRate(rate);
      playbackRateRef.current = nextRate;
      setPlaybackRateState(nextRate);
      try {
        if (Platform.OS === 'web') {
          const audio = ensureWebAudio();
          if (audio) {
            audio.playbackRate = nextRate;
            if ('preservesPitch' in audio) audio.preservesPitch = true;
          }
        } else if (sourceRef.current) {
          player.setPlaybackRate(nextRate, 'high');
        }
        return true;
      } catch (_error) {
        return false;
      }
    },
    [ensureWebAudio, player]
  );

  const seek = useCallback(
    async (seconds) => {
      if (!sourceRef.current || !Number.isFinite(Number(seconds))) return false;
      const duration = Platform.OS === 'web'
        ? Number(webAudioRef.current && webAudioRef.current.duration) || 0
        : Number(status.duration) || 0;
      const target = Math.max(0, duration ? Math.min(Number(seconds), duration) : Number(seconds));
      try {
        if (Platform.OS === 'web') {
          const audio = webAudioRef.current;
          if (!audio) return false;
          audio.currentTime = target;
        } else {
          await player.seekTo(target);
        }
        return true;
      } catch (_error) {
        return false;
      }
    },
    [player, status.duration]
  );

  useEffect(() => {
    if (Platform.OS === 'web' || !sourceRef.current) return;
    const sequence = sequenceRef.current;
    if (!sequence) return;
    const playbackState = String(status.playbackState || '').toLowerCase();
    if (playbackState === 'failed') {
      failOrSpeak(sequence, 'audio_playback_failed', Math.max(0, sequence.index));
      return;
    }
    if (status.playing) {
      sequence.nativePlayingIndex = sequence.index;
      setPhase('playing');
      return;
    }
    if (
      (status.didJustFinish || playbackState === 'ended') &&
      sequence.nativePlayingIndex === sequence.index
    ) {
      sequence.nativePlayingIndex = null;
      advanceChunk(sequence.index);
    }
  }, [advanceChunk, failOrSpeak, status.didJustFinish, status.playbackState, status.playing]);

  // The device voice's clock: the words it reports (onBoundary) or, on engines that report none (common on
  // Android), the time since it began at its pace. The captions and the player follow it.
  useEffect(() => {
    if (voice !== 'device' || phase !== 'playing') return undefined;
    const timer = setInterval(() => {
      const utterance = deviceSpeechRef.current;
      if (!utterance || utterance.words || !utterance.startedAt) return;
      const spokenFor = (Date.now() - utterance.startedAt) / 1000;
      setDeviceClock({
        currentTime: Math.min(utterance.duration, utterance.startAt + spokenFor),
        duration: utterance.duration,
      });
    }, 250);
    return () => clearInterval(timer);
  }, [phase, voice]);

  // With the letters' times the caption follows the voice word by word: timeupdate (web) and the player status (app)
  // come only every ~250 ms, so each frame works out where the audio is and updates only when she reaches a new word.
  // Website: the <audio> clock itself. App: the last status, run on by the frame clock only while that status says it
  // is playing (reading player.currentTime would block the JS thread on the main thread every frame), at most 0.3 s
  // past it if the statuses stop (a stall).
  useEffect(() => {
    const { letters, text } = chunkProgress;
    if (phase !== 'playing' || !letters || typeof requestAnimationFrame !== 'function') return undefined;
    let frame = 0;
    let reached = -1;
    let anchor = null;
    const read = (frameTime) => {
      let seconds;
      if (Platform.OS === 'web') {
        seconds = Number(webAudioRef.current && webAudioRef.current.currentTime) || 0;
      } else {
        const reported = Number(statusRef.current.currentTime) || 0;
        if (!anchor || anchor.time !== reported) anchor = { time: reported, at: frameTime };
        const runOn = statusRef.current.playing ? Math.min(0.3, Math.max(0, frameTime - anchor.at) / 1000) : 0;
        seconds = reported + runOn * sequenceRate(sequenceRef.current, playbackRateRef.current);
      }
      const spoken = lettersSpoken({ letters, text, seconds });
      if (spoken !== reached) {
        reached = spoken;
        setWordClock({ letters, seconds });
      }
      frame = requestAnimationFrame(read);
    };
    frame = requestAnimationFrame(read);
    return () => cancelAnimationFrame(frame);
  }, [chunkProgress, phase]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestEpochRef.current += 1;
      sequenceRef.current = null;
      cancelRequest();
      cancelPrepare();
      releaseSource();
      releaseUnlockSource();
      silenceDevice();
      releaseSessionBed();
      const audio = webAudioRef.current;
      if (audio) {
        audio.onplaying = null;
        audio.onwaiting = null;
        audio.ontimeupdate = null;
        audio.ondurationchange = null;
        audio.onended = null;
        audio.onerror = null;
      }
      webAudioRef.current = null;
    };
  }, [cancelPrepare, cancelRequest, releaseSessionBed, releaseSource, releaseUnlockSource, silenceDevice]);

  const value = useMemo(
    () => {
      const playerTime = voice === 'device'
        ? deviceClock.currentTime
        : Platform.OS === 'web'
        ? webProgress.currentTime
        : Number(status.currentTime) || 0;
      // the same audio clock read on a later frame (this chunk only)
      const localTime = wordClock && wordClock.letters === chunkProgress.letters
        ? Math.max(playerTime, wordClock.seconds)
        : playerTime;
      const localDuration = voice === 'device'
        ? deviceClock.duration
        : Platform.OS === 'web'
        ? webProgress.duration
        : Number(status.duration) || 0;
      const aggregate = aggregatePlaybackMetrics(chunkProgress, localTime, localDuration);

      return {
        phase,
        error,
        voice,
        activeNarratorId,
        activePlaybackId,
        playbackId: activePlaybackId,
        lastCompletedPlaybackId,
        chunkIndex: chunkProgress.index,
        chunkCount: chunkProgress.count,
        isLoading: phase === 'loading',
        isPlaying: phase === 'playing',
        isPaused: phase === 'paused',
        isReady: phase === 'ready',
        currentTime: localTime,
        duration: localDuration,
        elapsedTime: aggregate.elapsedTime,
        totalDuration: aggregate.totalDuration,
        progress: aggregate.progress,
        playbackRate,
        playBundled,
        playPreview,
        playPersonal,
        preparePersonal,
        ensurePersonalCached,
        cancelPrepare,
        prime,
        pause,
        resume,
        seek,
        setPlaybackRate,
        stop,
        sessionBed,
        startSessionBed,
        pauseSessionBed,
        resumeSessionBed,
        stopSessionBed,
        clearAudioCache: clearNarrationAudioMemoryCache,
        clearError: () => setError(null),
      };
    },
    [
      activeNarratorId,
      activePlaybackId,
      cancelPrepare,
      ensurePersonalCached,
      pauseSessionBed,
      resumeSessionBed,
      sessionBed,
      startSessionBed,
      stopSessionBed,
      chunkProgress.completedWeight,
      chunkProgress.count,
      chunkProgress.currentWeight,
      chunkProgress.index,
      chunkProgress.letters,
      chunkProgress.text,
      chunkProgress.totalWeight,
      deviceClock.currentTime,
      deviceClock.duration,
      error,
      lastCompletedPlaybackId,
      pause,
      phase,
      playbackRate,
      playBundled,
      playPersonal,
      playPreview,
      preparePersonal,
      prime,
      resume,
      seek,
      setPlaybackRate,
      status.currentTime,
      status.duration,
      stop,
      voice,
      webProgress.currentTime,
      webProgress.duration,
      wordClock,
    ]
  );

  return <NarrationCtx.Provider value={value}>{children}</NarrationCtx.Provider>;
}

export function useNarration() {
  const context = useContext(NarrationCtx);
  if (!context) throw new Error('useNarration must be used inside NarrationProvider');
  return context;
}
