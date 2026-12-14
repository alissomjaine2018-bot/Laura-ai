import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Mic,
  MicOff,
  Square,
  Volume2,
  Sparkles,
  Radio,
  AlertCircle,
} from 'lucide-react';
import {
  LauraChatMessage,
  LauraVoiceState,
  LauraConnectionState,
  SidebarTabId,
  AviatorFeedChannel,
} from '../types';
import { AviatorProfessorAvatar } from './AviatorProfessorAvatar';

interface LauraAiViewProps {
  onNavigateToTab?: (tab: SidebarTabId) => void;
  onSelectChannel?: (ch: AviatorFeedChannel) => void;
  showToast?: (msg: string) => void;
}

export const LauraAiView: React.FC<LauraAiViewProps> = ({
  onNavigateToTab,
  showToast,
}) => {
  // Voice & Connection States
  const [connectionState, setConnectionState] = useState<LauraConnectionState>('disconnected');
  const [voiceState, setVoiceState] = useState<LauraVoiceState>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [micPermissionError, setMicPermissionError] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [audioLevel, setAudioLevel] = useState<number>(0);
  const [lastToolAction, setLastToolAction] = useState<string | null>(null);

  // Voice Conversation History (kept internally for conversational context only)
  const [messages, setMessages] = useState<LauraChatMessage[]>([]);

  // Mic Device Selection, Diagnostics & Push-to-Talk Helper States
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [silentMicWarning, setSilentMicWarning] = useState<string | null>(null);
  const [isHoldTalking, setIsHoldTalking] = useState<boolean>(false);

  // Lip-sync, Voice Activity, STT & Neural TTS States
  const [analyserNode, setAnalyserNode] = useState<AnalyserNode | null>(null);
  const [liveSpokenText, setLiveSpokenText] = useState<string>('');
  const [liveUserInterim, setLiveUserInterim] = useState<string>('');
  const [isCapturingSpeech, setIsCapturingSpeech] = useState<boolean>(false);
  const [isReconnecting, setIsReconnecting] = useState<boolean>(false);
  const [isSpeakingTTS, setIsSpeakingTTS] = useState<boolean>(false);
  const [ttsCharIndex, setTtsCharIndex] = useState<number>(0);
  const [ttsActiveText, setTtsActiveText] = useState<string>('');
  const [isSpeakingFocusOpen, setIsSpeakingFocusOpen] = useState<boolean>(false);
  const [activeAlertContext, setActiveAlertContext] = useState<{
    roomName: string;
    targetTime: string;
    reason: string;
    spokenText: string;
  } | null>(null);
  const [showMicWelcomePrompt, setShowMicWelcomePrompt] = useState<boolean>(true);
  const focusCloseTimerRef = useRef<number | null>(null);
  const proactiveSpeakLockRef = useRef<boolean>(false);

  // Audio Context, WebSocket & VAD Refs
  const wsRef = useRef<WebSocket | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);
  const inputAnalyserRef = useRef<AnalyserNode | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaSourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const workletBlobUrlRef = useRef<string | null>(null);
  const processorNodeRef = useRef<ScriptProcessorNode | null>(null);
  const silentSinkNodeRef = useRef<GainNode | null>(null);
  const meterTimerRef = useRef<number | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const isMutedRef = useRef<boolean>(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const autoSpeakTextRef = useRef<boolean>(true);

  // Lifecycle, Anti-Duplication & Auto-Reconnect Refs
  const connectionStateRef = useRef<LauraConnectionState>('disconnected');
  const voiceStateRef = useRef<LauraVoiceState>('idle');
  const isSpeakingTTSRef = useRef<boolean>(false);
  const messagesRef = useRef<LauraChatMessage[]>(messages);
  const sessionActiveRef = useRef<boolean>(false);
  const manualDisconnectRef = useRef<boolean>(false);
  const isConnectingRef = useRef<boolean>(false);
  const reconnectAttemptRef = useRef<number>(0);
  const reconnectTimerRef = useRef<number | null>(null);

  const isMobileDeviceRef = useRef<boolean>(
    typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  );
  const serverTurnCompleteRef = useRef<boolean>(true);
  const playbackTailTimerRef = useRef<number | null>(null);
  const echoCooldownUntilRef = useRef<number>(0);
  const lastPlaybackNotifiedRef = useRef<boolean>(false);
  const bargeInFramesRef = useRef<number>(0);
  const lastMeterUpdateMsRef = useRef<number>(0);
  const sentPreRollForUtteranceRef = useRef<boolean>(false);

  // Client VAD & Turn Deduplication Refs
  const noiseFloorRef = useRef<number>(0.0012);
  const isUserSpeakingRef = useRef<boolean>(false);
  const speechConfirmedRef = useRef<boolean>(false);
  const speechConfirmFramesRef = useRef<number>(0);
  const pendingSpeechChunksRef = useRef<Int16Array[]>([]);
  const manualHoldTalkingRef = useRef<boolean>(false);
  const holdChunksRef = useRef<Int16Array[]>([]);
  const zeroSampleFramesRef = useRef<number>(0);
  const lastAudioLevelUiRef = useRef<number>(0);
  const speechStartAtRef = useRef<number>(0);
  const lastSpeechAtRef = useRef<number>(0);
  const preRollBufferRef = useRef<Int16Array[]>([]);
  const rollingAudioRef = useRef<Int16Array[]>([]);
  const utteranceChunksRef = useRef<Int16Array[]>([]);
  const turnSeqRef = useRef<number>(0);
  const handledTurnIdsRef = useRef<Set<number>>(new Set());
  const liveTurnRespondedRef = useRef<boolean>(false);
  const turnWatchdogRef = useRef<number | null>(null);
  const thinkingRecoveryTimerRef = useRef<number | null>(null);
  const isProcessingFallbackRef = useRef<boolean>(false);
  const liveUserTurnOpenRef = useRef<boolean>(false);
  const liveAsstTurnOpenRef = useRef<boolean>(false);

  isMutedRef.current = isMuted;
  connectionStateRef.current = connectionState;
  voiceStateRef.current = voiceState;
  isSpeakingTTSRef.current = isSpeakingTTS;
  messagesRef.current = messages;

  // Notify server WS of active client playback so speaker echo never triggers false interrupts
  const notifyServerPlaybackState = useCallback((playing: boolean) => {
    if (lastPlaybackNotifiedRef.current === playing) return;
    lastPlaybackNotifiedRef.current = playing;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(JSON.stringify({ type: 'playback_state', playing }));
      } catch {
        // Ignore transient WS send error
      }
    }
  }, []);

  // Auto-resume suspended AudioContexts on iOS/Android visibility or touch recovery
  useEffect(() => {
    const resumeAudioIfNeeded = () => {
      if (outputAudioCtxRef.current && outputAudioCtxRef.current.state === 'suspended') {
        outputAudioCtxRef.current.resume().catch(() => {});
      }
      if (
        sessionActiveRef.current &&
        inputAudioCtxRef.current &&
        inputAudioCtxRef.current.state === 'suspended'
      ) {
        inputAudioCtxRef.current.resume().catch(() => {});
      }
    };

    const handleVisibility = () => {
      if (!document.hidden) resumeAudioIfNeeded();
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('touchstart', resumeAudioIfNeeded, { passive: true });
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('touchstart', resumeAudioIfNeeded);
    };
  }, []);

  // Clean up Audio, Recognition and WS on unmount
  useEffect(() => {
    return () => {
      manualDisconnectRef.current = true;
      sessionActiveRef.current = false;
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (turnWatchdogRef.current) {
        clearTimeout(turnWatchdogRef.current);
        turnWatchdogRef.current = null;
      }
      if (thinkingRecoveryTimerRef.current) {
        clearTimeout(thinkingRecoveryTimerRef.current);
        thinkingRecoveryTimerRef.current = null;
      }
      if (meterTimerRef.current) {
        clearInterval(meterTimerRef.current);
        meterTimerRef.current = null;
      }
      disconnectVoiceSession();
    };
  }, []);

  // Load available audio input devices and watch for hot-plugging
  const refreshAudioDevices = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      const list = await navigator.mediaDevices.enumerateDevices();
      const mics = list.filter((d) => d.kind === 'audioinput');
      setAudioDevices(mics);
    } catch {
      // ignore enumeration errors
    }
  }, []);

  useEffect(() => {
    refreshAudioDevices();
    if (navigator.mediaDevices?.addEventListener) {
      navigator.mediaDevices.addEventListener('devicechange', refreshAudioDevices);
      return () => navigator.mediaDevices.removeEventListener('devicechange', refreshAudioDevices);
    }
  }, [refreshAudioDevices]);

  // Ensure Output AudioContext + AnalyserNode uses native device sample rate (critical for iOS Safari & Android!)
  const ensureOutputAudioReady = useCallback(async (): Promise<{
    ctx: AudioContext;
    analyser: AnalyserNode;
  } | null> => {
    try {
      if (!outputAudioCtxRef.current || outputAudioCtxRef.current.state === 'closed') {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        // Let iOS/Android run at native hardware sample rate (48kHz/44.1kHz) to avoid resampling glitches
        try {
          outputAudioCtxRef.current = new AudioCtx({ latencyHint: 'playback' });
        } catch {
          outputAudioCtxRef.current = new AudioCtx();
        }
        outputAudioCtxRef.current.onstatechange = () => {
          if (
            outputAudioCtxRef.current &&
            outputAudioCtxRef.current.state === 'suspended' &&
            (sessionActiveRef.current || activeSourcesRef.current.length > 0)
          ) {
            outputAudioCtxRef.current.resume().catch(() => {});
          }
        };
        outputAnalyserRef.current = null;
      }
      const ctx = outputAudioCtxRef.current;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      if (!outputAnalyserRef.current) {
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.55;
        analyser.connect(ctx.destination);
        outputAnalyserRef.current = analyser;
        setAnalyserNode(analyser);
      }
      return { ctx, analyser: outputAnalyserRef.current };
    } catch (e) {
      console.warn('Falha ao preparar AudioContext de saída:', e);
      return null;
    }
  }, []);

  // Prime iOS/Android audio output route with a 1-sample silent buffer (keeps speaker unlocked after getUserMedia)
  const primeOutputAudioRoute = useCallback(() => {
    try {
      const ctx = outputAudioCtxRef.current;
      if (!ctx || ctx.state === 'closed') return;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const silentBuf = ctx.createBuffer(1, 1, 24000);
      const src = ctx.createBufferSource();
      src.buffer = silentBuf;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // Ignore if context is not yet unlocked
    }
  }, []);

  // Stop all active audio playback (Interruption / Reset)
  const stopAudioPlayback = useCallback(() => {
    if (playbackTailTimerRef.current) {
      window.clearTimeout(playbackTailTimerRef.current);
      playbackTailTimerRef.current = null;
    }
    serverTurnCompleteRef.current = true;
    echoCooldownUntilRef.current = 0;
    bargeInFramesRef.current = 0;
    activeSourcesRef.current.forEach((src) => {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch (e) {}
    });
    activeSourcesRef.current = [];
    if (outputAudioCtxRef.current) {
      nextStartTimeRef.current = outputAudioCtxRef.current.currentTime;
    }
    notifyServerPlaybackState(false);
    setIsSpeakingTTS(false);
    setTtsCharIndex(0);
    setTtsActiveText('');
    setLiveSpokenText('');
    setVoiceState(() => (sessionActiveRef.current ? 'listening' : 'idle'));
  }, [notifyServerPlaybackState]);

  // Fast direct 16-bit mono PCM WAV decoder (avoids iOS Safari decodeAudioData stalls/errors)
  const decodeWavToAudioBuffer = useCallback(
    async (ctx: AudioContext, bytes: Uint8Array): Promise<AudioBuffer> => {
      if (bytes.byteLength > 44) {
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const isRiff =
          view.getUint32(0, false) === 0x52494646 && // 'RIFF'
          view.getUint32(8, false) === 0x57415645; // 'WAVE'
        if (isRiff) {
          let offset = 12;
          let audioFormat = 0;
          let numChannels = 0;
          let sampleRate = 24000;
          let bitsPerSample = 16;
          let dataOffset = -1;
          let dataSize = 0;

          while (offset + 8 <= bytes.byteLength) {
            const chunkId = view.getUint32(offset, false);
            const chunkSize = view.getUint32(offset + 4, true);
            if (chunkId === 0x666d7420 && offset + 24 <= bytes.byteLength) {
              // 'fmt '
              audioFormat = view.getUint16(offset + 8, true);
              numChannels = view.getUint16(offset + 10, true);
              sampleRate = view.getUint32(offset + 12, true);
              bitsPerSample = view.getUint16(offset + 22, true);
            } else if (chunkId === 0x64617461) {
              // 'data'
              dataOffset = offset + 8;
              dataSize = Math.min(chunkSize, bytes.byteLength - dataOffset);
              break;
            }
            offset += 8 + chunkSize + (chunkSize % 2);
          }

          if (
            audioFormat === 1 &&
            numChannels === 1 &&
            bitsPerSample === 16 &&
            dataOffset > 0 &&
            dataSize >= 2
          ) {
            const sampleCount = Math.floor(dataSize / 2);
            const audioBuffer = ctx.createBuffer(1, sampleCount, sampleRate || 24000);
            const channelData = audioBuffer.getChannelData(0);
            for (let i = 0; i < sampleCount; i++) {
              channelData[i] = view.getInt16(dataOffset + i * 2, true) / 32768.0;
            }
            return audioBuffer;
          }
        }
      }
      return await ctx.decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    },
    []
  );

  // Play WAV base64 from /api/tts or /api/voice-turn through the same AnalyserNode for accurate lip sync
  const playWavBase64 = useCallback(
    async (wavBase64: string, replyTextForVisemes?: string): Promise<boolean> => {
      const ready = await ensureOutputAudioReady();
      if (!ready) return false;

      try {
        const { ctx, analyser } = ready;
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        const binary = atob(wavBase64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }

        const audioBuffer = await decodeWavToAudioBuffer(ctx, bytes);
        const source = ctx.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(analyser);

        if (playbackTailTimerRef.current) {
          window.clearTimeout(playbackTailTimerRef.current);
          playbackTailTimerRef.current = null;
        }

        const leadInSec = isMobileDeviceRef.current ? 0.1 : 0.04;
        const now = ctx.currentTime;
        const startTime =
          activeSourcesRef.current.length === 0
            ? now + leadInSec
            : Math.max(now + 0.02, nextStartTimeRef.current);
        source.start(startTime);
        nextStartTimeRef.current = startTime + audioBuffer.duration;

        activeSourcesRef.current.push(source);
        serverTurnCompleteRef.current = true;
        notifyServerPlaybackState(true);
        if (replyTextForVisemes) setLiveSpokenText(replyTextForVisemes);
        setVoiceState('speaking');

        source.onended = () => {
          const idx = activeSourcesRef.current.indexOf(source);
          if (idx !== -1) activeSourcesRef.current.splice(idx, 1);
          if (activeSourcesRef.current.length === 0) {
            nextStartTimeRef.current = ctx.currentTime;
            echoCooldownUntilRef.current = performance.now() + 550;
            playbackTailTimerRef.current = window.setTimeout(() => {
              playbackTailTimerRef.current = null;
              if (activeSourcesRef.current.length === 0) {
                notifyServerPlaybackState(false);
                setLiveSpokenText('');
                setVoiceState(sessionActiveRef.current ? 'listening' : 'idle');
              }
            }, 260);
          }
        };
        return true;
      } catch (err) {
        console.warn('Falha ao decodificar WAV TTS:', err);
        return false;
      }
    },
    [decodeWavToAudioBuffer, ensureOutputAudioReady, notifyServerPlaybackState]
  );

  // Always synthesize via Laura's ORIGINAL Kore voice (/api/tts) — never robotic browser speechSynthesis
  const speakWithOriginalLauraVoice = useCallback(
    async (replyText: string): Promise<boolean> => {
      if (!autoSpeakTextRef.current || !replyText.trim()) return false;
      try {
        await ensureOutputAudioReady();
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: replyText }),
        });
        if (!res.ok) return false;
        const json = await res.json();
        if (json?.audioBase64) {
          return await playWavBase64(json.audioBase64, replyText);
        }
        return false;
      } catch (err) {
        console.warn('Falha ao reproduzir voz original da Laura:', err);
        return false;
      }
    },
    [ensureOutputAudioReady, playWavBase64]
  );

  // Keep screen focused exclusively on Laura's talking portrait whenever she is speaking
  const isLauraActivelySpeaking = voiceState === 'speaking' || isSpeakingTTS;
  useEffect(() => {
    if (focusCloseTimerRef.current) {
      window.clearTimeout(focusCloseTimerRef.current);
      focusCloseTimerRef.current = null;
    }

    if (isLauraActivelySpeaking) {
      setIsSpeakingFocusOpen(true);
    } else {
      // Short 450ms settle prevents flicker between live audio chunks
      focusCloseTimerRef.current = window.setTimeout(() => {
        setIsSpeakingFocusOpen(false);
        setActiveAlertContext(null);
      }, 450);
    }

    return () => {
      if (focusCloseTimerRef.current) {
        window.clearTimeout(focusCloseTimerRef.current);
      }
    };
  }, [isLauraActivelySpeaking]);

  // Downsample Float32Array to 16kHz Int16 PCM with adaptive soft gain for quiet microphones
  const downsampleTo16k = (
    buffer: Float32Array,
    inputRate: number,
    outputRate = 16000,
    gainBoost = 1.0
  ): Int16Array => {
    if (inputRate === outputRate) {
      const output = new Int16Array(buffer.length);
      for (let i = 0; i < buffer.length; i++) {
        const boosted = Math.tanh(buffer[i] * gainBoost);
        const s = Math.max(-1, Math.min(1, boosted));
        output[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      return output;
    }
    const sampleRateRatio = inputRate / outputRate;
    const newLength = Math.round(buffer.length / sampleRateRatio);
    const result = new Int16Array(newLength);
    let offsetResult = 0;
    let offsetBuffer = 0;
    while (offsetResult < result.length) {
      const nextOffsetBuffer = Math.round((offsetResult + 1) * sampleRateRatio);
      let accum = 0;
      let count = 0;
      for (let i = offsetBuffer; i < nextOffsetBuffer && i < buffer.length; i++) {
        accum += buffer[i];
        count++;
      }
      const val = count > 0 ? accum / count : 0;
      const boosted = gainBoost > 1.05 ? Math.tanh(val * gainBoost) : val;
      const s = Math.max(-1, Math.min(1, boosted));
      result[offsetResult] = s < 0 ? s * 0x8000 : s * 0x7fff;
      offsetResult++;
      offsetBuffer = nextOffsetBuffer;
    }
    return result;
  };

  // Convert Int16Array to Base64
  const pcm16ToBase64 = (int16: Int16Array): string => {
    const bytes = new Uint8Array(int16.buffer, int16.byteOffset, int16.byteLength);
    let binary = '';
    const len = bytes.byteLength;
    for (let i = 0; i < len; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  };

  // Encode array of 16kHz Int16 PCM chunks into a standard 16kHz mono WAV Base64 string
  const encodeWav16kBase64 = (chunks: Int16Array[]): string => {
    let totalSamples = 0;
    for (const c of chunks) totalSamples += c.length;
    const dataByteLength = totalSamples * 2;
    const buffer = new ArrayBuffer(44 + dataByteLength);
    const view = new DataView(buffer);

    const writeStr = (offset: number, str: string) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataByteLength, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true); // PCM chunk size
    view.setUint16(20, 1, true); // PCM format
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, 16000, true); // sample rate
    view.setUint32(28, 32000, true); // byte rate
    view.setUint16(32, 2, true); // block align
    view.setUint16(34, 16, true); // bits per sample
    writeStr(36, 'data');
    view.setUint32(40, dataByteLength, true);

    let offset = 44;
    for (const chunk of chunks) {
      for (let i = 0; i < chunk.length; i++) {
        view.setInt16(offset, chunk[i], true);
        offset += 2;
      }
    }

    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  };

  // Play incoming 24kHz raw PCM Audio chunk gaplessly with mobile jitter buffer & zero-click continuity
  const playAudioChunk = useCallback(
    (base64Data: string) => {
      if (!outputAudioCtxRef.current || outputAudioCtxRef.current.state === 'closed') {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        try {
          outputAudioCtxRef.current = new AudioCtx({ latencyHint: 'playback' });
        } catch {
          outputAudioCtxRef.current = new AudioCtx();
        }
        outputAnalyserRef.current = null;
      }

      const ctx = outputAudioCtxRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      if (!outputAnalyserRef.current) {
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.55;
        analyser.connect(ctx.destination);
        outputAnalyserRef.current = analyser;
        setAnalyserNode(analyser);
      }

      try {
        const binary = atob(base64Data);
        const len = binary.length;
        const evenLen = len - (len % 2);
        if (evenLen < 2) return;
        const bytes = new Uint8Array(evenLen);
        for (let i = 0; i < evenLen; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        const view = new DataView(bytes.buffer);
        const sampleCount = evenLen / 2;
        const audioBuffer = ctx.createBuffer(1, sampleCount, 24000);
        const float32 = audioBuffer.getChannelData(0);
        for (let i = 0; i < sampleCount; i++) {
          float32[i] = view.getInt16(i * 2, true) / 32768.0;
        }

        if (playbackTailTimerRef.current) {
          window.clearTimeout(playbackTailTimerRef.current);
          playbackTailTimerRef.current = null;
        }

        const now = ctx.currentTime;
        // Mobile jitter lead-in buffer (180ms on Android/iOS, 80ms on desktop) prevents choppy gaps
        const jitterBufferSec = isMobileDeviceRef.current ? 0.18 : 0.08;
        const isStartingOrUnderrun =
          activeSourcesRef.current.length === 0 || nextStartTimeRef.current <= now + 0.015;

        if (isStartingOrUnderrun) {
          // Tiny 2ms micro fade-in prevents audible pop when starting a new burst
          const rampSamples = Math.min(48, sampleCount);
          for (let i = 0; i < rampSamples; i++) {
            float32[i] *= i / rampSamples;
          }
        }

        const startTime = isStartingOrUnderrun
          ? now + jitterBufferSec
          : nextStartTimeRef.current;

        const source = ctx.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(outputAnalyserRef.current);
        source.start(startTime);
        nextStartTimeRef.current = startTime + audioBuffer.duration;

        activeSourcesRef.current.push(source);
        serverTurnCompleteRef.current = false;
        notifyServerPlaybackState(true);
        if (voiceStateRef.current !== 'speaking') {
          setVoiceState('speaking');
        }

        source.onended = () => {
          const idx = activeSourcesRef.current.indexOf(source);
          if (idx !== -1) activeSourcesRef.current.splice(idx, 1);

          if (activeSourcesRef.current.length === 0) {
            nextStartTimeRef.current = ctx.currentTime;
            // Keep echo shield & speaking state alive across brief mobile network gaps until turn finishes
            const tailDelayMs = serverTurnCompleteRef.current ? 240 : 650;
            echoCooldownUntilRef.current = performance.now() + 550;
            if (playbackTailTimerRef.current) {
              window.clearTimeout(playbackTailTimerRef.current);
            }
            playbackTailTimerRef.current = window.setTimeout(() => {
              playbackTailTimerRef.current = null;
              if (activeSourcesRef.current.length === 0 && serverTurnCompleteRef.current) {
                notifyServerPlaybackState(false);
                setVoiceState(sessionActiveRef.current ? 'listening' : 'idle');
                setLiveSpokenText('');
              }
            }, tailDelayMs);
          }
        };
      } catch (err) {
        console.error('Erro ao decodificar áudio recebido:', err);
      }
    },
    [notifyServerPlaybackState]
  );

  // Execute client actions returned by /api/chat or /api/voice-turn
  const applyClientActions = useCallback(
    (clientActions: any[]) => {
      if (!Array.isArray(clientActions)) return;
      for (const action of clientActions) {
        if (action.type === 'navigate_tab' && action.tab && onNavigateToTab) {
          onNavigateToTab(action.tab);
          if (showToast) showToast(`Laura AI navegou para ${action.tab}!`);
        }
        if (action.type === 'batch_generated' && action.batch?.signalsText) {
          window.dispatchEvent(
            new CustomEvent('laura-load-signals', {
              detail: { text: action.batch.signalsText },
            })
          );
          if (showToast) showToast('Lista de 1 hora gerada e enviada ao WhatsApp!');
        }
        if (action.type === 'correction_sent') {
          if (showToast) showToast('Correção Brava enviada para o grupo do WhatsApp!');
        }
        if (action.type === 'hourly_report_sent') {
          if (showToast) showToast('Relatório de 1h enviado para o grupo do WhatsApp!');
        }
      }
    },
    [onNavigateToTab, showToast]
  );

  // Reliable fallback STT + Chat + Female Neural TTS turn (never duplicates Live turns)
  const processFallbackVoiceTurn = useCallback(
    async (turnId: number, chunks: Int16Array[], speechHint: string) => {
      if (
        handledTurnIdsRef.current.has(turnId) ||
        liveTurnRespondedRef.current ||
        isProcessingFallbackRef.current
      ) {
        return;
      }

      handledTurnIdsRef.current.add(turnId);
      isProcessingFallbackRef.current = true;
      setVoiceState('thinking');

      try {
        const audioBase64 = chunks.length > 0 ? encodeWav16kBase64(chunks) : undefined;
        const history = messagesRef.current
          .filter((m) => m.role !== 'system')
          .slice(-6)
          .map((m) => ({ role: m.role, text: m.text }));

        const res = await fetch('/api/voice-turn', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64,
            mimeType: 'audio/wav',
            transcriptHint: speechHint || undefined,
            history,
          }),
        });

        // Abort appending if Live WS answered in the meantime
        if (liveTurnRespondedRef.current) return;

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Erro ao processar sua pergunta por voz.');
        }

        if (data.emptySpeech || !data.userTranscript) {
          setVoiceState(sessionActiveRef.current ? 'listening' : 'idle');
          return;
        }

        setMessages((prev) => [
          ...prev,
          {
            id: `usr_fb_${turnId}_${Date.now()}`,
            role: 'user',
            text: data.userTranscript,
            timestamp: new Date(),
            isVoice: true,
          },
          {
            id: `asst_fb_${turnId}_${Date.now()}`,
            role: 'assistant',
            text: data.reply,
            timestamp: new Date(),
            isVoice: true,
            toolDetails: data.toolsUsed?.length
              ? `Ferramentas executadas: ${data.toolsUsed.join(', ')}`
              : undefined,
          },
        ]);

        setErrorMessage(null);
        applyClientActions(data.clientActions);

        let played = false;
        if (data.audioBase64) {
          played = await playWavBase64(data.audioBase64, data.reply);
        }
        if (!played) {
          played = await speakWithOriginalLauraVoice(data.reply);
        }
        if (!played) {
          setVoiceState(sessionActiveRef.current ? 'listening' : 'idle');
        }
      } catch (err: any) {
        console.warn('[Laura AI Voice Turn Fallback Error]:', err);
        const rawMsg = String(err?.message || '');
        const cleanMsg =
          rawMsg.includes('"code":429') || rawMsg.includes('RESOURCE_EXHAUSTED')
            ? 'Limite temporário de requisições atingido. Aguarde alguns segundos e tente novamente.'
            : rawMsg.startsWith('{') || !rawMsg
            ? 'Não foi possível processar a fala agora. Tente novamente.'
            : rawMsg;
        setErrorMessage(cleanMsg);
        setVoiceState(sessionActiveRef.current ? 'listening' : 'idle');
      } finally {
        isProcessingFallbackRef.current = false;
      }
    },
    [applyClientActions, playWavBase64, speakWithOriginalLauraVoice]
  );

  // Open or reconnect Live WebSocket without tearing down the active microphone stream
  const openLiveWebSocket = useCallback(() => {
    if (manualDisconnectRef.current || !sessionActiveRef.current) return;
    if (
      wsRef.current &&
      (wsRef.current.readyState === WebSocket.OPEN ||
        wsRef.current.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/api/live`;

    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      console.log('[Laura AI Client] WebSocket de voz conectado!');
      reconnectAttemptRef.current = 0;
      setIsReconnecting(false);
      setErrorMessage(null);
      setConnectionState('connected');
      setVoiceState((curr) => (curr === 'speaking' ? curr : 'listening'));
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);

        if (data.type === 'ready') {
          setConnectionState('connected');
          setIsReconnecting(false);
          setVoiceState((curr) => (curr === 'speaking' ? curr : 'listening'));
        } else if (data.type === 'audio' && data.data) {
          liveTurnRespondedRef.current = true;
          setErrorMessage(null);
          if (turnWatchdogRef.current) {
            clearTimeout(turnWatchdogRef.current);
            turnWatchdogRef.current = null;
          }
          if (thinkingRecoveryTimerRef.current) {
            clearTimeout(thinkingRecoveryTimerRef.current);
            thinkingRecoveryTimerRef.current = null;
          }
          playAudioChunk(data.data);
        } else if (data.type === 'interrupted') {
          liveAsstTurnOpenRef.current = false;
          if (thinkingRecoveryTimerRef.current) {
            clearTimeout(thinkingRecoveryTimerRef.current);
            thinkingRecoveryTimerRef.current = null;
          }
          stopAudioPlayback();
        } else if (data.type === 'transcript_user' && data.text) {
          liveTurnRespondedRef.current = true;
          if (turnWatchdogRef.current) {
            clearTimeout(turnWatchdogRef.current);
            turnWatchdogRef.current = null;
          }
          setLiveUserInterim('');
          const shouldAppend = liveUserTurnOpenRef.current;
          liveUserTurnOpenRef.current = true;
          setMessages((prev) => {
            const last = prev[prev.length - 1];
            if (shouldAppend && last && last.role === 'user' && last.isVoice) {
              return [
                ...prev.slice(0, -1),
                { ...last, text: `${last.text} ${data.text}`.trim() },
              ];
            }
            return [
              ...prev,
              {
                id: `usr_${Date.now()}`,
                role: 'user',
                text: data.text,
                timestamp: new Date(),
                isVoice: true,
              },
            ];
          });
        } else if (data.type === 'transcript_assistant' && data.text) {
          liveTurnRespondedRef.current = true;
          if (turnWatchdogRef.current) {
            clearTimeout(turnWatchdogRef.current);
            turnWatchdogRef.current = null;
          }
          if (thinkingRecoveryTimerRef.current) {
            clearTimeout(thinkingRecoveryTimerRef.current);
            thinkingRecoveryTimerRef.current = null;
          }
          liveUserTurnOpenRef.current = false;
          setLiveSpokenText((prev) => `${prev} ${data.text}`.trim());
          const shouldAppend = liveAsstTurnOpenRef.current;
          liveAsstTurnOpenRef.current = true;
          setMessages((prev) => {
            const last = prev[prev.length - 1];
            if (shouldAppend && last && last.role === 'assistant' && last.isVoice) {
              return [
                ...prev.slice(0, -1),
                { ...last, text: `${last.text} ${data.text}`.trim() },
              ];
            }
            return [
              ...prev,
              {
                id: `asst_${Date.now()}`,
                role: 'assistant',
                text: data.text,
                timestamp: new Date(),
                isVoice: true,
              },
            ];
          });
        } else if (data.type === 'navigate_tab') {
          if (data.tab && onNavigateToTab) {
            if (data.tab === 'laura_ai') {
              onNavigateToTab(data.tab);
            } else if (showToast) {
              showToast(`Comando recebido (${data.tab}) — mantendo você na conversa por voz com a Laura AI.`);
            }
          }
        } else if (data.type === 'batch_generated') {
          if (data.batch?.signalsText) {
            window.dispatchEvent(
              new CustomEvent('laura-load-signals', {
                detail: { text: data.batch.signalsText },
              })
            );
            if (showToast) showToast('Lista de 1 hora gerada e enviada ao WhatsApp!');
          }
        } else if (data.type === 'correction_sent') {
          if (showToast) showToast('Correção Brava oficial enviada ao grupo do WhatsApp!');
        } else if (data.type === 'tool_execution') {
          liveTurnRespondedRef.current = true;
          if (turnWatchdogRef.current) {
            clearTimeout(turnWatchdogRef.current);
            turnWatchdogRef.current = null;
          }
          setVoiceState('thinking');
          const toolLabels: Record<string, string> = {
            navigateToTab: `Navegando para a aba ${data.args?.tab}...`,
            generateAndSend1HourSignals: 'Gerando lista de 1 hora e enviando ao WhatsApp...',
            auditAndSendCorrectionToGroup: 'Executando Correção Brava e enviando ao WhatsApp...',
            sendHourlyReportToGroup: 'Enviando relatório horário de 10x ao WhatsApp...',
            getAviatorRoomStatus: 'Consultando leituras em tempo real das 3 salas BRABOBET...',
            getBestRoomRecommendation: 'Calculando qual sala tem maior probabilidade de 5x+ e Rosas (10x+)...',
            getGoldenWindows: 'Consultando Horários de Ouro das 24 horas...',
            auditSignals: 'Auditando horários de sinais contra histórico oficial...',
            getStrategy30xAndMaximaAnalysis: 'Analisando estratégia +30 e máximas ao vivo...',
            getMultiplierIntervalSequence: 'Analisando sequência e intervalo em minutos de 5x+ e 10x+...',
            backtestCustomStrategyLast2Hours: 'Testando sua estratégia nas rodadas reais das últimas 2 horas...',
            get100xMasterProjection: 'Calculando melhores horários e gráfico para velas acima de 100x...',
            getPinkRainWindows: 'Mapeando janelas certeiras de Chuva de Velas Rosas (10x+)...',
            getCurrentHourBestMinutesList: 'Montando lista oficial dos melhores minutos da hora atual...',
          };
          setLastToolAction(toolLabels[data.name] || `Executando: ${data.name}`);
          setTimeout(() => setLastToolAction(null), 4000);
        } else if (data.type === 'turn_complete') {
          liveUserTurnOpenRef.current = false;
          liveAsstTurnOpenRef.current = false;
          liveTurnRespondedRef.current = true;
          serverTurnCompleteRef.current = true;
          if (thinkingRecoveryTimerRef.current) {
            clearTimeout(thinkingRecoveryTimerRef.current);
            thinkingRecoveryTimerRef.current = null;
          }
          if (activeSourcesRef.current.length === 0) {
            echoCooldownUntilRef.current = performance.now() + 450;
            if (playbackTailTimerRef.current) {
              window.clearTimeout(playbackTailTimerRef.current);
            }
            playbackTailTimerRef.current = window.setTimeout(() => {
              playbackTailTimerRef.current = null;
              if (activeSourcesRef.current.length === 0) {
                notifyServerPlaybackState(false);
                setVoiceState(sessionActiveRef.current ? 'listening' : 'idle');
                setLiveSpokenText('');
              }
            }, 220);
          }
        } else if (data.type === 'closed') {
          // Gemini upstream closed; let ws.onclose schedule auto-reconnect if active
          if (ws.readyState === WebSocket.OPEN) {
            ws.close();
          }
        } else if (data.type === 'error') {
          console.warn('[Laura AI Live Error Msg]:', data.error);
          const rawErr = String(data.error || '');
          const cleanErr =
            rawErr.includes('"code":429') || rawErr.includes('RESOURCE_EXHAUSTED')
              ? 'Limite temporário de requisições atingido. Aguarde alguns segundos e clique em Reconectar.'
              : rawErr.startsWith('{') || !rawErr
              ? 'Instabilidade temporária na sessão de voz.'
              : rawErr;
          setErrorMessage(cleanErr);
        }
      } catch (e) {
        console.error('Erro ao ler mensagem do WebSocket:', e);
      }
    };

    ws.onerror = (err) => {
      console.error('[Laura AI WS Error]:', err);
    };

    ws.onclose = () => {
      if (wsRef.current === ws) {
        wsRef.current = null;
      }
      if (manualDisconnectRef.current || !sessionActiveRef.current) {
        setConnectionState('disconnected');
        setVoiceState('idle');
        setIsReconnecting(false);
        return;
      }

      // Automatic reconnection preserving active mic stream
      if (reconnectAttemptRef.current < 6) {
        const delayMs = Math.min(8000, 900 * Math.pow(2, reconnectAttemptRef.current));
        reconnectAttemptRef.current += 1;
        setIsReconnecting(true);
        setConnectionState('connecting');
        if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = window.setTimeout(() => {
          reconnectTimerRef.current = null;
          openLiveWebSocket();
        }, delayMs);
      } else {
        setIsReconnecting(false);
        setConnectionState('error');
        setErrorMessage('Conexão de voz interrompida após várias tentativas. Clique em Tentar Novamente.');
      }
    };
  }, [notifyServerPlaybackState, onNavigateToTab, playAudioChunk, showToast, stopAudioPlayback]);

  // Helper to commit a captured utterance to Gemini Live + automatic fallback watchdog
  const submitCapturedUtterance = useCallback(
    (capturedChunks: Int16Array[]) => {
      if (capturedChunks.length < 2) return;
      const turnId = ++turnSeqRef.current;
      liveTurnRespondedRef.current = false;
      liveUserTurnOpenRef.current = false;
      liveAsstTurnOpenRef.current = false;
      setLiveUserInterim('');
      setVoiceState('thinking');

      if (turnWatchdogRef.current) {
        clearTimeout(turnWatchdogRef.current);
        turnWatchdogRef.current = null;
      }
      if (thinkingRecoveryTimerRef.current) {
        clearTimeout(thinkingRecoveryTimerRef.current);
        thinkingRecoveryTimerRef.current = null;
      }

      // Upper recovery guard so UI never stays stuck in PROCESSANDO
      thinkingRecoveryTimerRef.current = window.setTimeout(() => {
        thinkingRecoveryTimerRef.current = null;
        if (voiceStateRef.current === 'thinking') {
          setVoiceState(sessionActiveRef.current ? 'listening' : 'idle');
        }
      }, 15000);

      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'audio_end' }));

        // Safety watchdog: wait 6.5s so mobile Live WS + tools finish smoothly without overlapping fallback
        turnWatchdogRef.current = window.setTimeout(() => {
          turnWatchdogRef.current = null;
          if (turnSeqRef.current === turnId && !liveTurnRespondedRef.current) {
            processFallbackVoiceTurn(turnId, capturedChunks, '');
          }
        }, 6500);
      } else {
        processFallbackVoiceTurn(turnId, capturedChunks, '');
      }
    },
    [processFallbackVoiceTurn]
  );

  // Connect Microphone + AudioContexts + Voice Pipeline (synchronous AudioContext activation inside click gesture!)
  const startVoiceSession = async (overrideDeviceId?: string) => {
    if (isConnectingRef.current) return;
    isConnectingRef.current = true;

    const targetDeviceId = typeof overrideDeviceId === 'string' ? overrideDeviceId : selectedDeviceId;

    manualDisconnectRef.current = false;
    reconnectAttemptRef.current = 0;
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }

    setErrorMessage(null);
    setMicPermissionError(null);
    setSilentMicWarning(null);
    setShowMicWelcomePrompt(false);
    setIsReconnecting(false);
    setConnectionState('connecting');

    // 0. Synchronously create & resume BOTH Output and Input AudioContexts at native rate BEFORE any await!
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!outputAudioCtxRef.current || outputAudioCtxRef.current.state === 'closed') {
      try {
        outputAudioCtxRef.current = new AudioCtx({ latencyHint: 'playback' });
      } catch {
        outputAudioCtxRef.current = new AudioCtx();
      }
      outputAnalyserRef.current = null;
    }
    outputAudioCtxRef.current.resume().catch(() => {});
    primeOutputAudioRoute();

    if (inputAudioCtxRef.current && inputAudioCtxRef.current.state !== 'closed') {
      try {
        inputAudioCtxRef.current.close().catch(() => {});
      } catch (e) {}
    }
    const inputCtx = new AudioCtx();
    inputAudioCtxRef.current = inputCtx;
    inputCtx.resume().catch(() => {});

    // 1. Request microphone directly inside user gesture
    let stream: MediaStream | null = null;
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Seu navegador não possui suporte a captura de áudio via microfone.');
      }

      const audioConstraints: MediaTrackConstraints = {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      };
      if (targetDeviceId) {
        audioConstraints.deviceId = { exact: targetDeviceId };
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
      } catch (constraintErr) {
        console.warn('Fallback para getUserMedia básico:', constraintErr);
        stream = await navigator.mediaDevices.getUserMedia({
          audio: targetDeviceId ? { deviceId: { ideal: targetDeviceId } } : true,
        });
      }
    } catch (micErr: any) {
      console.warn('Erro ao solicitar permissão de microfone:', micErr);
      isConnectingRef.current = false;
      sessionActiveRef.current = false;
      inputCtx.close().catch(() => {});
      inputAudioCtxRef.current = null;
      setConnectionState('disconnected');
      setVoiceState('idle');

      let explanation = 'Permissão de microfone bloqueada pelo navegador.';
      if (micErr.name === 'NotAllowedError' || micErr.name === 'PermissionDeniedError') {
        explanation =
          'Permissão de microfone negada. Clique no ícone de cadeado (🔒) ao lado do endereço do site no seu navegador, mude "Microfone" para "Permitir" e clique em "Autorizar Microfone & Tentar Novamente".';
      } else if (micErr.name === 'NotFoundError' || micErr.name === 'DevicesNotFoundError') {
        explanation =
          'Nenhum microfone foi detectado no seu dispositivo. Conecte um microfone ou fone de ouvido para falar com a Laura AI.';
      } else if (micErr.name === 'NotReadableError' || micErr.name === 'TrackStartError') {
        explanation =
          'O microfone está em uso por outro aplicativo ou bloqueado pelo sistema operacional. Feche outros programas que usam o microfone e tente novamente.';
      }

      setMicPermissionError(explanation);
      return;
    }

    // Refresh device labels now that mic permission is granted
    refreshAudioDevices();
    const activeTrack = stream.getAudioTracks()[0];
    const activeSettings = activeTrack?.getSettings?.();
    if (activeSettings?.deviceId && !targetDeviceId) {
      setSelectedDeviceId(activeSettings.deviceId);
    }

    mediaStreamRef.current = stream;
    sessionActiveRef.current = true;

    // Handle hardware mic disconnection gracefully
    stream.getAudioTracks().forEach((track) => {
      track.enabled = true;
      track.onmute = () => {
        if (sessionActiveRef.current && !manualDisconnectRef.current) {
          setSilentMicWarning(
            'Microfone silenciado pelo sistema ou outro aplicativo. Verifique o volume de entrada ou selecione outro dispositivo.'
          );
        }
      };
      track.onunmute = () => setSilentMicWarning(null);
      track.onended = () => {
        if (!manualDisconnectRef.current && sessionActiveRef.current) {
          setErrorMessage('O microfone foi desconectado ou interrompido pelo sistema.');
          disconnectVoiceSession();
        }
      };
    });

    // 2. Wire Output Analyser + Input AudioWorklet (with ScriptProcessor fallback)
    try {
      await ensureOutputAudioReady();
      // Re-prime output route after getUserMedia (iOS Safari resets AVAudioSession when mic activates)
      primeOutputAudioRoute();
      if (inputCtx.state === 'suspended') {
        await inputCtx.resume();
      }
      inputCtx.onstatechange = () => {
        if (sessionActiveRef.current && !manualDisconnectRef.current && inputCtx.state === 'suspended') {
          inputCtx.resume().catch(() => {});
        }
      };

      const source = inputCtx.createMediaStreamSource(stream);
      const inputAnalyser = inputCtx.createAnalyser();
      inputAnalyser.fftSize = 256;
      const silentGain = inputCtx.createGain();
      silentGain.gain.value = 0; // Keep WebAudio graph pulling frames silently without feedback

      mediaSourceNodeRef.current = source;
      inputAnalyserRef.current = inputAnalyser;
      silentSinkNodeRef.current = silentGain;

      // Reset VAD & diagnostics state
      noiseFloorRef.current = 0.0022;
      isUserSpeakingRef.current = false;
      speechConfirmedRef.current = false;
      speechConfirmFramesRef.current = 0;
      pendingSpeechChunksRef.current = [];
      manualHoldTalkingRef.current = false;
      sentPreRollForUtteranceRef.current = false;
      bargeInFramesRef.current = 0;
      holdChunksRef.current = [];
      zeroSampleFramesRef.current = 0;
      lastAudioLevelUiRef.current = 0;
      lastMeterUpdateMsRef.current = 0;
      preRollBufferRef.current = [];
      rollingAudioRef.current = [];
      utteranceChunksRef.current = [];

      // Frame handler shared by AudioWorkletNode and ScriptProcessorNode fallback
      const handleInputAudioFrame = (inputData: Float32Array) => {
        if (!sessionActiveRef.current || isMutedRef.current) {
          if (lastAudioLevelUiRef.current !== 0) {
            lastAudioLevelUiRef.current = 0;
            setAudioLevel(0);
          }
          return;
        }

        // Compute RMS & peak amplitude
        let sum = 0;
        let peak = 0;
        for (let i = 0; i < inputData.length; i++) {
          const v = inputData[i];
          const av = v < 0 ? -v : v;
          if (av > peak) peak = av;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / inputData.length);

        // Silent / dead-device diagnostic detector (if mic delivers exact zeros continuously)
        if (peak < 0.00001) {
          zeroSampleFramesRef.current += 1;
          if (zeroSampleFramesRef.current === 45) {
            setSilentMicWarning(
              'Nenhum som detectado no microfone selecionado (entrada zerada/muda). Tente selecionar outro microfone acima ou aumentar o ganho do microfone.'
            );
          }
        } else {
          if (zeroSampleFramesRef.current >= 45) {
            setSilentMicWarning(null);
          }
          zeroSampleFramesRef.current = 0;
        }

        const nowMs = performance.now();

        // Throttle UI mic-meter updates to ~9fps so Android/iOS React never stutters during audio playback
        if (nowMs - lastMeterUpdateMsRef.current >= 110) {
          lastMeterUpdateMsRef.current = nowMs;
          const meterLevel =
            rms > 0.00015
              ? Math.min(100, Math.round(Math.pow(Math.min(1, rms * 22), 0.52) * 100))
              : 0;
          if (
            Math.abs(meterLevel - lastAudioLevelUiRef.current) >= 3 ||
            (meterLevel === 0 && lastAudioLevelUiRef.current !== 0)
          ) {
            lastAudioLevelUiRef.current = meterLevel;
            setAudioLevel(meterLevel);
          }
        }

        const hasLivePlayback =
          activeSourcesRef.current.length > 0 ||
          isSpeakingTTSRef.current ||
          !serverTurnCompleteRef.current;
        const isAssistantSpeaking =
          (voiceStateRef.current === 'speaking' || isSpeakingTTSRef.current || hasLivePlayback) &&
          hasLivePlayback;
        const inEchoCooldown = nowMs < echoCooldownUntilRef.current;

        // Bulletproof mobile echo shield: NEVER let phone speaker echo interrupt Laura mid-sentence!
        if ((isAssistantSpeaking || inEchoCooldown) && !manualHoldTalkingRef.current) {
          if (preRollBufferRef.current.length > 0) {
            preRollBufferRef.current = [];
          }
          sentPreRollForUtteranceRef.current = false;

          // On Android/iOS, rely on the explicit "Parar Fala & Voltar" / "Interromper" / "Segurar p/ Falar" buttons
          // so loud speaker audio NEVER cuts Laura's projections mid-phrase.
          if (isMobileDeviceRef.current || inEchoCooldown) {
            bargeInFramesRef.current = 0;
            return;
          }

          // On desktop, require sustained loud user speech (~210ms) before auto-barge-in
          if (rms >= 0.095) {
            bargeInFramesRef.current += 1;
            if (bargeInFramesRef.current < 5) {
              return;
            }
            bargeInFramesRef.current = 0;
            stopAudioPlayback();
            if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
              wsRef.current.send(JSON.stringify({ type: 'interrupt' }));
            }
          } else {
            bargeInFramesRef.current = 0;
            return;
          }
        } else {
          bargeInFramesRef.current = 0;
        }

        // Strict speech gate: NEVER stream idle noise, clicks, taps or room hum to Gemini Live.
        // Laura stays 100% quiet until sustained human voice (~210ms) or explicit Hold-to-Talk is detected.
        const speechThreshold = Math.max(0.0115, Math.min(0.034, noiseFloorRef.current * 3.1));
        const inSpeechOrHangover =
          manualHoldTalkingRef.current ||
          rms >= speechThreshold ||
          (speechConfirmedRef.current && nowMs - lastSpeechAtRef.current <= 850);

        if (!inSpeechOrHangover) {
          // Discard unconfirmed brief noise transients locally — zero bytes sent to Gemini Live
          if (!speechConfirmedRef.current) {
            speechConfirmFramesRef.current = 0;
            pendingSpeechChunksRef.current = [];
            isUserSpeakingRef.current = false;
          }

          // Keep tiny 3-chunk pre-roll locally (~125ms) so first syllable is never clipped
          const prePcm = downsampleTo16k(inputData, inputCtx.sampleRate, 16000, 1.0);
          preRollBufferRef.current.push(prePcm);
          if (preRollBufferRef.current.length > 3) {
            preRollBufferRef.current.shift();
          }
          sentPreRollForUtteranceRef.current = false;

          // Calibrate slow ambient noise floor when quiet
          if (!isUserSpeakingRef.current && rms < 0.022) {
            noiseFloorRef.current = Math.max(
              0.0018,
              Math.min(0.011, noiseFloorRef.current * 0.94 + rms * 0.06)
            );
          }

          if (speechConfirmedRef.current && nowMs - lastSpeechAtRef.current > 900) {
            const speechDuration = lastSpeechAtRef.current - speechStartAtRef.current;
            const capturedChunks = utteranceChunksRef.current;
            isUserSpeakingRef.current = false;
            speechConfirmedRef.current = false;
            speechConfirmFramesRef.current = 0;
            pendingSpeechChunksRef.current = [];
            setIsCapturingSpeech(false);
            utteranceChunksRef.current = [];

            if (speechDuration >= 360 && capturedChunks.length >= 5) {
              submitCapturedUtterance(capturedChunks);
            }
          }
          return;
        }

        // Active sound above threshold: apply soft speech AGC and downsample to 16kHz PCM
        const speechGain = rms > 0.0005 && rms < 0.09 ? Math.min(4.2, 0.11 / rms) : 1.0;
        const pcm16 = downsampleTo16k(inputData, inputCtx.sampleRate, 16000, speechGain);

        rollingAudioRef.current.push(pcm16);
        if (rollingAudioRef.current.length > 64) {
          rollingAudioRef.current.shift();
        }

        if (manualHoldTalkingRef.current) {
          holdChunksRef.current.push(pcm16);
          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            if (!sentPreRollForUtteranceRef.current) {
              sentPreRollForUtteranceRef.current = true;
              for (const preChunk of preRollBufferRef.current) {
                wsRef.current.send(
                  JSON.stringify({
                    type: 'audio',
                    data: pcm16ToBase64(preChunk),
                    force: true,
                  })
                );
              }
            }
            wsRef.current.send(
              JSON.stringify({
                type: 'audio',
                data: pcm16ToBase64(pcm16),
                force: true,
              })
            );
          }
          return;
        }

        // Voice confirmation stage (~5 sustained speech frames ≈ 210ms) before waking Laura AI
        if (rms >= speechThreshold) {
          lastSpeechAtRef.current = nowMs;
          if (!speechConfirmedRef.current) {
            if (speechConfirmFramesRef.current === 0) {
              speechStartAtRef.current = nowMs;
              pendingSpeechChunksRef.current = [];
            }
            speechConfirmFramesRef.current += 1;
            pendingSpeechChunksRef.current.push(pcm16);

            if (speechConfirmFramesRef.current >= 5) {
              speechConfirmedRef.current = true;
              isUserSpeakingRef.current = true;
              setIsCapturingSpeech(true);
              utteranceChunksRef.current = [
                ...preRollBufferRef.current,
                ...pendingSpeechChunksRef.current,
              ];

              // Flush pre-roll + confirmed onset chunks to Gemini Live now that real speech is verified
              if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                sentPreRollForUtteranceRef.current = true;
                for (const preChunk of preRollBufferRef.current) {
                  wsRef.current.send(
                    JSON.stringify({
                      type: 'audio',
                      data: pcm16ToBase64(preChunk),
                      force: false,
                    })
                  );
                }
                for (const onsetChunk of pendingSpeechChunksRef.current) {
                  wsRef.current.send(
                    JSON.stringify({
                      type: 'audio',
                      data: pcm16ToBase64(onsetChunk),
                      force: false,
                    })
                  );
                }
              }
              pendingSpeechChunksRef.current = [];
            }
            return;
          } else {
            if (utteranceChunksRef.current.length < 320) {
              utteranceChunksRef.current.push(pcm16);
            }
          }
        } else if (speechConfirmedRef.current) {
          if (utteranceChunksRef.current.length < 320) {
            utteranceChunksRef.current.push(pcm16);
          }
        }

        // Stream subsequent frames of already-confirmed user speech
        if (speechConfirmedRef.current && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              type: 'audio',
              data: pcm16ToBase64(pcm16),
              force: false,
            })
          );
        }
      };

      // Connect source -> inputAnalyser -> AudioWorklet (or ScriptProcessor fallback) -> silentGain -> destination
      source.connect(inputAnalyser);

      let workletAttached = false;
      if (inputCtx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
        try {
          const workletCode = `
            class LauraMicProcessor extends AudioWorkletProcessor {
              constructor() {
                super();
                this._buf = new Float32Array(2048);
                this._idx = 0;
              }
              process(inputs) {
                const input = inputs[0];
                if (!input || !input[0]) return true;
                const ch = input[0];
                for (let i = 0; i < ch.length; i++) {
                  this._buf[this._idx++] = ch[i];
                  if (this._idx >= this._buf.length) {
                    const copy = new Float32Array(this._buf);
                    this.port.postMessage(copy.buffer, [copy.buffer]);
                    this._idx = 0;
                  }
                }
                return true;
              }
            }
            registerProcessor('laura-mic-processor', LauraMicProcessor);
          `;
          const blob = new Blob([workletCode], { type: 'application/javascript' });
          const blobUrl = URL.createObjectURL(blob);
          workletBlobUrlRef.current = blobUrl;
          await inputCtx.audioWorklet.addModule(blobUrl);

          if (!sessionActiveRef.current || manualDisconnectRef.current) {
            return;
          }

          const workletNode = new AudioWorkletNode(inputCtx, 'laura-mic-processor', {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            channelCount: 1,
          });
          workletNode.port.onmessage = (ev) => {
            if (ev.data instanceof ArrayBuffer) {
              handleInputAudioFrame(new Float32Array(ev.data));
            }
          };
          workletNodeRef.current = workletNode;
          inputAnalyser.connect(workletNode);
          workletNode.connect(silentGain);
          silentGain.connect(inputCtx.destination);
          workletAttached = true;
        } catch (workletErr) {
          console.warn('AudioWorklet indisponível, usando ScriptProcessorNode fallback:', workletErr);
        }
      }

      if (!workletAttached) {
        const processor = inputCtx.createScriptProcessor(2048, 1, 1);
        processorNodeRef.current = processor;
        processor.onaudioprocess = (e) => {
          handleInputAudioFrame(e.inputBuffer.getChannelData(0));
        };
        inputAnalyser.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(inputCtx.destination);
      }

      setVoiceState('listening');
      openLiveWebSocket();

      if (showToast) showToast('Microfone conectado! Pode falar normalmente com a Laura.');
    } catch (err: any) {
      console.error('Erro ao inicializar sistema de voz:', err);
      setErrorMessage(err?.message || 'Falha ao iniciar captura e conexão de voz.');
      setConnectionState('error');
    } finally {
      isConnectingRef.current = false;
    }
  };

  // Switch microphone device seamlessly during or before a session
  const handleSelectMicDevice = async (newDeviceId: string) => {
    setSelectedDeviceId(newDeviceId);
    if (sessionActiveRef.current) {
      disconnectVoiceSession();
      setTimeout(() => {
        startVoiceSession(newDeviceId);
      }, 150);
    }
  };

  // Optional Hold-to-Talk manual trigger for loud rooms or stubborn devices
  const handleStartHoldTalk = () => {
    if (!sessionActiveRef.current || isMutedRef.current) return;
    stopAudioPlayback();
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'interrupt' }));
    }
    manualHoldTalkingRef.current = true;
    sentPreRollForUtteranceRef.current = false;
    holdChunksRef.current = [...preRollBufferRef.current];
    setIsHoldTalking(true);
    setIsCapturingSpeech(true);
  };

  const handleStopHoldTalk = () => {
    if (!manualHoldTalkingRef.current) return;
    manualHoldTalkingRef.current = false;
    setIsHoldTalking(false);
    setIsCapturingSpeech(false);
    const chunks = holdChunksRef.current;
    holdChunksRef.current = [];
    if (chunks.length >= 2) {
      submitCapturedUtterance(chunks);
    }
  };

  // Disconnect Voice Session cleanly
  const disconnectVoiceSession = () => {
    manualDisconnectRef.current = true;
    sessionActiveRef.current = false;
    isUserSpeakingRef.current = false;
    speechConfirmedRef.current = false;
    speechConfirmFramesRef.current = 0;
    pendingSpeechChunksRef.current = [];
    manualHoldTalkingRef.current = false;
    sentPreRollForUtteranceRef.current = false;
    lastPlaybackNotifiedRef.current = false;
    serverTurnCompleteRef.current = true;
    echoCooldownUntilRef.current = 0;
    holdChunksRef.current = [];
    setIsHoldTalking(false);
    setIsCapturingSpeech(false);
    setIsReconnecting(false);
    setSilentMicWarning(null);

    if (playbackTailTimerRef.current) {
      window.clearTimeout(playbackTailTimerRef.current);
      playbackTailTimerRef.current = null;
    }
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (turnWatchdogRef.current) {
      clearTimeout(turnWatchdogRef.current);
      turnWatchdogRef.current = null;
    }
    if (thinkingRecoveryTimerRef.current) {
      clearTimeout(thinkingRecoveryTimerRef.current);
      thinkingRecoveryTimerRef.current = null;
    }
    if (meterTimerRef.current) {
      clearInterval(meterTimerRef.current);
      meterTimerRef.current = null;
    }

    stopAudioPlayback();

    if (workletNodeRef.current) {
      try {
        workletNodeRef.current.port.onmessage = null;
        workletNodeRef.current.disconnect();
      } catch (e) {}
      workletNodeRef.current = null;
    }
    if (workletBlobUrlRef.current) {
      try {
        URL.revokeObjectURL(workletBlobUrlRef.current);
      } catch (e) {}
      workletBlobUrlRef.current = null;
    }
    if (mediaSourceNodeRef.current) {
      try {
        mediaSourceNodeRef.current.disconnect();
      } catch (e) {}
      mediaSourceNodeRef.current = null;
    }
    if (inputAnalyserRef.current) {
      try {
        inputAnalyserRef.current.disconnect();
      } catch (e) {}
      inputAnalyserRef.current = null;
    }
    if (processorNodeRef.current) {
      try {
        processorNodeRef.current.onaudioprocess = null;
        processorNodeRef.current.disconnect();
      } catch (e) {}
      processorNodeRef.current = null;
    }
    if (silentSinkNodeRef.current) {
      try {
        silentSinkNodeRef.current.disconnect();
      } catch (e) {}
      silentSinkNodeRef.current = null;
    }
    if (inputAudioCtxRef.current) {
      inputAudioCtxRef.current.close().catch(() => {});
      inputAudioCtxRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => {
        track.onended = null;
        track.onmute = null;
        track.onunmute = null;
        track.stop();
      });
      mediaStreamRef.current = null;
    }
    if (outputAnalyserRef.current) {
      try {
        outputAnalyserRef.current.disconnect();
      } catch (e) {}
      outputAnalyserRef.current = null;
      setAnalyserNode(null);
    }
    if (outputAudioCtxRef.current) {
      outputAudioCtxRef.current.close().catch(() => {});
      outputAudioCtxRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close(1000, 'user_ended');
      } catch (e) {}
      wsRef.current = null;
    }

    setConnectionState('disconnected');
    setVoiceState('idle');
    setAudioLevel(0);
    setLastToolAction(null);
  };

  // User click on "Interromper"
  const handleInterrupt = () => {
    stopAudioPlayback();
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'interrupt' }));
    }
    if (showToast) showToast('Fala da Laura AI interrompida.');
  };

  return (
    <div className="w-full flex flex-col items-center justify-center">
      {/* JANELA ÚNICA E CENTRALIZADA DA LAURA AI (RESPONSIVA PARA ANDROID E DESKTOP) */}
      <div className="w-full max-w-[480px] mx-auto">
        <div className="bg-gradient-to-b from-[#170f30] via-[#110c23] to-[#0c081a] border-2 border-pink-500/45 rounded-3xl p-4 sm:p-5 shadow-[0_0_32px_rgba(236,72,153,0.2)] flex flex-col justify-between gap-4">
          {/* Compact Voice Header & Live Status */}
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-purple-900/50">
            <div>
              <h2 className="text-base sm:text-lg font-black text-white flex items-center gap-2">
                <span>Laura AI</span>
              </h2>
              <p className="text-[11px] text-slate-400">
                Pergunte por voz — ela só responde quando você perguntar
              </p>
            </div>

            <div>
              {voiceState === 'speaking' || isSpeakingTTS ? (
                <span className="px-2.5 py-1 rounded-full bg-pink-950 border border-pink-500 text-pink-300 font-black text-[11px] animate-pulse flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5 text-pink-400 animate-bounce" />
                  RESPONDENDO
                </span>
              ) : voiceState === 'thinking' ? (
                <span className="px-2.5 py-1 rounded-full bg-amber-950 border border-amber-500 text-amber-300 font-black text-[11px] animate-pulse flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400 animate-spin" />
                  PROCESSANDO
                </span>
              ) : isReconnecting ? (
                <span className="px-2.5 py-1 rounded-full bg-purple-950 border border-purple-500 text-purple-300 font-bold text-[11px] animate-pulse">
                  Reconectando...
                </span>
              ) : connectionState === 'connected' || voiceState === 'listening' ? (
                <span className="px-2.5 py-1 rounded-full bg-emerald-950 border border-emerald-500 text-emerald-300 font-black text-[11px] flex items-center gap-1.5">
                  <Mic className={`w-3.5 h-3.5 text-emerald-400 ${isCapturingSpeech ? 'animate-ping' : ''}`} />
                  {isMuted ? 'MUTADO' : 'ESCUTANDO'}
                </span>
              ) : connectionState === 'connecting' ? (
                <span className="px-2.5 py-1 rounded-full bg-purple-950 border border-purple-500 text-purple-300 font-bold text-[11px] animate-pulse">
                  Conectando...
                </span>
              ) : (
                <span className="px-2.5 py-1 rounded-full bg-slate-900 border border-slate-700 text-slate-300 font-bold text-[11px]">
                  AGUARDANDO
                </span>
              )}
            </div>
          </div>

          {/* Mensagem imediata ao entrar no app para permitir o microfone em qualquer dispositivo */}
          {showMicWelcomePrompt && connectionState === 'disconnected' && !micPermissionError && (
            <div className="p-3.5 rounded-2xl bg-gradient-to-r from-pink-950/90 via-purple-950/90 to-indigo-950/90 border border-pink-500/60 shadow-lg space-y-2.5">
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-pink-600/30 border border-pink-400/50 flex items-center justify-center shrink-0 mt-0.5">
                  <Mic className="w-4 h-4 text-pink-300 animate-pulse" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-black text-white leading-snug">
                    Permitir microfone para conversar com a Laura AI
                  </p>
                  <p className="text-[11px] text-purple-200/85 leading-relaxed mt-0.5">
                    Toque abaixo para liberar o microfone do seu aparelho e perguntar por voz sobre velas de 100x+ e estratégias ao vivo.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => startVoiceSession()}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-md cursor-pointer transition-all active:scale-95"
                >
                  <Mic className="w-3.5 h-3.5" />
                  <span>Permitir Microfone Agora</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowMicWelcomePrompt(false)}
                  className="py-2.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-bold text-slate-300 cursor-pointer transition-all"
                >
                  Depois
                </button>
              </div>
            </div>
          )}

          {/* Single continuously-mounted Animated Lip-Synced Portrait Stage (transforms into focused spotlight while speaking with ZERO canvas remount stutter on Android & iOS) */}
          <div
            id={isSpeakingFocusOpen ? 'laura-speaking-focus-overlay' : undefined}
            className={
              isSpeakingFocusOpen
                ? 'fixed inset-0 z-50 bg-[#06040e]/95 flex flex-col items-center justify-center p-4 sm:p-6 overflow-y-auto'
                : 'w-full max-w-[380px] mx-auto'
            }
          >
            <div
              className={
                isSpeakingFocusOpen
                  ? 'w-full max-w-[440px] flex flex-col items-center gap-4'
                  : 'w-full'
              }
            >
              {isSpeakingFocusOpen && (
                <div className="flex items-center justify-center gap-2 flex-wrap">
                  <span className="px-3.5 py-1.5 rounded-full bg-pink-600/25 border border-pink-400/70 text-pink-200 font-black text-xs tracking-wider uppercase flex items-center gap-2 shadow-[0_0_24px_rgba(236,72,153,0.4)] animate-pulse">
                    <Volume2 className="w-4 h-4 text-pink-300 animate-bounce" />
                    <span>
                      {activeAlertContext
                        ? `LAURA AI • ${activeAlertContext.roomName} • ${activeAlertContext.targetTime} (BRT)`
                        : 'LAURA AI FALANDO COM VOCÊ'}
                    </span>
                  </span>
                </div>
              )}

              <div
                className={
                  isSpeakingFocusOpen
                    ? 'w-full max-w-[380px] rounded-3xl p-2 bg-gradient-to-b from-pink-500/35 via-purple-600/20 to-indigo-900/30 border-2 border-pink-500/70 shadow-[0_0_48px_rgba(236,72,153,0.4)]'
                    : 'w-full'
                }
              >
                <AviatorProfessorAvatar
                  voiceState={isSpeakingFocusOpen ? 'speaking' : voiceState}
                  connectionState={connectionState}
                  analyserNode={analyserNode}
                  spokenText={liveSpokenText || activeAlertContext?.spokenText || ''}
                  micLevel={audioLevel}
                  isMuted={isMuted}
                  isSpeakingTTS={isSpeakingTTS}
                  ttsCharIndex={ttsCharIndex}
                  ttsActiveText={ttsActiveText || activeAlertContext?.spokenText || ''}
                />
              </div>

              {isSpeakingFocusOpen &&
                (liveSpokenText || ttsActiveText || activeAlertContext?.spokenText) && (
                  <div className="w-full rounded-2xl bg-[#140e2a]/95 border border-purple-700/60 p-3.5 sm:p-4 text-center shadow-2xl space-y-1.5">
                    <p className="text-sm sm:text-base font-bold text-white leading-relaxed">
                      “{liveSpokenText || ttsActiveText || activeAlertContext?.spokenText}”
                    </p>
                    {activeAlertContext?.reason && (
                      <p className="text-[11px] font-mono text-amber-300">
                        {activeAlertContext.reason}
                      </p>
                    )}
                  </div>
                )}

              {isSpeakingFocusOpen && (
                <button
                  type="button"
                  onClick={() => {
                    handleInterrupt();
                    setIsSpeakingFocusOpen(false);
                    setActiveAlertContext(null);
                  }}
                  className="px-5 py-2.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-black font-black text-xs uppercase tracking-wider flex items-center gap-2 shadow-lg cursor-pointer transition-all active:scale-95"
                >
                  <Square className="w-3.5 h-3.5 fill-black" />
                  <span>Parar Fala &amp; Voltar</span>
                </button>
              )}
            </div>
          </div>

          {/* Live Microphone Meter, Device Selector & Tool/Speech Status */}
          {(connectionState === 'connected' || voiceState === 'listening' || liveUserInterim || lastToolAction) && (
            <div className="space-y-2 px-1 text-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                {(connectionState === 'connected' || voiceState === 'listening') && !isMuted && (
                  <div className="flex items-center gap-1.5 bg-[#0e0a1c] px-3 py-1 rounded-full border border-purple-900/60">
                    <span className="text-[10px] text-slate-400 font-mono">
                      {isCapturingSpeech ? 'Captando voz:' : 'Microfone:'}
                    </span>
                    <div className="flex items-center gap-0.5 h-3 w-16">
                      {[1, 2, 3, 4, 5, 6, 7, 8].map((bar) => {
                        const active = audioLevel > (bar - 1) * 11 + 3;
                        return (
                          <div
                            key={bar}
                            className={`w-1 rounded-full transition-all duration-75 ${
                              active ? 'bg-emerald-400 h-3' : 'bg-purple-900/50 h-1'
                            }`}
                          />
                        );
                      })}
                    </div>
                  </div>
                )}

                {audioDevices.length > 0 && (
                  <select
                    aria-label="Selecionar microfone"
                    value={selectedDeviceId}
                    onChange={(e) => handleSelectMicDevice(e.target.value)}
                    className="max-w-[200px] truncate bg-[#0e0a1c] text-[11px] text-slate-300 border border-purple-900/60 rounded-lg px-2 py-1 outline-none focus:border-pink-500 cursor-pointer"
                  >
                    <option value="">Microfone Padrão</option>
                    {audioDevices.map((d, idx) => (
                      <option key={d.deviceId || idx} value={d.deviceId}>
                        {d.label || `Microfone ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {(liveUserInterim || lastToolAction) && (
                <div className="flex items-center gap-2 flex-wrap">
                  {liveUserInterim && (
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-950/70 text-emerald-200 border border-emerald-700/60 text-[11px] max-w-full truncate">
                      🎙️ &ldquo;{liveUserInterim}&rdquo;
                    </span>
                  )}

                  {lastToolAction && (
                    <span className="px-2.5 py-0.5 rounded-full bg-indigo-950 text-indigo-300 border border-indigo-700/60 font-mono text-[11px] flex items-center gap-1 animate-pulse">
                      <Radio className="w-3 h-3 text-indigo-400" />
                      {lastToolAction}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Voice-Only Action Controls */}
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-purple-900/40 text-xs flex-wrap">
            {connectionState === 'disconnected' || connectionState === 'error' ? (
              <div className="flex items-center gap-2 w-full">
                <button
                  type="button"
                  onClick={() => startVoiceSession()}
                  className="flex-1 py-3 px-4 rounded-2xl bg-gradient-to-r from-pink-600 via-purple-600 to-indigo-600 hover:from-pink-500 hover:to-indigo-500 text-white font-black uppercase tracking-wider flex items-center justify-center gap-2 shadow-xl shadow-pink-950/70 cursor-pointer transition-all hover:scale-[1.01] active:scale-95"
                >
                  <Mic className="w-4 h-4 text-white" />
                  <span>Iniciar Conversa por Voz</span>
                </button>
                {isSpeakingTTS && (
                  <button
                    type="button"
                    onClick={handleInterrupt}
                    className="py-3 px-4 rounded-2xl bg-amber-500 hover:bg-amber-400 text-black font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-all"
                  >
                    <Square className="w-4 h-4 fill-black" />
                    <span>Parar</span>
                  </button>
                )}
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setIsMuted((prev) => !prev)}
                  className={`py-2.5 px-3 rounded-xl font-bold flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                    isMuted
                      ? 'bg-amber-950/80 border-amber-500/70 text-amber-200'
                      : 'bg-emerald-950/70 border-emerald-500/50 text-emerald-200 hover:bg-emerald-900/60'
                  }`}
                >
                  {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  <span>{isMuted ? 'Mutado' : 'Mic Ativo'}</span>
                </button>

                {!isMuted && (
                  <button
                    type="button"
                    onPointerDown={handleStartHoldTalk}
                    onPointerUp={handleStopHoldTalk}
                    onPointerLeave={handleStopHoldTalk}
                    onPointerCancel={handleStopHoldTalk}
                    className={`flex-1 py-2.5 px-3 rounded-xl font-black flex items-center justify-center gap-1.5 border transition-all cursor-pointer select-none ${
                      isHoldTalking
                        ? 'bg-pink-600 border-pink-400 text-white shadow-lg shadow-pink-900/60 scale-[0.98]'
                        : 'bg-purple-950/80 border-purple-600/60 text-purple-200 hover:bg-purple-900/70'
                    }`}
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>{isHoldTalking ? 'Solte para Enviar' : 'Segurar p/ Falar'}</span>
                  </button>
                )}

                {voiceState === 'speaking' && (
                  <button
                    type="button"
                    onClick={handleInterrupt}
                    className="py-2.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-black flex items-center gap-1.5 cursor-pointer transition-all"
                  >
                    <Square className="w-3.5 h-3.5 fill-black" />
                    <span>Interromper</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={disconnectVoiceSession}
                  className="py-2.5 px-3 rounded-xl bg-rose-950/90 hover:bg-rose-900 border border-rose-700/60 text-rose-200 font-bold cursor-pointer transition-all"
                >
                  Encerrar
                </button>
              </>
            )}
          </div>

          {/* Silent / Zeroed Microphone Hardware Diagnostic Warning */}
          {silentMicWarning && (
            <div className="p-3 rounded-2xl bg-amber-950/75 border border-amber-500/60 text-xs text-amber-100 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <p className="leading-relaxed">{silentMicWarning}</p>
            </div>
          )}

          {/* Microphone Permission Error Recovery (Voice Only) */}
          {micPermissionError && (
            <div className="p-3.5 rounded-2xl bg-[#2a1322] border border-pink-500/70 text-xs text-pink-100 space-y-2.5">
              <div className="flex items-start gap-2.5">
                <MicOff className="w-4 h-4 text-pink-300 shrink-0 mt-0.5" />
                <p className="text-pink-200/90 leading-relaxed">{micPermissionError}</p>
              </div>
              <button
                type="button"
                onClick={() => startVoiceSession()}
                className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>Autorizar Microfone & Tentar Novamente</span>
              </button>
            </div>
          )}

          {/* Voice Connection Error Alert */}
          {errorMessage && (
            <div className="p-3 rounded-2xl bg-rose-950/80 border border-rose-700/70 text-xs text-rose-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span className="truncate">{errorMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => startVoiceSession()}
                className="px-3 py-1 rounded-xl bg-rose-900 hover:bg-rose-800 text-white font-bold text-xs shrink-0 cursor-pointer"
              >
                Reconectar
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
