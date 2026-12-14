import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Bell,
  BellOff,
  Flame,
  Volume2,
  RefreshCw,
  Clock,
  Sparkles,
  TrendingUp,
  User,
  Zap,
  Calculator,
  AlertTriangle,
  Radio,
  VolumeX,
} from 'lucide-react';
import { AviatorFeedChannel } from '../types';

interface ProjectedMinuteItem {
  time: string;
  hour: number;
  minute: number;
  minutesUntil: number;
  status: 'passou' | 'iminente' | 'proximo';
}

interface Projection30xItem {
  candleId: string;
  sourceTime: string;
  sourceMult: number;
  sumRaw: number;
  rolledHour: boolean;
  baseTime: string;
  formula: string;
  projectedTimes: ProjectedMinuteItem[];
  projectedLine: string;
}

interface MaximaItem {
  threshold: number;
  label: string;
  roundsSinceLast: number;
  notSeenInBuffer: boolean;
  hitsInBuffer: number;
  avgRounds: number;
  baselineAvg: number;
  observedAvg: number | null;
  maxGapObserved: number;
  pressurePercent: number;
  roundsRemainingToAvg: number;
  status: 'NA MÁXIMA' | 'ESQUENTANDO' | 'NORMAL';
  lastHitMult: number | null;
  lastHitTime: string | null;
}

interface RoomStrategyData {
  key: string;
  name: string;
  fullName: string;
  roundsAnalyzed: number;
  estadoAoVivo: string;
  ultimaVela: { mult: number; t: string } | null;
  projections30x: Projection30xItem[];
  maxima: MaximaItem[];
  hotMaxima: MaximaItem[];
  closestMultiplier: MaximaItem | null;
}

interface UpcomingAlertItem {
  id: string;
  roomKey: string;
  roomName: string;
  targetTime: string;
  minutesUntil: number;
  source: 'estrategia_30x' | 'maxima_10x' | 'historico_10d';
  reason: string;
  isImminent: boolean;
  spokenMessageTemplate: string;
}

interface Strategy30xMaximaResponse {
  horarioAtualBrasilia: string;
  fusoHorario: string;
  regraEstrategia30x: string;
  rooms: RoomStrategyData[];
  multiplicadoresNasMaximas: Array<{
    sala: string;
    chave: string;
    multiplicador: string;
    rodadasSemSair: number;
    mediaRodadas: number;
    pressaoPercent: number;
    status: string;
  }>;
  upcomingAlerts: UpcomingAlertItem[];
  imminentAlerts: UpcomingAlertItem[];
}

export interface ProactiveAlertPayload {
  spokenText: string;
  roomKey: AviatorFeedChannel;
  roomName: string;
  targetTime: string;
  reason: string;
  isManualTest?: boolean;
}

interface Strategy30xMaximaPanelProps {
  showToast?: (msg: string) => void;
  isLauraSpeaking?: boolean;
  onUnlockLauraAudio?: () => void;
  onStopLauraAlert?: () => void;
  onTriggerLauraVoiceAlert: (payload: ProactiveAlertPayload) => Promise<void>;
}

const STORAGE_NAME_KEY = 'laura_alert_user_name';

const ROOM_OPTIONS: Array<{
  key: AviatorFeedChannel;
  label: string;
  spokenName: string;
  emoji: string;
}> = [
  { key: 'aviator_1', label: 'Aviator 1', spokenName: 'Aviator 1', emoji: '✈️' },
  { key: 'radar_ao_vivo', label: 'Aviator VIP', spokenName: 'Aviator VIP', emoji: '📡' },
  { key: 'aviator_premium', label: 'Aviator Premium', spokenName: 'Aviator Premium', emoji: '👑' },
];

export const Strategy30xMaximaPanel: React.FC<Strategy30xMaximaPanelProps> = ({
  showToast,
  isLauraSpeaking = false,
  onUnlockLauraAudio,
  onStopLauraAlert,
  onTriggerLauraVoiceAlert,
}) => {
  // Default is NULL (no graph selected -> Laura stays completely silent on projections until user clicks a graph!)
  const [selectedRoomKey, setSelectedRoomKey] = useState<AviatorFeedChannel | null>(null);
  const [data, setData] = useState<Strategy30xMaximaResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  const [userName, setUserName] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_NAME_KEY) || 'Alisson';
    } catch {
      return 'Alisson';
    }
  });

  const [voiceAlertsEnabled, setVoiceAlertsEnabled] = useState<boolean>(true);

  const announcedIdsRef = useRef<Set<string>>(new Set());
  const isSpeakingRef = useRef<boolean>(isLauraSpeaking);
  const alertInFlightRef = useRef<boolean>(false);
  const lastAlertAtRef = useRef<number>(0);

  // Manual quick calculator for Strategy +30x
  const [calcTime, setCalcTime] = useState<string>('17:58');
  const [calcMult, setCalcMult] = useState<string>('100.00');

  useEffect(() => {
    isSpeakingRef.current = isLauraSpeaking;
  }, [isLauraSpeaking]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_NAME_KEY, userName);
    } catch {
      // Ignore
    }
  }, [userName]);

  const selectedRoomMeta = selectedRoomKey
    ? ROOM_OPTIONS.find((r) => r.key === selectedRoomKey) || null
    : null;

  const fetchStrategyData = useCallback(
    async (roomKey: AviatorFeedChannel, silent = false) => {
      if (!silent) setIsLoading(true);
      try {
        const res = await fetch(`/api/strategy/30x-maxima?room=${encodeURIComponent(roomKey)}`);
        if (!res.ok) return;
        const json = await res.json();
        if (json?.ok && json.data) {
          const payload: Strategy30xMaximaResponse = json.data;
          setData(payload);

          // Only speak if user explicitly selected this graph AND voice alerts are enabled
          const nowMs = Date.now();
          const cooldownPassed = nowMs - lastAlertAtRef.current >= 45000;
          if (
            voiceAlertsEnabled &&
            !isSpeakingRef.current &&
            !alertInFlightRef.current &&
            cooldownPassed &&
            payload.imminentAlerts &&
            payload.imminentAlerts.length > 0
          ) {
            const matchingForRoom = payload.imminentAlerts.filter(
              (a) => a.roomKey === roomKey && !announcedIdsRef.current.has(a.id)
            );
            const nextAlert = matchingForRoom[0];
            if (nextAlert) {
              announcedIdsRef.current.add(nextAlert.id);
              alertInFlightRef.current = true;
              lastAlertAtRef.current = nowMs;

              const cleanName = (userName || 'Alisson').trim() || 'Alisson';
              const spokenText = nextAlert.spokenMessageTemplate.replace('{NOME}', cleanName);

              try {
                await onTriggerLauraVoiceAlert({
                  spokenText,
                  roomKey,
                  roomName: nextAlert.roomName,
                  targetTime: nextAlert.targetTime,
                  reason: nextAlert.reason,
                  isManualTest: false,
                });
              } finally {
                alertInFlightRef.current = false;
              }
            }
          }
        }
      } catch {
        // Silent retry on next poll
      } finally {
        if (!silent) setIsLoading(false);
      }
    },
    [voiceAlertsEnabled, userName, onTriggerLauraVoiceAlert]
  );

  // Only poll when a graph is explicitly selected; if none selected, stay completely silent & idle
  useEffect(() => {
    if (!selectedRoomKey) {
      setData(null);
      return;
    }

    fetchStrategyData(selectedRoomKey, false);
    const id = setInterval(() => {
      fetchStrategyData(selectedRoomKey, true);
    }, 15000);
    return () => clearInterval(id);
  }, [selectedRoomKey, fetchStrategyData]);

  const handleSelectRoom = (roomKey: AviatorFeedChannel | null) => {
    // Unlock Laura's neural AudioContext on this direct user click
    if (roomKey) {
      onUnlockLauraAudio?.();
    }

    // Clicking the already-selected graph deselects it (turns off projections & voice alerts)
    const nextRoom = roomKey === selectedRoomKey ? null : roomKey;
    setSelectedRoomKey(nextRoom);

    if (!nextRoom) {
      onStopLauraAlert?.();
      showToast?.('Nenhum gráfico selecionado — avisos de projeção silenciados.');
    } else {
      const meta = ROOM_OPTIONS.find((r) => r.key === nextRoom);
      showToast?.(`Gráfico ${meta?.label || nextRoom} selecionado! Laura monitorando projeções e máximas.`);
    }
  };

  // Manual test button (only active when a graph is selected)
  const handleTestVoiceAlert = async () => {
    if (!selectedRoomKey || !selectedRoomMeta || alertInFlightRef.current) return;
    onUnlockLauraAudio?.();
    const cleanName = (userName || 'Alisson').trim() || 'Alisson';
    const nextAlert = data?.upcomingAlerts?.find((a) => a.roomKey === selectedRoomKey);
    const roomName = selectedRoomMeta.spokenName;
    const targetTime = nextAlert?.targetTime || data?.horarioAtualBrasilia || 'agora';
    const reason =
      nextAlert?.reason ||
      `Aviso exclusivo do gráfico ${roomName} (3 min antes de vela 10x+)`;
    const spokenText = `Ei ${cleanName}, tudo bem? Passando pra avisar que no gráfico ${roomName} está pra sair uma vela acima de 10x às ${targetTime}! Lembre-se de tirar sua proteção de 3x a 5x, e a outra mão busca aonde teu coração aguenta!`;

    alertInFlightRef.current = true;
    lastAlertAtRef.current = Date.now();
    try {
      await onTriggerLauraVoiceAlert({
        spokenText,
        roomKey: selectedRoomKey,
        roomName,
        targetTime,
        reason,
        isManualTest: true,
      });
    } finally {
      alertInFlightRef.current = false;
    }
  };

  // Manual calculator preview
  const calcPreview = (() => {
    const match = calcTime.match(/(\d{1,2}):(\d{2})/);
    if (!match) return null;
    const h = parseInt(match[1], 10);
    const m = parseInt(match[2], 10);
    if (Number.isNaN(h) || Number.isNaN(m) || h > 23 || m > 59) return null;
    const sum = m + 30;
    const rolled = sum >= 60;
    const baseH = rolled ? (h + 1) % 24 : h;
    const baseM = rolled ? sum - 60 : sum;
    const times = [0, 10, 20, 30].map((off) => {
      const total = baseH * 60 + baseM + off;
      const nh = Math.floor(total / 60) % 24;
      const nm = total % 60;
      return `${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')}`;
    });
    const formula = rolled
      ? `${String(m).padStart(2, '0')} + 30 = ${sum} → ${sum} - 60 = ${String(baseM).padStart(2, '0')}`
      : `${String(m).padStart(2, '0')} + 30 = ${String(sum).padStart(2, '0')}`;
    return { formula, times };
  })();

  const activeRoom =
    selectedRoomKey && data
      ? data.rooms.find((r) => r.key === selectedRoomKey) || data.rooms[0] || null
      : null;
  const roomUpcomingAlerts =
    selectedRoomKey && data
      ? data.upcomingAlerts.filter((a) => a.roomKey === selectedRoomKey)
      : [];

  return (
    <section className="space-y-5 pt-2">
      {/* Control Header: Graph Selection Buttons (Silent if none selected!) */}
      <div className="rounded-3xl bg-[#110d22] border border-purple-900/50 p-5 shadow-xl space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base sm:text-lg font-black text-white flex items-center gap-2">
              <Flame className="w-5 h-5 text-pink-400" />
              <span>Estratégia +30 (Velas 30x+) &amp; Máximas (10x a 100x)</span>
            </h2>
            <p className="text-xs text-slate-400">
              {selectedRoomMeta ? (
                <>
                  Gráfico selecionado: <strong className="text-pink-300">{selectedRoomMeta.label}</strong> • Horário de Brasília ({data?.horarioAtualBrasilia || '--:--'} BRT).
                </>
              ) : (
                <>
                  Nenhum gráfico selecionado — <strong className="text-amber-300">Laura não falará projeções</strong> até você escolher um gráfico abaixo.
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* User Name Input */}
            <div className="flex items-center gap-1.5 bg-[#0a0715] border border-purple-800/60 rounded-xl px-3 py-1.5">
              <User className="w-3.5 h-3.5 text-pink-400" />
              <span className="text-[11px] text-slate-400 font-semibold">Nome:</span>
              <input
                type="text"
                value={userName}
                onChange={(e) => setUserName(e.target.value)}
                placeholder="Alisson"
                className="w-24 bg-transparent text-xs font-bold text-white focus:outline-none"
              />
            </div>

            {selectedRoomKey && (
              <>
                <button
                  type="button"
                  onClick={() => setVoiceAlertsEnabled((v) => !v)}
                  className={`px-3 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 cursor-pointer transition-all ${
                    voiceAlertsEnabled
                      ? 'bg-emerald-950/80 border-emerald-500/60 text-emerald-300'
                      : 'bg-slate-900 border-slate-700 text-slate-400'
                  }`}
                >
                  {voiceAlertsEnabled ? (
                    <Bell className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <BellOff className="w-3.5 h-3.5 text-slate-500" />
                  )}
                  <span>{voiceAlertsEnabled ? 'Aviso 3 min: ATIVO' : 'Aviso 3 min: PAUSADO'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleTestVoiceAlert}
                  disabled={isLauraSpeaking}
                  className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 text-white text-xs font-black flex items-center gap-1.5 shadow-lg shadow-pink-950/60 cursor-pointer disabled:opacity-60 transition-all"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>
                    {isLauraSpeaking
                      ? 'Laura Falando...'
                      : `Ouvir Aviso (${selectedRoomMeta?.label})`}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => fetchStrategyData(selectedRoomKey, false)}
                  className="p-2 rounded-xl bg-[#181132] hover:bg-purple-900/50 border border-purple-800/50 text-purple-300 cursor-pointer"
                  title="Atualizar gráfico selecionado agora"
                >
                  <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Graph Selection Buttons Row */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-3 border-t border-purple-900/40">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-black uppercase tracking-wider text-purple-300 flex items-center gap-1.5 mr-1">
              <Radio className="w-3.5 h-3.5 text-pink-400" />
              Selecionar Gráfico para Projeções:
            </span>

            {ROOM_OPTIONS.map((tab) => {
              const isSelected = selectedRoomKey === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => handleSelectRoom(tab.key)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all cursor-pointer border flex items-center gap-1.5 ${
                    isSelected
                      ? 'bg-gradient-to-r from-pink-600/35 to-purple-600/35 border-pink-400 text-white shadow-[0_0_14px_rgba(236,72,153,0.3)]'
                      : 'bg-[#0b0817] border-purple-900/40 text-slate-300 hover:text-white hover:border-purple-600'
                  }`}
                >
                  <span>{tab.emoji}</span>
                  <span>{tab.label}</span>
                  {isSelected && (
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse ml-0.5" />
                  )}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => handleSelectRoom(null)}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer border flex items-center gap-1.5 ${
                selectedRoomKey === null
                  ? 'bg-slate-800 border-slate-500 text-white'
                  : 'bg-[#0b0817] border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              <VolumeX className="w-3.5 h-3.5" />
              <span>Nenhum (Não Falar)</span>
            </button>
          </div>

          {selectedRoomMeta && roomUpcomingAlerts.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <span className="text-[10px] font-black uppercase text-amber-300 shrink-0 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                Próximos 10x+ ({selectedRoomMeta.label}):
              </span>
              {roomUpcomingAlerts.slice(0, 4).map((al) => (
                <span
                  key={al.id}
                  className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold border ${
                    al.isImminent
                      ? 'bg-pink-950/90 border-pink-500 text-pink-200 animate-pulse'
                      : 'bg-[#16102d] border-purple-800/50 text-purple-200'
                  }`}
                >
                  {al.targetTime} ({al.minutesUntil === 0 ? 'AGORA' : `em ${al.minutesUntil}m`})
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Empty State when no graph is selected */}
      {!selectedRoomKey && (
        <div className="rounded-3xl bg-[#0e0a1d] border border-dashed border-purple-800/60 p-6 text-center space-y-2">
          <p className="text-sm font-bold text-slate-200">
            Selecione um gráfico acima (Aviator 1, Aviator VIP ou Aviator Premium) para ver as projeções +30, as máximas e ativar os avisos da Laura.
          </p>
          <p className="text-xs text-slate-400">
            Enquanto nenhum gráfico estiver selecionado, a Laura permanece em silêncio nas projeções e só fala quando você conversar com ela pelo microfone.
          </p>
        </div>
      )}

      {/* Selected Graph Deep Analysis: Máximas (10x-100x) + Projeções +30 (30x+) Side by Side */}
      {selectedRoomKey && activeRoom && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Left (7 cols): Máximas & Médias (10x, 20x, 50x, 80x, 100x) */}
          <div className="xl:col-span-7 rounded-3xl bg-[#110d22] border border-purple-900/50 p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-purple-900/40 pb-3">
              <div>
                <h3 className="text-sm sm:text-base font-black text-white flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-amber-400" />
                  <span>Máximas &amp; Médias — {activeRoom.name}</span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-purple-950 text-purple-300 border border-purple-800/60">
                    {activeRoom.roundsAnalyzed} rodadas lidas
                  </span>
                </h3>
                <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                  Última vela:{' '}
                  <strong className="text-pink-300">
                    {activeRoom.ultimaVela
                      ? `${activeRoom.ultimaVela.mult.toFixed(2)}x (${activeRoom.ultimaVela.t})`
                      : '--'}
                  </strong>
                  {activeRoom.closestMultiplier && (
                    <>
                      {' '}
                      • Mais próximo de vir:{' '}
                      <strong className="text-amber-300">
                        {activeRoom.closestMultiplier.label} ({activeRoom.closestMultiplier.pressurePercent}%)
                      </strong>
                    </>
                  )}
                </p>
              </div>
              <span className="text-[10px] font-black uppercase px-2.5 py-1 rounded-lg bg-emerald-950/70 text-emerald-300 border border-emerald-700/50">
                {activeRoom.estadoAoVivo}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              {activeRoom.maxima.map((m) => (
                <div
                  key={m.threshold}
                  className={`p-3 rounded-2xl border text-xs ${
                    m.status === 'NA MÁXIMA'
                      ? 'bg-rose-950/45 border-rose-500/65'
                      : m.status === 'ESQUENTANDO'
                      ? 'bg-amber-950/30 border-amber-500/45'
                      : 'bg-[#0b0817] border-purple-900/35'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-black text-pink-300 w-12">{m.label}</span>
                      <span
                        className={`text-[10px] font-black px-2 py-0.5 rounded ${
                          m.status === 'NA MÁXIMA'
                            ? 'bg-rose-500 text-white'
                            : m.status === 'ESQUENTANDO'
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {m.status}
                      </span>
                      {m.status === 'NA MÁXIMA' && (
                        <span className="text-[10px] text-rose-300 font-bold flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3" />
                          Perto de vir
                        </span>
                      )}
                    </div>

                    <div className="text-right font-mono">
                      <span className="font-black text-white">
                        {m.notSeenInBuffer ? `${m.roundsSinceLast}+` : m.roundsSinceLast} rodadas sem sair
                      </span>
                      <span className="text-slate-400"> • Média: ~{m.avgRounds} rod.</span>
                    </div>
                  </div>

                  <div className="mt-2 flex items-center gap-2.5">
                    <div className="flex-1 h-2 rounded-full bg-black/50 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          m.status === 'NA MÁXIMA'
                            ? 'bg-gradient-to-r from-pink-500 to-rose-400'
                            : m.status === 'ESQUENTANDO'
                            ? 'bg-gradient-to-r from-amber-500 to-yellow-400'
                            : 'bg-purple-500/70'
                        }`}
                        style={{ width: `${Math.min(100, m.pressurePercent)}%` }}
                      />
                    </div>
                    <span className="text-[11px] font-mono font-bold text-slate-300 w-11 text-right">
                      {m.pressurePercent}%
                    </span>
                  </div>

                  {m.lastHitTime && (
                    <div className="mt-1 text-[10px] text-slate-500 font-mono">
                      Última registrada: {m.lastHitMult?.toFixed(2)}x às {m.lastHitTime}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Right (5 cols): Estratégia +30 Minutos (Velas >= 30x detectadas no gráfico escolhido) */}
          <div className="xl:col-span-5 rounded-3xl bg-[#110d22] border border-purple-900/50 p-5 shadow-xl flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-purple-900/40 pb-3">
                <h3 className="text-sm sm:text-base font-black text-pink-300 flex items-center gap-2">
                  <Zap className="w-4 h-4 text-pink-400" />
                  <span>Projeções +30 (Velas 30x+) — {activeRoom.name}</span>
                </h3>
              </div>

              {activeRoom.projections30x.length > 0 ? (
                <div className="space-y-2.5">
                  {activeRoom.projections30x.slice(0, 5).map((p) => (
                    <div
                      key={p.candleId}
                      className="p-3 rounded-2xl bg-[#160f2e] border border-pink-700/45 space-y-2"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono font-bold text-slate-300">
                          Saiu <strong className="text-pink-300">{p.sourceMult.toFixed(2)}x</strong> às{' '}
                          <strong className="text-white">{p.sourceTime}</strong>
                        </span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-950/80 text-amber-300 border border-amber-700/50">
                          {p.rolledHour ? `${p.sumRaw} - 60 → próx. hora` : `min + 30`}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {p.projectedTimes.map((pt) => (
                          <span
                            key={pt.time}
                            className={`px-2.5 py-1 rounded-lg text-xs font-mono font-black border ${
                              pt.status === 'iminente'
                                ? 'bg-pink-600 text-white border-pink-400 animate-pulse'
                                : pt.status === 'proximo'
                                ? 'bg-purple-950/90 text-amber-300 border-purple-600/60'
                                : 'bg-slate-900/80 text-slate-500 border-slate-800 line-through'
                            }`}
                          >
                            {pt.time}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-[#0b0817] border border-purple-900/35 text-xs text-slate-400 leading-relaxed">
                  Aguardando sair uma vela ≥ 30.00x no gráfico <strong className="text-white">{activeRoom.name}</strong>. Assim que sair, a soma +30 com os 4 horários aparecerá aqui e a Laura avisará 3 minutos antes.
                </div>
              )}
            </div>

            {/* Interactive Strategy +30 Calculator inside the same card */}
            <div className="pt-3 border-t border-purple-900/40 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-black text-white">
                <Calculator className="w-4 h-4 text-amber-400" />
                <span>Calculadora Rápida +30 (Velas 30x+)</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5 bg-[#0a0715] border border-purple-800/60 rounded-xl px-2.5 py-1.5">
                  <span className="text-[11px] text-slate-400">Hora:</span>
                  <input
                    type="time"
                    value={calcTime}
                    onChange={(e) => setCalcTime(e.target.value)}
                    className="bg-transparent text-xs font-mono font-bold text-amber-300 focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-1.5 bg-[#0a0715] border border-purple-800/60 rounded-xl px-2.5 py-1.5">
                  <span className="text-[11px] text-slate-400">Vela:</span>
                  <input
                    type="text"
                    value={calcMult}
                    onChange={(e) => setCalcMult(e.target.value)}
                    className="w-14 bg-transparent text-xs font-mono font-bold text-pink-300 focus:outline-none"
                  />
                  <span className="text-[11px] text-pink-400 font-bold">x</span>
                </div>
              </div>
              {calcPreview && (
                <div className="flex flex-wrap items-center gap-1.5 bg-purple-950/60 border border-purple-700/60 rounded-xl px-3 py-2">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className="text-[11px] font-mono text-slate-300">{calcPreview.formula} →</span>
                  <span className="text-xs font-mono font-black text-emerald-300">
                    {calcPreview.times.join(' - ')}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
