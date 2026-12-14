import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  Check,
  X,
  Trash2,
  RefreshCw,
  Clock,
  CheckCircle2,
  XCircle,
  Users,
  Send,
  Copy,
  CheckCheck,
  Power,
} from 'lucide-react';
import { AccessRequestItem } from '../types';

interface AdminAccessPanelProps {
  adminToken: string;
  onPendingCountChange?: (count: number) => void;
  showToast?: (msg: string) => void;
}

interface TelegramHourlyStatusResponse {
  ok: boolean;
  enabled: boolean;
  chatId: string;
  botUsername?: string;
  botVerified?: boolean;
  botConfigured: boolean;
  currentBrasiliaTime: string;
  currentBatch: {
    hourLabel: string;
    nextHourLabel: string;
    roomName: string;
    messageText: string;
    sentToTelegram: boolean;
    lastError?: string | null;
    createdAt: string;
  } | null;
  lastCorrection: {
    hourLabel: string;
    roomName: string;
    greenRate: string;
    rosas: number;
    protecoes: number;
    reds: number;
    messageText: string;
    sentToTelegram: boolean;
    createdAt: string;
  } | null;
}

export const AdminAccessPanel: React.FC<AdminAccessPanelProps> = ({
  adminToken,
  onPendingCountChange,
  showToast,
}) => {
  const [requests, setRequests] = useState<AccessRequestItem[]>([]);
  const [filter, setFilter] = useState<'pending' | 'approved' | 'all'>('pending');
  const [isLoading, setIsLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Telegram 24h Hourly Automation State
  const [tgStatus, setTgStatus] = useState<TelegramHourlyStatusResponse | null>(null);
  const [tgBusy, setTgBusy] = useState<string | null>(null);
  const [copiedTg, setCopiedTg] = useState(false);

  const fetchTelegramStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/telegram/hourly-status', { credentials: 'same-origin' });
      const data = await res.json();
      if (res.ok && data?.ok) {
        setTgStatus(data);
      }
    } catch {
      // Ignore transient network hiccups
    }
  }, []);

  const fetchRequests = useCallback(
    async (silent = false) => {
      if (!silent) setIsLoading(true);
      try {
        const res = await fetch('/api/access/admin/requests', {
          headers: {
            Authorization: `Bearer ${adminToken}`,
          },
        });
        const data = await res.json();
        if (!res.ok || !data?.ok) {
          setError(data?.error || 'Não foi possível carregar os pedidos.');
          return;
        }
        setError(null);
        setRequests(data.requests || []);
        if (onPendingCountChange) {
          onPendingCountChange(typeof data.pendingCount === 'number' ? data.pendingCount : 0);
        }
      } catch {
        setError('Erro de conexão ao buscar pedidos.');
      } finally {
        if (!silent) setIsLoading(false);
      }
    },
    [adminToken, onPendingCountChange]
  );

  useEffect(() => {
    fetchRequests(false);
    fetchTelegramStatus();
    const interval = window.setInterval(() => fetchRequests(true), 4000);
    const tgInterval = window.setInterval(() => fetchTelegramStatus(), 15000);
    return () => {
      window.clearInterval(interval);
      window.clearInterval(tgInterval);
    };
  }, [fetchRequests, fetchTelegramStatus]);

  const handleTelegramAction = async (action: 'send-now' | 'send-correction' | 'toggle') => {
    setTgBusy(action);
    try {
      const res = await fetch(`/api/telegram/${action}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify(
          action === 'toggle' ? { enabled: !(tgStatus?.enabled ?? true) } : {}
        ),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        if (showToast) showToast(data?.error || 'Falha ao executar ação do Telegram.');
        return;
      }
      if (action === 'toggle') {
        if (showToast) showToast(data.enabled ? 'Automação 24h do Telegram ativada!' : 'Automação 24h pausada.');
      } else if (data.sent) {
        if (showToast) {
          showToast(
            action === 'send-now'
              ? 'Lista da hora atual enviada ao grupo Telegram!'
              : 'Correção oficial enviada ao grupo Telegram!'
          );
        }
      } else {
        if (showToast) showToast(data.error || 'Lista gerada! Configure o TELEGRAM_BOT_TOKEN nos Secrets para envio direto.');
      }
      await fetchTelegramStatus();
    } catch {
      if (showToast) showToast('Erro de conexão com o servidor do Telegram.');
    } finally {
      setTgBusy(null);
    }
  };

  const handleCopyTelegramList = async () => {
    const txt = tgStatus?.currentBatch?.messageText;
    if (!txt) return;
    try {
      await navigator.clipboard.writeText(txt);
      setCopiedTg(true);
      if (showToast) showToast('Lista da hora atual copiada!');
      setTimeout(() => setCopiedTg(false), 2000);
    } catch {
      if (showToast) showToast('Não foi possível copiar automaticamente.');
    }
  };

  const handleAction = async (id: string, action: 'approve' | 'reject' | 'delete') => {
    setBusyId(id);
    try {
      const url =
        action === 'delete'
          ? `/api/access/admin/requests/${encodeURIComponent(id)}`
          : `/api/access/admin/requests/${encodeURIComponent(id)}/${action}`;
      const res = await fetch(url, {
        method: action === 'delete' ? 'DELETE' : 'POST',
        credentials: 'same-origin',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        if (showToast) showToast(data?.error || 'Erro ao atualizar pedido.');
        return;
      }
      if (showToast) {
        if (action === 'approve') showToast('Acesso vitalício liberado para este dispositivo!');
        else if (action === 'reject') showToast('Pedido recusado e acesso revogado.');
        else showToast('Registro removido e acesso revogado.');
      }
      await fetchRequests(true);
    } catch {
      if (showToast) showToast('Erro de rede ao executar ação.');
    } finally {
      setBusyId(null);
    }
  };

  const pendingCount = requests.filter((r) => r.status === 'pending').length;
  const approvedCount = requests.filter((r) => r.status === 'approved').length;

  const filteredRequests = requests.filter((r) => {
    if (filter === 'pending') return r.status === 'pending';
    if (filter === 'approved') return r.status === 'approved';
    return true;
  });

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      {/* Telegram 24h Hourly List & Auto-Correction Card */}
      <div className="bg-gradient-to-br from-[#121633] via-[#101028] to-[#170f2e] border-2 border-sky-500/45 rounded-3xl p-5 sm:p-6 shadow-xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-sky-500/15 border border-sky-400/50 flex items-center justify-center shrink-0">
              <Send className="w-5 h-5 text-sky-400" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-white flex items-center gap-2 flex-wrap">
                <span>Envio Automático Telegram 24h</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                    tgStatus?.enabled
                      ? 'bg-emerald-950 border border-emerald-500/60 text-emerald-300'
                      : 'bg-slate-900 border border-slate-700 text-slate-400'
                  }`}
                >
                  {tgStatus?.enabled ? '24h Ativo' : 'Pausado'}
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Bot <span className="font-mono text-pink-300 font-bold">{tgStatus?.botUsername || '@aviator_metabot'}</span> • Grupo <span className="font-mono text-sky-300">{tgStatus?.chatId || '-5777348808'}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={tgBusy !== null}
            onClick={() => handleTelegramAction('toggle')}
            className={`px-3 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 border cursor-pointer transition-all ${
              tgStatus?.enabled
                ? 'bg-emerald-950/70 hover:bg-emerald-900/60 border-emerald-500/50 text-emerald-200'
                : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            <span>{tgStatus?.enabled ? 'Pausar 24h' : 'Ativar 24h'}</span>
          </button>
        </div>

        {tgStatus && !tgStatus.botConfigured && (
          <div className="p-3 rounded-2xl bg-amber-950/60 border border-amber-500/50 text-xs text-amber-200 leading-relaxed">
            Bot <span className="font-mono font-bold">{tgStatus.botUsername || '@aviator_metabot'}</span> vinculado ao grupo <span className="font-mono font-bold">{tgStatus.chatId}</span>. Para liberar o envio automático direto, adicione o token desse bot (pego no <span className="font-bold">@BotFather</span>) em <span className="font-bold">Settings → Secrets</span> com o nome <span className="font-mono font-bold">TELEGRAM_BOT_TOKEN</span>.
          </div>
        )}

        {tgStatus?.currentBatch && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-sky-300">
                Janela Atual: {tgStatus.currentBatch.hourLabel} • {tgStatus.currentBatch.roomName}
              </span>
              <span className="text-[11px] font-mono text-slate-400">
                {tgStatus.currentBatch.sentToTelegram
                  ? '✅ Enviada ao Telegram'
                  : '📋 Pronta para envio'}
              </span>
            </div>

            <pre className="w-full max-h-52 overflow-y-auto rounded-2xl bg-[#090714] border border-sky-900/50 p-3.5 text-[11px] font-mono text-slate-200 whitespace-pre-wrap leading-relaxed">
              {tgStatus.currentBatch.messageText}
            </pre>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={tgBusy !== null}
                onClick={() => handleTelegramAction('send-now')}
                className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 active:scale-95 disabled:opacity-50 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer transition-all"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{tgBusy === 'send-now' ? 'Enviando...' : 'Enviar Lista Agora'}</span>
              </button>

              <button
                type="button"
                disabled={tgBusy !== null}
                onClick={() => handleTelegramAction('send-correction')}
                className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-purple-700 hover:bg-purple-600 active:scale-95 disabled:opacity-50 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer transition-all"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{tgBusy === 'send-correction' ? 'Auditando...' : 'Enviar Correção'}</span>
              </button>

              <button
                type="button"
                onClick={handleCopyTelegramList}
                className="px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all"
              >
                {copiedTg ? <CheckCheck className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedTg ? 'Copiado' : 'Copiar'}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Header Card */}
      <div className="bg-gradient-to-r from-[#191134] via-[#130d27] to-[#1a1026] border-2 border-amber-500/45 rounded-3xl p-5 sm:p-6 shadow-xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-400/50 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-6 h-6 text-amber-400" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-black text-white">
                Pedidos de Acesso
              </h2>
              <p className="text-xs text-slate-400">
                Aceite ou recuse quem solicitou entrada no aplicativo
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => fetchRequests(false)}
            disabled={isLoading}
            className="px-3.5 py-2 rounded-xl bg-purple-950/80 hover:bg-purple-900 border border-purple-700/60 text-xs font-bold text-purple-200 flex items-center gap-1.5 cursor-pointer transition-all"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-amber-400' : ''}`} />
            <span>Atualizar</span>
          </button>
        </div>

        {/* Filter Pills */}
        <div className="flex items-center gap-2 flex-wrap pt-2 border-t border-purple-900/40">
          <button
            type="button"
            onClick={() => setFilter('pending')}
            className={`px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer ${
              filter === 'pending'
                ? 'bg-amber-500 text-black shadow-md'
                : 'bg-[#0c081a] text-slate-300 border border-purple-900/60 hover:border-amber-500/50'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Pendentes ({pendingCount})</span>
          </button>

          <button
            type="button"
            onClick={() => setFilter('approved')}
            className={`px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer ${
              filter === 'approved'
                ? 'bg-emerald-500 text-black shadow-md'
                : 'bg-[#0c081a] text-slate-300 border border-purple-900/60 hover:border-emerald-500/50'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Aprovados ({approvedCount})</span>
          </button>

          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer ${
              filter === 'all'
                ? 'bg-purple-600 text-white shadow-md'
                : 'bg-[#0c081a] text-slate-300 border border-purple-900/60 hover:border-purple-500/50'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Todos ({requests.length})</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-950/70 border border-rose-600/60 text-xs text-rose-200 font-medium">
          {error}
        </div>
      )}

      {/* Requests List */}
      <div className="space-y-3">
        {isLoading && requests.length === 0 ? (
          <div className="p-10 rounded-3xl bg-[#110c22] border border-purple-900/40 text-center text-xs text-slate-400">
            Carregando pedidos de acesso...
          </div>
        ) : filteredRequests.length === 0 ? (
          <div className="p-10 rounded-3xl bg-[#110c22] border border-purple-900/40 text-center space-y-2">
            <Users className="w-8 h-8 text-purple-400/60 mx-auto" />
            <p className="text-sm font-bold text-slate-200">
              {filter === 'pending'
                ? 'Nenhum pedido pendente no momento'
                : 'Nenhum registro nesta lista'}
            </p>
            <p className="text-xs text-slate-500">
              Novos pedidos enviados na tela “Pedir acesso” aparecem aqui automaticamente.
            </p>
          </div>
        ) : (
          filteredRequests.map((req) => {
            const isBusy = busyId === req.id;
            return (
              <div
                key={req.id}
                className="bg-[#120d24] border border-purple-800/50 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-md"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-base font-black text-white truncate">
                      {req.name}
                    </span>
                    {req.status === 'pending' && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-950 border border-amber-500/60 text-amber-300 text-[10px] font-black uppercase">
                        Pendente
                      </span>
                    )}
                    {req.status === 'approved' && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-950 border border-emerald-500/60 text-emerald-300 text-[10px] font-black uppercase">
                        Vitalício
                      </span>
                    )}
                    {req.status === 'rejected' && (
                      <span className="px-2 py-0.5 rounded-full bg-rose-950 border border-rose-500/60 text-rose-300 text-[10px] font-black uppercase flex items-center gap-1">
                        <XCircle className="w-3 h-3" />
                        Recusado
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400 font-mono">
                    Solicitado em: {req.requestedAt} (BRT)
                    {req.decidedAt ? ` • Atualizado: ${req.decidedAt}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {req.status !== 'approved' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleAction(req.id, 'approve')}
                      className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 disabled:opacity-50 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer transition-all"
                    >
                      <Check className="w-4 h-4" />
                      <span>Aceitar</span>
                    </button>
                  )}

                  {req.status !== 'rejected' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleAction(req.id, 'reject')}
                      className="flex-1 sm:flex-none px-3.5 py-2.5 rounded-xl bg-rose-950 hover:bg-rose-900 active:scale-95 disabled:opacity-50 border border-rose-600/60 text-rose-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all"
                    >
                      <X className="w-4 h-4" />
                      <span>Recusar</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleAction(req.id, 'delete')}
                    title="Remover registro"
                    aria-label="Remover registro"
                    className="p-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-400 hover:text-rose-300 cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

