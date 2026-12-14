import React, { useState, useEffect, useCallback } from 'react';
import {
  Settings,
  Lock,
  User,
  Send,
  Clock,
  CheckCircle2,
  XCircle,
  Plane,
  ShieldCheck,
  X,
  Eye,
  EyeOff,
  Loader2,
} from 'lucide-react';
import { AccessSession } from '../types';

interface AccessGateScreenProps {
  onAuthenticated: (session: AccessSession) => void;
  initialPendingName?: string | null;
  lifetimeApprovedName?: string | null;
  onResumeLifetimeAccess?: () => Promise<void>;
}

interface PendingRequestState {
  requestId?: string;
  claimSecret?: string;
  name: string;
  status: 'pending' | 'approved' | 'rejected';
}

export const AccessGateScreen: React.FC<AccessGateScreenProps> = ({
  onAuthenticated,
  initialPendingName = null,
  lifetimeApprovedName = null,
  onResumeLifetimeAccess,
}) => {
  const [userName, setUserName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resumingLifetime, setResumingLifetime] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [pendingReq, setPendingReq] = useState<PendingRequestState | null>(
    initialPendingName ? { name: initialPendingName, status: 'pending' } : null
  );

  // Sync if initialPendingName arrives after mount
  useEffect(() => {
    if (initialPendingName && !pendingReq) {
      setPendingReq({ name: initialPendingName, status: 'pending' });
    }
  }, [initialPendingName, pendingReq]);

  // Admin gear modal states
  const [isAdminModalOpen, setIsAdminModalOpen] = useState(false);
  const [adminNeedsSetup, setAdminNeedsSetup] = useState(false);
  const [loadingAdminState, setLoadingAdminState] = useState(false);
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [adminSubmitting, setAdminSubmitting] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);

  // Open admin gear modal and check whether admin password needs first-run setup
  const handleOpenAdminModal = useCallback(async () => {
    setIsAdminModalOpen(true);
    setAdminError(null);
    setAdminPassword('');
    setAdminConfirmPassword('');
    setLoadingAdminState(true);
    try {
      const res = await fetch('/api/access/admin-state');
      const data = await res.json();
      if (res.ok && data?.ok) {
        setAdminNeedsSetup(Boolean(data.needsSetup));
      }
    } catch {
      setAdminNeedsSetup(false);
    } finally {
      setLoadingAdminState(false);
    }
  }, []);

  // Poll user access approval status every 3s while pending (works with both HttpOnly cookie and memory creds)
  useEffect(() => {
    if (!pendingReq || pendingReq.status !== 'pending') return;

    let cancelled = false;
    const poll = async () => {
      try {
        const res = await fetch('/api/access/status', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({
            requestId: pendingReq.requestId || '',
            claimSecret: pendingReq.claimSecret || '',
          }),
        });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled || !data?.ok) return;

        if (data.status === 'approved' && data.token) {
          onAuthenticated({
            token: data.token,
            role: 'user',
            name: data.name || pendingReq.name,
          });
        } else if (data.status === 'rejected') {
          setPendingReq((prev) => (prev ? { ...prev, status: 'rejected' } : null));
        }
      } catch {
        // Ignore transient network drops on mobile
      }
    };

    const timer = window.setInterval(poll, 3000);
    poll();
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [pendingReq, onAuthenticated]);

  const handleRequestAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = userName.trim();
    if (trimmed.length < 2) {
      setRequestError('Digite seu nome para pedir acesso.');
      return;
    }

    setSubmitting(true);
    setRequestError(null);
    try {
      const res = await fetch('/api/access/request', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setRequestError(data?.error || 'Não foi possível enviar o pedido. Tente novamente.');
        return;
      }
      if (data.status === 'approved' && data.token) {
        onAuthenticated({
          token: data.token,
          role: 'user',
          name: data.name || trimmed,
        });
        return;
      }
      setPendingReq({
        requestId: data.requestId,
        claimSecret: data.claimSecret,
        name: data.name,
        status: 'pending',
      });
    } catch {
      setRequestError('Sem conexão com o servidor. Verifique sua internet e tente novamente.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const pwd = adminPassword.trim();
    if (!pwd) {
      setAdminError('Digite a senha do administrador.');
      return;
    }
    if (adminNeedsSetup) {
      if (pwd.length < 4) {
        setAdminError('A senha deve ter pelo menos 4 caracteres.');
        return;
      }
      if (pwd !== adminConfirmPassword.trim()) {
        setAdminError('As senhas não coincidem.');
        return;
      }
    }

    setAdminSubmitting(true);
    setAdminError(null);
    try {
      const endpoint = adminNeedsSetup ? '/api/access/admin/setup' : '/api/access/admin/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ password: pwd }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        if (data?.needsSetup) {
          setAdminNeedsSetup(true);
        }
        setAdminError(data?.error || 'Falha na autenticação do administrador.');
        return;
      }
      onAuthenticated({
        token: data.token,
        role: 'admin',
        name: data.name || 'Administrador',
      });
    } catch {
      setAdminError('Erro de conexão ao autenticar.');
    } finally {
      setAdminSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full bg-[#070510] text-slate-100 relative flex flex-col items-center justify-center px-4 py-8 overflow-x-hidden selection:bg-purple-600 selection:text-white">
      {/* Subtle Ambient Glow */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[360px] h-[360px] rounded-full bg-purple-700/20 blur-[100px]" />
        <div className="absolute -bottom-24 left-1/2 -translate-x-1/2 w-[300px] h-[300px] rounded-full bg-pink-600/15 blur-[100px]" />
      </div>

      {/* Top-Right Admin Gear Icon Button */}
      <button
        id="btn-admin-gear"
        type="button"
        onClick={handleOpenAdminModal}
        aria-label="Acesso do Administrador"
        title="Acesso do Administrador"
        className="fixed top-4 right-4 sm:top-6 sm:right-6 z-30 w-11 h-11 rounded-2xl bg-[#151029]/90 hover:bg-purple-900/70 active:scale-95 border border-purple-700/60 text-purple-200 hover:text-amber-300 flex items-center justify-center shadow-lg shadow-black/50 transition-all cursor-pointer"
      >
        <Settings className="w-5 h-5" />
      </button>

      {/* Main Centered "Pedir acesso" Card */}
      <div className="relative z-10 w-full max-w-md bg-gradient-to-b from-[#16102d] via-[#110c23] to-[#0c081a] border-2 border-purple-600/45 rounded-3xl p-6 sm:p-8 shadow-[0_0_50px_rgba(147,51,234,0.2)] space-y-6">
        {/* Brand Badge */}
        <div className="flex flex-col items-center text-center space-y-3">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-pink-500 via-purple-600 to-amber-500 p-[2px] shadow-xl shadow-purple-950/60">
            <div className="w-full h-full rounded-[14px] bg-[#0e0a1d] flex items-center justify-center">
              <Plane className="w-8 h-8 text-amber-400 -rotate-12" />
            </div>
          </div>

          <div>
            <span className="inline-block text-[10px] font-black uppercase tracking-[0.2em] text-pink-300 bg-pink-950/70 border border-pink-500/40 px-3 py-1 rounded-full mb-2">
              Analista Bravo • BRABOBET
            </span>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
              Pedir acesso
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-1.5 leading-relaxed">
              {pendingReq
                ? pendingReq.status === 'rejected'
                  ? 'Seu pedido de acesso não foi aprovado pelo administrador.'
                  : 'Seu pedido foi enviado! Assim que o administrador aceitar, você entrará automaticamente.'
                : 'Informe seu nome abaixo para solicitar liberação de entrada no aplicativo.'}
            </p>
          </div>
        </div>

        {/* Lifetime Quick Re-Enter Banner (if approved user tapped Sair) */}
        {!pendingReq && lifetimeApprovedName && onResumeLifetimeAccess && (
          <div className="p-4 rounded-2xl bg-emerald-950/50 border border-emerald-500/50 space-y-3 text-center">
            <div className="flex items-center justify-center gap-2 text-emerald-300 text-xs font-black uppercase tracking-wide">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Acesso Vitalício Liberado ({lifetimeApprovedName})</span>
            </div>
            <button
              type="button"
              disabled={resumingLifetime}
              onClick={async () => {
                setResumingLifetime(true);
                try {
                  await onResumeLifetimeAccess();
                } finally {
                  setResumingLifetime(false);
                }
              }}
              className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] disabled:opacity-60 text-white font-black text-xs uppercase tracking-wider cursor-pointer transition-all"
            >
              {resumingLifetime ? 'Entrando...' : 'Entrar no App Automaticamente'}
            </button>
          </div>
        )}

        {/* Form OR Waiting State */}
        {!pendingReq ? (
          <form onSubmit={handleRequestAccess} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="access-user-name"
                className="block text-xs font-bold uppercase tracking-wider text-purple-200"
              >
                Seu Nome
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-purple-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="access-user-name"
                  type="text"
                  autoComplete="name"
                  maxLength={60}
                  value={userName}
                  onChange={(e) => {
                    setUserName(e.target.value);
                    if (requestError) setRequestError(null);
                  }}
                  placeholder="Digite seu nome..."
                  className="w-full pl-10 pr-4 py-3.5 rounded-2xl bg-[#0a0716] border border-purple-800/70 focus:border-pink-500 focus:ring-2 focus:ring-pink-500/25 text-sm sm:text-base text-white placeholder-slate-500 outline-none transition-all"
                />
              </div>
            </div>

            {requestError && (
              <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-600/60 text-xs text-rose-200 font-medium">
                {requestError}
              </div>
            )}

            <button
              id="btn-submit-access-request"
              type="submit"
              disabled={submitting}
              className="w-full py-3.5 px-5 rounded-2xl bg-gradient-to-r from-pink-600 via-purple-600 to-indigo-600 hover:from-pink-500 hover:to-indigo-500 active:scale-[0.98] disabled:opacity-60 text-white font-black text-sm uppercase tracking-wider flex items-center justify-center gap-2 shadow-xl shadow-pink-950/60 transition-all cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Enviando pedido...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>Pedir Acesso</span>
                </>
              )}
            </button>
          </form>
        ) : pendingReq.status === 'pending' ? (
          <div className="space-y-4">
            <div className="p-5 rounded-2xl bg-[#0c091a] border border-amber-500/50 text-center space-y-3">
              <div className="w-12 h-12 mx-auto rounded-full bg-amber-500/15 border border-amber-400/50 flex items-center justify-center">
                <Clock className="w-6 h-6 text-amber-400 animate-pulse" />
              </div>
              <div>
                <p className="text-sm font-black text-white">Aguardando aprovação</p>
                <p className="text-xs text-amber-200/90 mt-1">
                  Pedido enviado em nome de <span className="font-bold text-white">{pendingReq.name}</span>
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 text-[11px] text-slate-400 font-mono">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-pink-400" />
                <span>Verificando liberação automaticamente...</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setPendingReq(null);
                setRequestError(null);
              }}
              className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-slate-300 cursor-pointer transition-colors"
            >
              Enviar com outro nome
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="p-5 rounded-2xl bg-rose-950/50 border border-rose-600/60 text-center space-y-2.5">
              <XCircle className="w-10 h-10 text-rose-400 mx-auto" />
              <p className="text-sm font-black text-rose-100">Acesso recusado</p>
              <p className="text-xs text-rose-200/80">
                O administrador não liberou o pedido de <span className="font-bold">{pendingReq.name}</span>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setPendingReq(null);
                setUserName('');
                setRequestError(null);
              }}
              className="w-full py-3 rounded-2xl bg-purple-700 hover:bg-purple-600 text-white text-xs font-black uppercase tracking-wider cursor-pointer transition-colors"
            >
              Solicitar novamente
            </button>
          </div>
        )}

        {/* Minimal Footer */}
        <div className="pt-3 border-t border-purple-900/40 flex items-center justify-center gap-2 text-[11px] text-slate-500">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          <span>Laura AI • Acesso Seguro</span>
        </div>
      </div>

      {/* Admin Password Modal (Opened via Top-Right Gear Icon) */}
      {isAdminModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setIsAdminModalOpen(false)}
        >
          <div
            className="w-full max-w-sm bg-[#130e26] border-2 border-amber-500/50 rounded-3xl p-6 shadow-2xl space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-400/50 flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5 text-amber-400" />
                </div>
                <div>
                  <h2 className="text-base font-black text-white">
                    {adminNeedsSetup ? 'Criar Senha do Admin' : 'Acesso do Admin'}
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    {adminNeedsSetup
                      ? 'Primeiro acesso: defina sua senha de administrador'
                      : 'Digite sua senha para entrar e aprovar pedidos'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsAdminModalOpen(false)}
                className="w-8 h-8 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center cursor-pointer"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {loadingAdminState ? (
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                <span>Verificando...</span>
              </div>
            ) : (
              <form onSubmit={handleAdminSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="admin-password-input"
                    className="block text-xs font-bold uppercase tracking-wider text-amber-200"
                  >
                    {adminNeedsSetup ? 'Nova Senha do Administrador' : 'Senha do Administrador'}
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-amber-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="admin-password-input"
                      type={showPassword ? 'text' : 'password'}
                      autoFocus
                      value={adminPassword}
                      onChange={(e) => {
                        setAdminPassword(e.target.value);
                        if (adminError) setAdminError(null);
                      }}
                      placeholder="Digite a senha..."
                      className="w-full pl-10 pr-10 py-3 rounded-xl bg-[#090614] border border-purple-800 focus:border-amber-400 text-sm text-white placeholder-slate-500 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                      aria-label="Mostrar ou ocultar senha"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {adminNeedsSetup && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="admin-confirm-password-input"
                      className="block text-xs font-bold uppercase tracking-wider text-amber-200"
                    >
                      Confirmar Senha
                    </label>
                    <input
                      id="admin-confirm-password-input"
                      type={showPassword ? 'text' : 'password'}
                      value={adminConfirmPassword}
                      onChange={(e) => {
                        setAdminConfirmPassword(e.target.value);
                        if (adminError) setAdminError(null);
                      }}
                      placeholder="Repita a senha..."
                      className="w-full px-3.5 py-3 rounded-xl bg-[#090614] border border-purple-800 focus:border-amber-400 text-sm text-white placeholder-slate-500 outline-none"
                    />
                  </div>
                )}

                {adminError && (
                  <div className="p-2.5 rounded-xl bg-rose-950/80 border border-rose-600/60 text-xs text-rose-200 font-medium">
                    {adminError}
                  </div>
                )}

                <button
                  id="btn-admin-login-submit"
                  type="submit"
                  disabled={adminSubmitting}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 active:scale-[0.98] disabled:opacity-60 text-black font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg cursor-pointer transition-all"
                >
                  {adminSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Entrando...</span>
                    </>
                  ) : (
                    <span>{adminNeedsSetup ? 'Salvar Senha e Entrar' : 'Entrar como Admin'}</span>
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
