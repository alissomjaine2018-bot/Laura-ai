import React from 'react';
import { Plane, LogOut, ShieldCheck } from 'lucide-react';

interface HeaderProps {
  onOpenSettings: () => void;
  onExportCSV?: () => void;
  onOpenRadarLive?: () => void;
  onOpenLauraAi?: () => void;
  onOpenAdminAccess?: () => void;
  onLogout?: () => void;
  userName?: string;
  isAdmin?: boolean;
  pendingAccessCount?: number;
  hasCandles?: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  onOpenLauraAi,
  onOpenAdminAccess,
  onLogout,
  userName,
  isAdmin = false,
  pendingAccessCount = 0,
}) => {
  return (
    <header className="border-b border-purple-900/40 bg-[#0e0c16]/95 backdrop-blur-md sticky top-0 z-30 px-3 sm:px-6 py-2.5 sm:py-3 shadow-xl shadow-black/40">
      <div className="max-w-[1600px] mx-auto flex items-center justify-between gap-2">
        {/* Brand identity */}
        <button
          type="button"
          onClick={onOpenLauraAi}
          className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
        >
          <div className="relative flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-purple-600 via-indigo-700 to-amber-500 p-[1.5px] shadow-lg shadow-purple-900/30 shrink-0">
            <div className="w-full h-full bg-[#0d0a17] rounded-[9px] flex items-center justify-center">
              <Plane className="w-5 h-5 text-amber-400 rotate-[-20deg]" />
            </div>
          </div>

          <div className="min-w-0">
            <h1 className="text-base sm:text-xl font-extrabold tracking-tight bg-gradient-to-r from-white via-amber-200 to-amber-400 bg-clip-text text-transparent truncate">
              Analista Bravo
            </h1>
            <p className="text-[10px] sm:text-xs text-purple-300/70 font-medium truncate">
              Laura AI • BRABOBET
            </p>
          </div>
        </button>

        {/* Action Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          {/* Official API Live Badge (Desktop) */}
          <div className="hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-950/60 border border-emerald-600/50 text-emerald-300 text-xs font-mono font-bold">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping inline-block" />
            <span>API OFICIAL: BRABOBET</span>
          </div>

          {/* Admin Quick Access Tab Button */}
          {isAdmin && onOpenAdminAccess && (
            <button
              id="btn-header-admin-access"
              type="button"
              onClick={onOpenAdminAccess}
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/60 text-amber-200 text-xs font-black cursor-pointer transition-all"
              title="Aceitar pedidos de acesso"
            >
              <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="hidden sm:inline">Pedidos</span>
              {pendingAccessCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-black text-[10px] font-black leading-none">
                  {pendingAccessCount}
                </span>
              )}
            </button>
          )}

          {/* Logged-in User Label */}
          {userName && (
            <span className="hidden sm:inline-flex items-center px-2.5 py-1.5 rounded-xl bg-purple-950/70 border border-purple-800/60 text-purple-200 text-xs font-bold max-w-[140px] truncate">
              {isAdmin ? 'Admin' : userName}
            </span>
          )}

          {/* Logout Button */}
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-rose-950/80 border border-slate-700 hover:border-rose-700/60 text-slate-300 hover:text-rose-200 text-xs font-bold cursor-pointer transition-all"
              title="Sair"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden xs:inline">Sair</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
