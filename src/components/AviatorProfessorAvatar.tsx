import React, { useEffect, useRef, useState } from 'react';
import { LauraConnectionState, LauraVoiceState } from '../types';

export const PROFESSOR_PORTRAIT_URL =
  '/assets/aistudio/image__3__a315204a.png';

// Virtual coordinate space (1024x1536) onto which the source portrait is normalized once
const SRC_W = 1024;
const SRC_H = 1536;

// Module-level cache of pre-baked rigged layers so iOS/Android never re-allocate ~30MB of offscreen canvases
interface CachedRiggedLayers {
  portraitUrl: string;
  img: HTMLImageElement;
  baseCanvas: HTMLCanvasElement;
  torsoCanvas: HTMLCanvasElement;
  headCanvas: HTMLCanvasElement;
  hairLeftCanvas: HTMLCanvasElement;
  hairRightCanvas: HTMLCanvasElement;
  hairCrownCanvas: HTMLCanvasElement;
  lowerJawCanvas: HTMLCanvasElement;
  upperLipCanvas: HTMLCanvasElement;
}
let cachedRiggedLayers: CachedRiggedLayers | null = null;

// Pixel-measured landmarks on /assets/aistudio/image__3__a315204a.png normalized to 1024x1536
const LANDMARKS = {
  headPivot: { x: 452, y: 635 },
  faceCenter: { x: 476, y: 378 },
  leftEye: { x: 426, y: 316, rx: 26, ry: 10.5 },
  rightEye: { x: 568, y: 361, rx: 26, ry: 10.5 },
  eyeTiltRad: Math.atan2(361 - 316, 568 - 426), // ~17.6 deg
  mouthCenter: { x: 456, y: 479 },
  mouthTiltRad: Math.atan2(496 - 460, 512 - 400), // ~17.8 deg
};

type VisemeCode = 'SIL' | 'AA' | 'EE' | 'OH' | 'UW' | 'MBP' | 'FV' | 'SZ';

interface VisemeShape {
  open: number;
  width: number;
  round: number;
}

const VISEME_SHAPES: Record<VisemeCode, VisemeShape> = {
  SIL: { open: 0, width: 1.0, round: 0 },
  AA: { open: 0.92, width: 1.03, round: 0.08 },
  EE: { open: 0.42, width: 1.12, round: 0 },
  OH: { open: 0.72, width: 0.86, round: 0.82 },
  UW: { open: 0.45, width: 0.78, round: 0.95 },
  MBP: { open: 0.0, width: 0.98, round: 0.05 },
  FV: { open: 0.16, width: 1.04, round: 0 },
  SZ: { open: 0.3, width: 1.07, round: 0 },
};

/** Converts Brazilian Portuguese text into a timed sequence of lip visemes */
export function textToPortugueseVisemes(text: string): VisemeCode[] {
  const clean = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s.,!?]/g, ' ');

  const out: VisemeCode[] = [];
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === ' ' || ch === ',' || ch === '.' || ch === '!' || ch === '?') {
      if (out[out.length - 1] !== 'SIL') out.push('SIL');
      continue;
    }
    if ('mbp'.includes(ch)) {
      out.push('MBP');
    } else if ('fv'.includes(ch)) {
      out.push('FV');
    } else if ('szcxj'.includes(ch)) {
      out.push('SZ');
    } else if ('a'.includes(ch)) {
      out.push('AA');
    } else if ('ei'.includes(ch)) {
      out.push('EE');
    } else if ('o'.includes(ch)) {
      out.push('OH');
    } else if ('u'.includes(ch)) {
      out.push('UW');
    } else if ('tdnlrghkqwy'.includes(ch)) {
      out.push('SZ');
    }
  }
  return out;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export interface AviatorProfessorAvatarProps {
  voiceState: LauraVoiceState;
  connectionState: LauraConnectionState;
  analyserNode?: AnalyserNode | null;
  spokenText?: string;
  micLevel?: number;
  isMuted?: boolean;
  isSpeakingTTS?: boolean;
  ttsCharIndex?: number;
  ttsActiveText?: string;
  className?: string;
}

export const AviatorProfessorAvatar: React.FC<AviatorProfessorAvatarProps> = ({
  voiceState,
  connectionState,
  analyserNode = null,
  spokenText = '',
  micLevel = 0,
  isMuted = false,
  isSpeakingTTS = false,
  ttsCharIndex = 0,
  ttsActiveText = '',
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [imageReady, setImageReady] = useState(false);
  const [imageError, setImageError] = useState(false);

  // Sync latest props into refs so the 60fps rAF loop stays allocation-free and smooth
  const propsRef = useRef({
    voiceState,
    connectionState,
    analyserNode,
    spokenText,
    micLevel,
    isMuted,
    isSpeakingTTS,
    ttsCharIndex,
    ttsActiveText,
  });
  propsRef.current = {
    voiceState,
    connectionState,
    analyserNode,
    spokenText,
    micLevel,
    isMuted,
    isSpeakingTTS,
    ttsCharIndex,
    ttsActiveText,
  };

  // Viseme queue synced to incoming transcript words during Gemini Live speech
  const visemeQueueRef = useRef<VisemeCode[]>([]);
  const lastProcessedTextRef = useRef<string>('');
  const visemeTimerRef = useRef<number>(0);

  useEffect(() => {
    if (!spokenText) {
      visemeQueueRef.current = [];
      lastProcessedTextRef.current = '';
      return;
    }
    if (spokenText.startsWith(lastProcessedTextRef.current)) {
      const delta = spokenText.slice(lastProcessedTextRef.current.length);
      if (delta.trim().length > 0) {
        const added = textToPortugueseVisemes(delta);
        visemeQueueRef.current.push(...added);
        if (visemeQueueRef.current.length > 90) {
          visemeQueueRef.current = visemeQueueRef.current.slice(-60);
        }
      }
    } else {
      visemeQueueRef.current = textToPortugueseVisemes(spokenText).slice(-50);
    }
    lastProcessedTextRef.current = spokenText;
  }, [spokenText]);

  useEffect(() => {
    let disposed = false;
    let rafId = 0;

    const validCache =
      cachedRiggedLayers && cachedRiggedLayers.portraitUrl === PROFESSOR_PORTRAIT_URL
        ? cachedRiggedLayers
        : null;

    let img: HTMLImageElement = validCache?.img || new Image();
    if (!validCache) {
      img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';
      img.src = PROFESSOR_PORTRAIT_URL;
    }

    // Offscreen rigged layer canvases created once and cached for smooth iOS/Android performance
    let baseCanvas: HTMLCanvasElement | null = validCache?.baseCanvas || null;
    let torsoCanvas: HTMLCanvasElement | null = validCache?.torsoCanvas || null;
    let headCanvas: HTMLCanvasElement | null = validCache?.headCanvas || null;
    let hairLeftCanvas: HTMLCanvasElement | null = validCache?.hairLeftCanvas || null;
    let hairRightCanvas: HTMLCanvasElement | null = validCache?.hairRightCanvas || null;
    let hairCrownCanvas: HTMLCanvasElement | null = validCache?.hairCrownCanvas || null;
    let lowerJawCanvas: HTMLCanvasElement | null = validCache?.lowerJawCanvas || null;
    let upperLipCanvas: HTMLCanvasElement | null = validCache?.upperLipCanvas || null;

    const JAW_PATCH_W = 240;
    const JAW_PATCH_H = 190;
    const JAW_ANCHOR_X = 120;
    const JAW_ANCHOR_Y = 58; // local y=0 mouth center aligns at patch y=58

    const UPPER_LIP_W = 180;
    const UPPER_LIP_H = 84;
    const UPPER_LIP_ANCHOR_X = 90;
    const UPPER_LIP_ANCHOR_Y = 52;

    const prepareRiggedLayers = () => {
      if (cachedRiggedLayers && cachedRiggedLayers.portraitUrl === PROFESSOR_PORTRAIT_URL) {
        baseCanvas = cachedRiggedLayers.baseCanvas;
        torsoCanvas = cachedRiggedLayers.torsoCanvas;
        headCanvas = cachedRiggedLayers.headCanvas;
        hairLeftCanvas = cachedRiggedLayers.hairLeftCanvas;
        hairRightCanvas = cachedRiggedLayers.hairRightCanvas;
        hairCrownCanvas = cachedRiggedLayers.hairCrownCanvas;
        lowerJawCanvas = cachedRiggedLayers.lowerJawCanvas;
        upperLipCanvas = cachedRiggedLayers.upperLipCanvas;
        return;
      }

      // 0. Normalize source image (509x774) once onto high-quality 1024x1536 virtual canvas
      baseCanvas = document.createElement('canvas');
      baseCanvas.width = SRC_W;
      baseCanvas.height = SRC_H;
      const bCtx = baseCanvas.getContext('2d');
      if (bCtx) {
        bCtx.imageSmoothingEnabled = true;
        bCtx.imageSmoothingQuality = 'high';
        bCtx.drawImage(img, 0, 0, SRC_W, SRC_H);
      }

      // 1. Torso / Shoulders layer (breathing & gentle posture micro-motion)
      torsoCanvas = document.createElement('canvas');
      torsoCanvas.width = SRC_W;
      torsoCanvas.height = SRC_H;
      const tCtx = torsoCanvas.getContext('2d');
      if (tCtx && baseCanvas) {
        tCtx.drawImage(baseCanvas, 0, 0);
        tCtx.globalCompositeOperation = 'destination-in';
        const grad = tCtx.createRadialGradient(445, 1020, 170, 445, 1000, 440);
        grad.addColorStop(0, 'rgba(0,0,0,1)');
        grad.addColorStop(0.72, 'rgba(0,0,0,0.95)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        tCtx.fillStyle = grad;
        tCtx.beginPath();
        tCtx.ellipse(445, 1030, 415, 435, 0, 0, Math.PI * 2);
        tCtx.fill();
        // Exclude bottom desk objects (mug & airplane model) & upper head above neck
        tCtx.globalCompositeOperation = 'destination-out';
        const topCut = tCtx.createLinearGradient(0, 560, 0, 670);
        topCut.addColorStop(0, 'rgba(0,0,0,1)');
        topCut.addColorStop(1, 'rgba(0,0,0,0)');
        tCtx.fillStyle = topCut;
        tCtx.fillRect(0, 0, SRC_W, 670);

        const bottomCut = tCtx.createLinearGradient(0, 1270, 0, 1405);
        bottomCut.addColorStop(0, 'rgba(0,0,0,0)');
        bottomCut.addColorStop(1, 'rgba(0,0,0,1)');
        tCtx.fillStyle = bottomCut;
        tCtx.fillRect(0, 1270, SRC_W, SRC_H - 1270);

        // Keep right arm & hand (x >= 760) 100% stationary
        const armGuard = tCtx.createLinearGradient(735, 0, 795, 0);
        armGuard.addColorStop(0, 'rgba(0,0,0,0)');
        armGuard.addColorStop(1, 'rgba(0,0,0,1)');
        tCtx.fillStyle = armGuard;
        tCtx.fillRect(735, 0, SRC_W - 735, SRC_H);
      }

      // 2. Left Curly Hair Drape layer (x: 150..390, y: 260..920)
      hairLeftCanvas = document.createElement('canvas');
      hairLeftCanvas.width = 240;
      hairLeftCanvas.height = 660;
      const hlCtx = hairLeftCanvas.getContext('2d');
      if (hlCtx && baseCanvas) {
        hlCtx.drawImage(baseCanvas, 150, 260, 240, 660, 0, 0, 240, 660);
        hlCtx.globalCompositeOperation = 'destination-in';
        const g = hlCtx.createRadialGradient(118, 320, 24, 118, 330, 310);
        g.addColorStop(0, 'rgba(0,0,0,0.92)');
        g.addColorStop(0.68, 'rgba(0,0,0,0.74)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        hlCtx.fillStyle = g;
        hlCtx.beginPath();
        hlCtx.ellipse(118, 330, 96, 315, 0.14, 0, Math.PI * 2);
        hlCtx.fill();
      }

      // 3. Right Cascading Curly Hair Drape layer (strictly kept to x: 530..780, carved away from hand & arm so hand/arm remain 100% still)
      hairRightCanvas = document.createElement('canvas');
      hairRightCanvas.width = 250;
      hairRightCanvas.height = 980;
      const hrCtx = hairRightCanvas.getContext('2d');
      if (hrCtx && baseCanvas) {
        hrCtx.drawImage(baseCanvas, 530, 310, 250, 980, 0, 0, 250, 980);
        hrCtx.globalCompositeOperation = 'destination-in';
        const g = hrCtx.createRadialGradient(120, 490, 28, 120, 495, 450);
        g.addColorStop(0, 'rgba(0,0,0,0.92)');
        g.addColorStop(0.68, 'rgba(0,0,0,0.75)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        hrCtx.fillStyle = g;
        hrCtx.beginPath();
        hrCtx.ellipse(120, 495, 108, 450, -0.06, 0, Math.PI * 2);
        hrCtx.fill();
        // Clean fade-out near right edge so her hand & arm (x >= 775) are completely untouched and still
        hrCtx.globalCompositeOperation = 'destination-out';
        const handGuard = hrCtx.createLinearGradient(205, 0, 250, 0);
        handGuard.addColorStop(0, 'rgba(0,0,0,0)');
        handGuard.addColorStop(1, 'rgba(0,0,0,1)');
        hrCtx.fillStyle = handGuard;
        hrCtx.fillRect(205, 0, 45, 980);
      }

      // 4. Head & Face Mask layer (softly feathered around face/crown/upper curls)
      headCanvas = document.createElement('canvas');
      headCanvas.width = SRC_W;
      headCanvas.height = SRC_H;
      const hCtx = headCanvas.getContext('2d');
      if (hCtx && baseCanvas) {
        hCtx.drawImage(baseCanvas, 0, 0);
        hCtx.globalCompositeOperation = 'destination-in';
        const g = hCtx.createRadialGradient(478, 362, 155, 478, 362, 345);
        g.addColorStop(0, 'rgba(0,0,0,1)');
        g.addColorStop(0.74, 'rgba(0,0,0,0.97)');
        g.addColorStop(0.9, 'rgba(0,0,0,0.45)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        hCtx.fillStyle = g;
        hCtx.beginPath();
        hCtx.ellipse(478, 365, 255, 335, 0.17, 0, Math.PI * 2);
        hCtx.fill();
      }

      // 4.5. Soft Crown & Forehead Framing Curly Strands (subtle breeze lift around temples)
      hairCrownCanvas = document.createElement('canvas');
      hairCrownCanvas.width = 560;
      hairCrownCanvas.height = 380;
      const hcCtx = hairCrownCanvas.getContext('2d');
      if (hcCtx && baseCanvas) {
        hcCtx.drawImage(baseCanvas, 200, 45, 560, 380, 0, 0, 560, 380);
        hcCtx.globalCompositeOperation = 'destination-in';
        const cg = hcCtx.createRadialGradient(280, 150, 48, 280, 185, 265);
        cg.addColorStop(0, 'rgba(0,0,0,0.88)');
        cg.addColorStop(0.65, 'rgba(0,0,0,0.62)');
        cg.addColorStop(1, 'rgba(0,0,0,0)');
        hcCtx.fillStyle = cg;
        hcCtx.fillRect(0, 0, 560, 380);
        // Carve out face interior so only outer hair framing & crown curls sway in the breeze
        hcCtx.globalCompositeOperation = 'destination-out';
        const faceCut = hcCtx.createRadialGradient(278, 290, 86, 278, 290, 182);
        faceCut.addColorStop(0, 'rgba(0,0,0,1)');
        faceCut.addColorStop(0.75, 'rgba(0,0,0,0.92)');
        faceCut.addColorStop(1, 'rgba(0,0,0,0)');
        hcCtx.fillStyle = faceCut;
        hcCtx.beginPath();
        hcCtx.ellipse(278, 295, 162, 174, 0.16, 0, Math.PI * 2);
        hcCtx.fill();
      }

      // 5. Lower Lip & Chin Jaw Patch in local mouth-aligned coordinates
      lowerJawCanvas = document.createElement('canvas');
      lowerJawCanvas.width = JAW_PATCH_W;
      lowerJawCanvas.height = JAW_PATCH_H;
      const jCtx = lowerJawCanvas.getContext('2d');
      if (jCtx && baseCanvas) {
        jCtx.save();
        jCtx.translate(JAW_ANCHOR_X, JAW_ANCHOR_Y);
        jCtx.rotate(-LANDMARKS.mouthTiltRad);
        jCtx.translate(-LANDMARKS.mouthCenter.x, -LANDMARKS.mouthCenter.y);
        jCtx.drawImage(baseCanvas, 0, 0);
        jCtx.restore();

        // Carve feathered mask keeping lower lip + chin with ultra-soft cheek blending
        jCtx.globalCompositeOperation = 'destination-in';
        const maskGrad = jCtx.createRadialGradient(
          JAW_ANCHOR_X,
          JAW_ANCHOR_Y + 42,
          24,
          JAW_ANCHOR_X,
          JAW_ANCHOR_Y + 44,
          106
        );
        maskGrad.addColorStop(0, 'rgba(0,0,0,1)');
        maskGrad.addColorStop(0.58, 'rgba(0,0,0,0.96)');
        maskGrad.addColorStop(0.84, 'rgba(0,0,0,0.48)');
        maskGrad.addColorStop(1, 'rgba(0,0,0,0)');
        jCtx.fillStyle = maskGrad;
        jCtx.fillRect(0, 0, JAW_PATCH_W, JAW_PATCH_H);

        // Soft trim above lower lip top edge so lip closure blends seamlessly
        jCtx.globalCompositeOperation = 'destination-out';
        const topTrim = jCtx.createLinearGradient(0, JAW_ANCHOR_Y + 2, 0, JAW_ANCHOR_Y + 11);
        topTrim.addColorStop(0, 'rgba(0,0,0,1)');
        topTrim.addColorStop(1, 'rgba(0,0,0,0)');
        jCtx.fillStyle = topTrim;
        jCtx.fillRect(0, 0, JAW_PATCH_W, JAW_ANCHOR_Y + 12);
      }

      // 6. Upper Lip Micro-Articulation Patch (lifts subtly on open vowels & rounds naturally on O/U)
      upperLipCanvas = document.createElement('canvas');
      upperLipCanvas.width = UPPER_LIP_W;
      upperLipCanvas.height = UPPER_LIP_H;
      const ulCtx = upperLipCanvas.getContext('2d');
      if (ulCtx && baseCanvas) {
        ulCtx.save();
        ulCtx.translate(UPPER_LIP_ANCHOR_X, UPPER_LIP_ANCHOR_Y);
        ulCtx.rotate(-LANDMARKS.mouthTiltRad);
        ulCtx.translate(-LANDMARKS.mouthCenter.x, -LANDMARKS.mouthCenter.y);
        ulCtx.drawImage(baseCanvas, 0, 0);
        ulCtx.restore();

        ulCtx.globalCompositeOperation = 'destination-in';
        const uMask = ulCtx.createRadialGradient(
          UPPER_LIP_ANCHOR_X,
          UPPER_LIP_ANCHOR_Y - 11,
          10,
          UPPER_LIP_ANCHOR_X,
          UPPER_LIP_ANCHOR_Y - 12,
          56
        );
        uMask.addColorStop(0, 'rgba(0,0,0,0.96)');
        uMask.addColorStop(0.65, 'rgba(0,0,0,0.75)');
        uMask.addColorStop(1, 'rgba(0,0,0,0)');
        ulCtx.fillStyle = uMask;
        ulCtx.fillRect(0, 0, UPPER_LIP_W, UPPER_LIP_H);

        // Trim cleanly below the upper lip parting line
        ulCtx.globalCompositeOperation = 'destination-out';
        const botTrim = ulCtx.createLinearGradient(0, UPPER_LIP_ANCHOR_Y - 2, 0, UPPER_LIP_ANCHOR_Y + 6);
        botTrim.addColorStop(0, 'rgba(0,0,0,0)');
        botTrim.addColorStop(1, 'rgba(0,0,0,1)');
        ulCtx.fillStyle = botTrim;
        ulCtx.fillRect(0, UPPER_LIP_ANCHOR_Y - 2, UPPER_LIP_W, UPPER_LIP_H - (UPPER_LIP_ANCHOR_Y - 2));
      }

      if (
        baseCanvas &&
        torsoCanvas &&
        headCanvas &&
        hairLeftCanvas &&
        hairRightCanvas &&
        hairCrownCanvas &&
        lowerJawCanvas &&
        upperLipCanvas
      ) {
        cachedRiggedLayers = {
          portraitUrl: PROFESSOR_PORTRAIT_URL,
          img,
          baseCanvas,
          torsoCanvas,
          headCanvas,
          hairLeftCanvas,
          hairRightCanvas,
          hairCrownCanvas,
          lowerJawCanvas,
          upperLipCanvas,
        };
      }
    };

    // Audio analysis buffers (allocated once)
    let freqData: Uint8Array<ArrayBuffer> | null = null;
    let timeData: Uint8Array<ArrayBuffer> | null = null;

    // Animation state variables (smoothly interpolated)
    let prevTime = performance.now();
    let elapsed = 0;

    let nextBlinkIn = 2.4;
    let blinkProgress = 0; // > 0 during active blink
    let isDoubleBlink = false;

    let curHeadAngle = 0;
    let curHeadY = 0;
    let curHeadX = 0;
    let curMouthOpen = 0;
    let curMouthOpenVel = 0;
    let curMouthWidth = 1;
    let curMouthRound = 0;
    let curGazeX = 0;
    let curGazeY = 0;
    let curSmileLift = 0;
    let curHairInertiaX = 0;
    let curHairInertiaAngle = 0;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const isMobileDevice =
      typeof navigator !== 'undefined' &&
      (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
        (typeof window !== 'undefined' && window.innerWidth < 768));
    const canvasScale = isMobileDevice ? 0.5 : 1.0;
    const targetCanvasW = Math.round(SRC_W * canvasScale);
    const targetCanvasH = Math.round(SRC_H * canvasScale);

    const renderFrame = (now: number) => {
      if (disposed) return;
      rafId = requestAnimationFrame(renderFrame);

      // Pause GPU canvas work when Android/mobile browser is backgrounded
      if (typeof document !== 'undefined' && document.hidden) {
        prevTime = now;
        return;
      }

      const rawDt = (now - prevTime) / 1000;
      // Smooth 30fps pacing on Android/mobile prevents audio glitches & overheating
      if (isMobileDevice && rawDt < 0.031) {
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, rawDt));
      prevTime = now;
      elapsed += dt;

      const canvas = canvasRef.current;
      if (!canvas || !baseCanvas || !headCanvas || !lowerJawCanvas) return;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Preserve 1024x1536 logical drawing coordinates with 4x lighter backing buffer on mobile
      if (canvas.width !== targetCanvasW || canvas.height !== targetCanvasH) {
        canvas.width = targetCanvasW;
        canvas.height = targetCanvasH;
      }
      ctx.setTransform(canvasScale, 0, 0, canvasScale, 0, 0);

      const {
        voiceState: vState,
        analyserNode: analyser,
        micLevel: micLvl,
        isMuted: muted,
        isSpeakingTTS: ttsSpeaking,
        ttsCharIndex: ttsIdx,
        ttsActiveText: ttsText,
      } = propsRef.current;

      const motionScale = reducedMotion ? 0.15 : 1.0;

      // ---------- 1. BLINK STATE MACHINE ----------
      nextBlinkIn -= dt;
      if (nextBlinkIn <= 0 && blinkProgress <= 0) {
        blinkProgress = 0.001;
        isDoubleBlink = Math.random() < 0.18;
      }
      let blinkClosed = 0;
      if (blinkProgress > 0) {
        blinkProgress += dt / 0.175; // ~175ms natural human blink
        if (blinkProgress >= 1) {
          if (isDoubleBlink) {
            isDoubleBlink = false;
            blinkProgress = 0.001;
          } else {
            blinkProgress = 0;
            nextBlinkIn = 2.6 + Math.random() * 2.9;
          }
        } else {
          // Asymmetric fast close, smooth open
          blinkClosed =
            blinkProgress < 0.42
              ? Math.sin((blinkProgress / 0.42) * (Math.PI / 2))
              : Math.cos(((blinkProgress - 0.42) / 0.58) * (Math.PI / 2));
        }
      }

      // ---------- 2. VOICE AUDIO + VISEME LIP SYNC ----------
      let targetOpen = 0;
      let targetWidth = 1.0;
      let targetRound = 0;
      let audioEnergy = 0;

      const isActivelySpeaking = vState === 'speaking' || ttsSpeaking;

      if (isActivelySpeaking && analyser && vState === 'speaking') {
        const binCount = analyser.frequencyBinCount;
        if (!freqData || freqData.length !== binCount) {
          freqData = new Uint8Array(new ArrayBuffer(binCount));
        }
        if (!timeData || timeData.length !== analyser.fftSize) {
          timeData = new Uint8Array(new ArrayBuffer(analyser.fftSize));
        }
        analyser.getByteFrequencyData(freqData);
        analyser.getByteTimeDomainData(timeData);

        // Compute RMS from time domain
        let sumSq = 0;
        for (let i = 0; i < timeData.length; i++) {
          const norm = (timeData[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / timeData.length);
        audioEnergy = rms;

        // Strict silence gate: never move lips during silence pauses
        if (rms > 0.015) {
          const sampleRate = analyser.context.sampleRate || 24000;
          const hzPerBin = sampleRate / analyser.fftSize;

          let f1Sum = 0;
          let f1Count = 0;
          let f2Sum = 0;
          let f2Count = 0;
          let f3Sum = 0;
          let f3Count = 0;

          for (let i = 1; i < freqData.length; i++) {
            const hz = i * hzPerBin;
            const val = freqData[i] / 255;
            if (hz >= 240 && hz <= 820) {
              f1Sum += val;
              f1Count++;
            } else if (hz > 820 && hz <= 2250) {
              f2Sum += val;
              f2Count++;
            } else if (hz > 2250 && hz <= 5600) {
              f3Sum += val;
              f3Count++;
            }
          }

          const f1 = f1Count > 0 ? f1Sum / f1Count : 0;
          const f2 = f2Count > 0 ? f2Sum / f2Count : 0;
          const f3 = f3Count > 0 ? f3Sum / f3Count : 0;

          // Map RMS + F1 vowel aperture to clearly articulated mouth openness
          const envOpen = clamp((rms - 0.011) * 7.8 + f1 * 0.68, 0, 1);

          // Advance phoneme/viseme stream while vocal energy is active
          visemeTimerRef.current += dt * 11.5;
          if (visemeTimerRef.current >= 1 && visemeQueueRef.current.length > 0) {
            visemeQueueRef.current.shift();
            visemeTimerRef.current = 0;
          }
          const activeViseme = visemeQueueRef.current[0];

          if (activeViseme && activeViseme !== 'SIL') {
            const shape = VISEME_SHAPES[activeViseme];
            targetOpen = clamp(
              envOpen * 0.56 + shape.open * Math.min(1, envOpen * 1.45) * 0.52,
              0,
              1
            );
            targetWidth = shape.width;
            targetRound = shape.round;
          } else {
            // Pure acoustic formant shaping fallback
            targetOpen = envOpen;
            if (f2 > f1 * 1.15) {
              targetWidth = 1.1;
              targetRound = 0.05;
            } else if (f1 > f2 * 1.35) {
              targetWidth = 0.84;
              targetRound = 0.78;
            } else if (f3 > 0.25 && f1 < 0.25) {
              targetOpen = clamp(envOpen * 0.62, 0.16, 0.5);
              targetWidth = 1.06;
              targetRound = 0;
            }
          }
        }
      } else if (ttsSpeaking && ttsText) {
        // Optional text-reply spoken Portuguese TTS lip sync driven by char boundary + syllable cadence
        const slice = ttsText.slice(ttsIdx, ttsIdx + 6);
        const visemes = textToPortugueseVisemes(slice);
        const step = Math.floor(elapsed * 10.5) % Math.max(1, visemes.length);
        const active = visemes[step] || 'AA';
        const shape = VISEME_SHAPES[active];
        const syllableWave = 0.65 + 0.35 * Math.abs(Math.sin(elapsed * 14));
        targetOpen = clamp(shape.open * syllableWave, 0, 0.92);
        targetWidth = shape.width;
        targetRound = shape.round;
        audioEnergy = targetOpen * 0.14;
      }

      // Ultra-human critically-damped lip spring dynamics (organic attack, silky co-articulated closure, zero robotic snapping)
      const stiffness = targetOpen > curMouthOpen ? 235 : 175;
      const damping = targetOpen > curMouthOpen ? 24 : 21;
      const accel = (targetOpen - curMouthOpen) * stiffness - curMouthOpenVel * damping;
      curMouthOpenVel += accel * dt;
      curMouthOpen = clamp(curMouthOpen + curMouthOpenVel * dt, 0, 1);
      if (targetOpen === 0 && curMouthOpen < 0.012 && Math.abs(curMouthOpenVel) < 0.08) {
        curMouthOpen = 0;
        curMouthOpenVel = 0;
      }
      curMouthWidth = lerp(curMouthWidth, targetWidth, clamp(dt * 12.5, 0, 1));
      curMouthRound = lerp(curMouthRound, targetRound, clamp(dt * 12.5, 0, 1));

      // ---------- 3. EXPRESSIVE HEAD, EYE GAZE, BREATHING & HAND-IN-HAIR MOTION ----------
      let goalAngle = 0;
      let goalHeadY = 0;
      let goalHeadX = 0;
      let goalGazeX = 0;
      let goalGazeY = 0;
      let goalSmile = 0.15;

      const speechEmphasis = isActivelySpeaking ? clamp(audioEnergy * 4.5, 0, 1) : 0;

      if (isActivelySpeaking) {
        // Conversational nods synced with vocal cadence + slight natural rhythm
        goalAngle =
          (Math.sin(elapsed * 1.45) * 0.018 + Math.sin(elapsed * 3.1) * 0.009 * speechEmphasis) *
          motionScale;
        goalHeadY =
          (Math.sin(elapsed * 2.4) * 2.2 + speechEmphasis * 3.2 * Math.sin(elapsed * 5.2)) *
          motionScale;
        goalHeadX = Math.sin(elapsed * 1.1) * 1.6 * motionScale;
        goalGazeX = Math.sin(elapsed * 0.9) * 0.6;
        goalGazeY = Math.cos(elapsed * 1.3) * 0.4;
        goalSmile = 0.35;
      } else if (vState === 'listening') {
        // Mouth firmly closed, focused eye contact on camera, subtle attentive head tilt & affirming nod
        const userVoiceHint = !muted ? clamp(micLvl / 100, 0, 1) : 0;
        goalAngle =
          (0.022 + Math.sin(elapsed * 0.85) * 0.011 + userVoiceHint * 0.008) * motionScale;
        goalHeadY =
          (Math.sin(elapsed * 1.6) * 1.4 +
            (userVoiceHint > 0.25 ? Math.sin(elapsed * 4.2) * 1.8 : 0)) *
          motionScale;
        goalHeadX = Math.sin(elapsed * 0.55) * 1.0 * motionScale;
        goalGazeX = 0;
        goalGazeY = -0.3; // attentive direct camera eye focus
        goalSmile = 0.45;
      } else if (vState === 'thinking') {
        // Thoughtful slight tilt & brief micro-glance
        goalAngle = (-0.026 + Math.sin(elapsed * 0.9) * 0.008) * motionScale;
        goalHeadY = Math.sin(elapsed * 1.2) * 1.5 * motionScale;
        goalHeadX = -2.2 * motionScale;
        goalGazeX = Math.sin(elapsed * 1.4) * 1.4;
        goalGazeY = -1.1;
        goalSmile = 0.1;
      } else {
        // Peaceful resting breathing & gentle alive presence
        goalAngle = Math.sin(elapsed * 0.65) * 0.012 * motionScale;
        goalHeadY = Math.sin(elapsed * 1.1) * 1.5 * motionScale;
        goalHeadX = Math.cos(elapsed * 0.48) * 1.0 * motionScale;
        goalGazeX = Math.sin(elapsed * 0.4) * 0.5;
        goalGazeY = 0;
        goalSmile = 0.25;
      }

      curHeadAngle = lerp(curHeadAngle, goalAngle, clamp(dt * 3.8, 0, 1));
      curHeadY = lerp(curHeadY, goalHeadY, clamp(dt * 4.4, 0, 1));
      curHeadX = lerp(curHeadX, goalHeadX, clamp(dt * 3.8, 0, 1));
      curGazeX = lerp(curGazeX, goalGazeX, clamp(dt * 5.5, 0, 1));
      curGazeY = lerp(curGazeY, goalGazeY, clamp(dt * 5.5, 0, 1));
      curSmileLift = lerp(
        curSmileLift,
        goalSmile + (isActivelySpeaking ? clamp(audioEnergy * 1.4, 0, 0.25) : 0),
        clamp(dt * 3.2, 0, 1)
      );

      // Delayed inertia for natural hair follow-through
      curHairInertiaX = lerp(curHairInertiaX, curHeadX, clamp(dt * 2.4, 0, 1));
      curHairInertiaAngle = lerp(curHairInertiaAngle, curHeadAngle, clamp(dt * 2.2, 0, 1));

      const breathCycle = Math.sin(elapsed * (isActivelySpeaking ? 1.75 : 1.18));
      const breathY = breathCycle * 2.6 * motionScale;
      const breathScale = 1 + breathCycle * 0.003 * motionScale;

      // Gentle ambient breeze envelope (brisa leve e orgânica no cabelo, braço e mão 100% parados)
      const breezeEnvelope =
        (0.58 + 0.42 * Math.sin(elapsed * 0.46 + Math.sin(elapsed * 0.19) * 1.3)) * motionScale;
      const breezeMicroFlutter = Math.sin(elapsed * 2.65) * 0.45 + Math.cos(elapsed * 1.75) * 0.55;

      // ---------- 4. COMPOSITE LAYERS TO CANVAS ----------
      ctx.clearRect(0, 0, SRC_W, SRC_H);

      // Layer 0: Rock-solid neon studio & base portrait (normalized 1024x1536 — arm & hand stay completely still)
      ctx.drawImage(baseCanvas, 0, 0);

      // Layer 1: Subtle breathing torso/shoulders
      if (torsoCanvas) {
        ctx.save();
        ctx.translate(445, 1020 + breathY);
        ctx.scale(breathScale, breathScale);
        ctx.translate(-445, -1020);
        ctx.drawImage(torsoCanvas, 0, 0);
        ctx.restore();
      }

      // Layer 2: Multi-band silky wind-breeze hair cascades (clear of the stationary hand & arm)
      if (hairLeftCanvas && !reducedMotion) {
        const bands = 16;
        const bandH = hairLeftCanvas.height / bands;
        for (let b = 0; b < bands; b++) {
          const factor = b / (bands - 1);
          const tipCurve = Math.pow(factor, 1.38);
          const travelingWave = Math.sin(elapsed * 1.55 - factor * 2.65) * 4.8;
          const gustDrift = (3.4 + breezeMicroFlutter * 1.45) * breezeEnvelope;
          const swayX = (travelingWave + gustDrift + curHairInertiaX * 0.55) * tipCurve;
          const liftY =
            Math.cos(elapsed * 1.35 - factor * 2.1) * 1.6 * tipCurve * breezeEnvelope +
            breathY * 0.42 * factor;
          ctx.drawImage(
            hairLeftCanvas,
            0,
            b * bandH,
            hairLeftCanvas.width,
            bandH + 2.5,
            150 + swayX,
            260 + b * bandH + liftY,
            hairLeftCanvas.width,
            bandH + 2.5
          );
        }
      }
      if (hairRightCanvas && !reducedMotion) {
        const bands = 18;
        const bandH = hairRightCanvas.height / bands;
        for (let b = 0; b < bands; b++) {
          const factor = b / (bands - 1);
          const tipCurve = Math.pow(factor, 1.32);
          const travelingWave = Math.sin(elapsed * 1.38 - factor * 2.9 + 0.85) * 4.6;
          const gustDrift = (3.4 + breezeMicroFlutter * 1.45) * breezeEnvelope;
          const swayX =
            (travelingWave + gustDrift - curHairInertiaAngle * 28 + curHairInertiaX * 0.4) *
            tipCurve;
          const liftY =
            Math.sin(elapsed * 1.25 - factor * 2.3 + 0.5) * 1.6 * tipCurve * breezeEnvelope +
            breathY * 0.45 * factor;
          ctx.drawImage(
            hairRightCanvas,
            0,
            b * bandH,
            hairRightCanvas.width,
            bandH + 2.5,
            530 + swayX,
            310 + b * bandH + liftY,
            hairRightCanvas.width,
            bandH + 2.5
          );
        }
      }

      // Layer 3: Head transform group (face + eyes + mouth stay locked together)
      ctx.save();
      ctx.translate(LANDMARKS.headPivot.x + curHeadX, LANDMARKS.headPivot.y + curHeadY);
      ctx.rotate(curHeadAngle);
      ctx.translate(-LANDMARKS.headPivot.x, -LANDMARKS.headPivot.y);

      ctx.save();
      ctx.translate(LANDMARKS.faceCenter.x, LANDMARKS.faceCenter.y);
      ctx.scale(1.012, 1.012);
      ctx.translate(-LANDMARKS.faceCenter.x, -LANDMARKS.faceCenter.y);
      ctx.drawImage(headCanvas, 0, 0);
      ctx.restore();

      // Layer 3.5: Subtle crown & temple hair wisps floating gently in the breeze
      if (hairCrownCanvas && !reducedMotion) {
        const crownSwayX = (Math.sin(elapsed * 1.15) * 2.2 + 1.8 * breezeEnvelope) * motionScale;
        const crownLiftY = Math.cos(elapsed * 0.95) * 1.1 * breezeEnvelope;
        ctx.save();
        ctx.globalAlpha = 0.88;
        ctx.drawImage(hairCrownCanvas, 200 + crownSwayX, 45 + crownLiftY);
        ctx.restore();
      }

      // Layer 4: Eyes — subtle camera catchlight + natural eyelid blink
      const drawEyeAnimation = (eye: { x: number; y: number; rx: number; ry: number }) => {
        ctx.save();
        ctx.translate(eye.x, eye.y);
        ctx.rotate(LANDMARKS.eyeTiltRad);

        // Clip strictly to the almond eye opening so glasses rim & lashes never blur
        ctx.beginPath();
        ctx.moveTo(-eye.rx, 1);
        ctx.quadraticCurveTo(0, -eye.ry * 1.25, eye.rx, 1);
        ctx.quadraticCurveTo(0, eye.ry * 1.05, -eye.rx, 1);
        ctx.closePath();
        ctx.clip();

        // Attentive live iris catchlight micro-focus
        if (blinkClosed < 0.45) {
          ctx.fillStyle = `rgba(255, 248, 245, ${0.22 * (1 - blinkClosed * 2)})`;
          ctx.beginPath();
          ctx.arc(-3.5 + curGazeX, -2.5 + curGazeY, 2.1, 0, Math.PI * 2);
          ctx.fill();
        }

        // Natural upper eyelid sweep during blink (warm skin tone matched to portrait)
        if (blinkClosed > 0.01) {
          const lidBottom = lerp(-eye.ry - 2, eye.ry + 3, blinkClosed);

          const lidGrad = ctx.createLinearGradient(0, -eye.ry - 4, 0, lidBottom);
          lidGrad.addColorStop(0, '#c79a88');
          lidGrad.addColorStop(0.55, '#bb8c79');
          lidGrad.addColorStop(1, '#936555');

          ctx.fillStyle = lidGrad;
          ctx.beginPath();
          ctx.rect(-eye.rx - 4, -eye.ry - 6, (eye.rx + 4) * 2, lidBottom - (-eye.ry - 6));
          ctx.fill();

          // Curved natural dark upper lash rim
          ctx.strokeStyle = '#170f0e';
          ctx.lineWidth = 2.4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(-eye.rx, lidBottom - 1.5);
          ctx.quadraticCurveTo(0, lidBottom + 1.5, eye.rx, lidBottom - 1.5);
          ctx.stroke();
        }

        ctx.restore();
      };

      drawEyeAnimation(LANDMARKS.leftEye);
      drawEyeAnimation(LANDMARKS.rightEye);

      // Layer 5: Photorealistic Mouth, Oral Cavity & Jaw Rig
      ctx.save();
      ctx.translate(LANDMARKS.mouthCenter.x, LANDMARKS.mouthCenter.y);
      ctx.rotate(LANDMARKS.mouthTiltRad);

      // Jaw displacement: closed mouth shifts real lower lip up by -9.5px to meet upper lip gently.
      // Open speaking vowels translate jaw downward clearly up to +19.5px.
      const jawDropPx = curMouthOpen * 29.0; // 0 => closed (-9.5px), 1 => +19.5px downward
      const jawOffsetY = -9.5 + jawDropPx;
      const mouthScaleX = lerp(1.0, curMouthWidth, 0.6);

      // Oral cavity & natural upper teeth rim visible only when mouth opens
      if (curMouthOpen > 0.05) {
        const cavW = 46 * mouthScaleX * (1 - curMouthRound * 0.14);
        const cavBottom = clamp(2 + jawDropPx * 0.96, 2, 30);

        // Deep warm oral cavity shadow
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(-cavW, -2);
        ctx.quadraticCurveTo(0, -5, cavW, -2);
        ctx.quadraticCurveTo(cavW * 0.85, cavBottom, 0, cavBottom + 2);
        ctx.quadraticCurveTo(-cavW * 0.85, cavBottom, -cavW, -2);
        ctx.closePath();
        ctx.clip();

        const cavGrad = ctx.createLinearGradient(0, -4, 0, cavBottom + 2);
        cavGrad.addColorStop(0, '#2a0c12');
        cavGrad.addColorStop(0.55, '#3b111a');
        cavGrad.addColorStop(1, '#581c28');
        ctx.fillStyle = cavGrad;
        ctx.fillRect(-cavW - 4, -6, (cavW + 4) * 2, cavBottom + 10);

        // Soft warm upper teeth edge (visible naturally on open vowels & speech)
        if (curMouthOpen > 0.12) {
          const teethAlpha = clamp((curMouthOpen - 0.1) * 1.35, 0, 0.82);
          const teethGrad = ctx.createLinearGradient(0, -4, 0, 7);
          teethGrad.addColorStop(0, `rgba(218, 204, 200, ${teethAlpha})`);
          teethGrad.addColorStop(0.65, `rgba(234, 224, 221, ${teethAlpha})`);
          teethGrad.addColorStop(1, 'rgba(205, 185, 182, 0)');
          ctx.fillStyle = teethGrad;
          ctx.beginPath();
          ctx.ellipse(0, 0.5, cavW * 0.66, 6.2, 0, 0, Math.PI * 2);
          ctx.fill();
        }

        // Subtle warm tongue hint on wide open vowels (/a/, /o/)
        if (curMouthOpen > 0.42) {
          const tongueAlpha = clamp((curMouthOpen - 0.4) * 0.9, 0, 0.55);
          ctx.fillStyle = `rgba(155, 68, 78, ${tongueAlpha})`;
          ctx.beginPath();
          ctx.ellipse(0, cavBottom - 1.5, cavW * 0.44, 5.5, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Draw real lower-lip & chin patch from the source portrait
      const patchScaleX = lerp(1.0, mouthScaleX, 0.42);
      ctx.save();
      ctx.scale(patchScaleX, 1);
      ctx.drawImage(
        lowerJawCanvas,
        -JAW_ANCHOR_X,
        -JAW_ANCHOR_Y + jawOffsetY
      );
      ctx.restore();

      // Draw natural upper-lip micro-lift (lifts delicately on open/wide vowels & purses gently on O/U)
      if (upperLipCanvas && curMouthOpen > 0.04) {
        const upperLiftY = -curMouthOpen * 3.4 - curSmileLift * 1.2 + curMouthRound * 1.1;
        const upperScaleX = lerp(1.0, mouthScaleX * (1 - curMouthRound * 0.1), 0.55);
        ctx.save();
        ctx.scale(upperScaleX, 1);
        ctx.drawImage(
          upperLipCanvas,
          -UPPER_LIP_ANCHOR_X,
          -UPPER_LIP_ANCHOR_Y + upperLiftY
        );
        ctx.restore();
      }

      // When lips are closed (listening / idle / bilabial M/B/P), paint a delicate warm lip crease & smile lift
      if (curMouthOpen < 0.12) {
        const closedStrength = 1 - curMouthOpen / 0.12;
        const cornerLift = -curSmileLift * 2.4;
        ctx.strokeStyle = `rgba(82, 31, 41, ${0.42 * closedStrength})`;
        ctx.lineWidth = 1.6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-48, 0.5 + cornerLift);
        ctx.quadraticCurveTo(-18, 2.2, 0, 1.5);
        ctx.quadraticCurveTo(18, 2.2, 48, 0.5 + cornerLift);
        ctx.stroke();
      } else if (curMouthRound > 0.22) {
        // Subtle soft shading at mouth corners when rounding for O / U
        const roundShade = clamp(curMouthRound * 0.26, 0, 0.26);
        ctx.fillStyle = `rgba(92, 40, 50, ${roundShade})`;
        ctx.beginPath();
        ctx.ellipse(-44, 3, 9, 10, 0, 0, Math.PI * 2);
        ctx.ellipse(44, 3, 9, 10, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore(); // End mouth transform
      ctx.restore(); // End head transform
    };

    const startLoop = () => {
      if (disposed) return;
      prepareRiggedLayers();
      setImageReady(true);
      setImageError(false);
      prevTime = performance.now();
      rafId = requestAnimationFrame(renderFrame);
    };

    if (validCache || (img.complete && img.naturalWidth > 0)) {
      startLoop();
    } else {
      img.onload = startLoop;
      img.onerror = () => {
        if (disposed) return;
        setImageError(true);
      };
    }

    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, []);

  // Derive subtle frame glow synced cleanly to real state
  const ringBorderClass =
    voiceState === 'speaking' || isSpeakingTTS
      ? 'border-pink-400/80 shadow-[0_0_32px_rgba(236,72,153,0.45)]'
      : voiceState === 'listening'
      ? 'border-emerald-400/75 shadow-[0_0_26px_rgba(52,211,153,0.35)]'
      : voiceState === 'thinking'
      ? 'border-amber-400/75 shadow-[0_0_24px_rgba(251,191,36,0.3)]'
      : connectionState === 'connected'
      ? 'border-purple-400/60 shadow-[0_0_22px_rgba(168,85,247,0.28)]'
      : 'border-pink-500/45 shadow-[0_0_24px_rgba(236,72,153,0.2)]';

  const statusLabel =
    voiceState === 'speaking' || isSpeakingTTS
      ? 'Respondendo com voz...'
      : voiceState === 'thinking'
      ? 'Processando pergunta...'
      : voiceState === 'listening'
      ? isMuted
        ? 'Microfone mutado'
        : 'Escutando você...'
      : connectionState === 'connecting'
      ? 'Conectando áudio...'
      : 'Aguardando você';

  const dotColorClass =
    voiceState === 'speaking' || isSpeakingTTS
      ? 'bg-pink-400'
      : voiceState === 'thinking'
      ? 'bg-amber-400'
      : voiceState === 'listening'
      ? 'bg-emerald-400'
      : 'bg-purple-400';

  return (
    <div
      className={`relative w-full aspect-[2/3] rounded-2xl overflow-hidden border-2 bg-[#0c071c] transition-all duration-300 ${ringBorderClass} ${className}`}
    >
      {/* Fallback static image / safe backdrop while canvas initializes or if canvas unavailable */}
      {!imageError && (
        <img
          src={PROFESSOR_PORTRAIT_URL}
          alt="Professora Virtual do Aviator"
          referrerPolicy="no-referrer"
          className={`absolute inset-0 w-full h-full object-cover object-top transition-opacity duration-300 ${
            imageReady ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        />
      )}

      {imageError ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-b from-[#1f103d] to-[#0b0718] p-4 text-center">
          <span className="text-sm font-black text-pink-200">Professora Laura AI</span>
          <span className="text-xs text-slate-400 mt-1">Especialista Aviator</span>
        </div>
      ) : (
        <canvas
          ref={canvasRef}
          aria-label="Professora Virtual do Aviator animada em tempo real"
          className={`w-full h-full block object-cover transition-opacity duration-300 ${
            imageReady ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}

      {/* Subtle bottom gradient & clean interactive state indicator */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/85 via-black/40 to-transparent" />
      <div className="pointer-events-none absolute bottom-2.5 inset-x-2.5 flex items-center justify-between gap-2">
        <div className="px-2.5 py-1 rounded-lg bg-black/70 backdrop-blur-md border border-white/10 flex items-center gap-2">
          <span className="relative flex h-2 w-2 shrink-0">
            {(voiceState === 'speaking' || voiceState === 'listening' || isSpeakingTTS) && (
              <span
                className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${dotColorClass}`}
              />
            )}
            <span className={`relative inline-flex rounded-full h-2 w-2 ${dotColorClass}`} />
          </span>
          <span className="text-[11px] font-bold text-white tracking-tight truncate">
            {statusLabel}
          </span>
        </div>
      </div>
    </div>
  );
};
