import React from 'react';
import { SidebarTabId } from '../types';
import { Plane, Zap } from 'lucide-react';

interface StrategySidebarProps {
  activeTab: SidebarTabId;
  onSelectTab: (tab: SidebarTabId) => void;
  candlesCount: number;
  isAdmin?: boolean;
  pendingAccessCount?: number;
}

interface MenuItem {
  id: SidebarTabId;
  label: string;
  emoji: string;
  dotColor: string;
  badge?: string;
}

export const StrategySidebar: React.FC<StrategySidebarProps> = ({
  activeTab,
  onSelectTab,
  candlesCount,
  isAdmin = false,
  pendingAccessCount = 0,
}) => {
  const visibleItems: MenuItem[] = [
    {
      id: 'laura_ai',
      label: 'LAURA AI (VOZ)',
      emoji: '🎙️',
      dotColor: 'bg-pink-500 shadow-[0_0_10px_#ec4899]',
      badge: 'VOZ',
    },
    ...(isAdmin
      ? [
          {
            id: 'admin_access' as SidebarTabId,
            label: 'PEDIDOS DE ACESSO',
            emoji: '🛡️',
            dotColor: 'bg-amber-400 shadow-[0_0_10px_#fbbf24]',
            badge: pendingAccessCount > 0 ? String(pendingAccessCount) : 'ADMIN',
          },
        ]
      : []),
  ];

  // For regular users on mobile, only Laura AI exists — keep Android viewport clean without an extra bar
  if (!isAdmin) {
    return (
      <aside
        id="strategy-sidebar"
        className="hidden lg:flex w-64 shrink-0 bg-[#090714] border-r border-purple-950/60 p-4 flex-col justify-between"
      >
        <div className="space-y-2">
          <div className="px-2 py-2 mb-2 flex items-center justify-between border-b border-purple-900/30">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-lg bg-purple-950 flex items-center justify-center border border-purple-800/60">
                <Zap className="w-3.5 h-3.5 text-amber-400" />
              </div>
              <span className="text-[11px] font-black uppercase tracking-wider text-purple-300">
                Menu
              </span>
            </div>
            {candlesCount > 0 && (
              <span className="text-[10px] font-mono text-emerald-400 bg-emerald-950/60 px-2 py-0.5 rounded-full border border-emerald-800/50">
                {candlesCount.toLocaleString()} velas
              </span>
            )}
          </div>

          <nav className="space-y-1.5" aria-label="Menu">
            {visibleItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  id={`tab-${item.id}`}
                  onClick={() => onSelectTab(item.id)}
                  type="button"
                  className={`w-full group relative flex items-center justify-between px-4 py-3 rounded-2xl transition-all duration-200 cursor-pointer text-left ${
                    isActive
                      ? 'bg-[#140f29] border-2 border-purple-500 shadow-[0_0_18px_rgba(168,85,247,0.45)] text-white'
                      : 'bg-transparent hover:bg-purple-950/30 border border-transparent hover:border-purple-900/40 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="text-lg shrink-0 select-none">{item.emoji}</span>
                    <span className="text-[13px] font-extrabold tracking-wide truncate text-white">
                      {item.label}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 ml-2">
                    {item.badge && (
                      <span className="text-[9px] font-black px-1.5 py-0.5 rounded-md bg-emerald-500 text-black">
                        {item.badge}
                      </span>
                    )}
                    <span className={`w-2.5 h-2.5 rounded-full ${item.dotColor}`} />
                  </div>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="pt-4 mt-4 border-t border-purple-900/30 px-2 text-[11px] text-purple-300/50 flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Plane className="w-3.5 h-3.5 text-amber-400" />
            <span className="font-semibold text-slate-400">Analista Bravo</span>
          </div>
          <span className="font-mono text-[10px] text-purple-400">VIP</span>
        </div>
      </aside>
    );
  }

  return (
    <aside
      id="strategy-sidebar"
      className="w-full lg:w-68 shrink-0 bg-[#090714] border-b lg:border-b-0 lg:border-r border-purple-950/60 p-2.5 sm:p-4 flex flex-col justify-between"
    >
      <div className="space-y-2">
        <div className="hidden lg:flex px-2 py-2 mb-2 items-center justify-between border-b border-purple-900/30">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-lg bg-purple-950 flex items-center justify-center border border-purple-800/60">
              <Zap className="w-3.5 h-3.5 text-amber-400" />
            </div>
            <span className="text-[11px] font-black uppercase tracking-wider text-purple-300">
              Painel Admin
            </span>
          </div>
        </div>

        <nav className="grid grid-cols-2 lg:grid-cols-1 gap-2" aria-label="Navegação Principal">
          {visibleItems.map((item) => {
            const isActive = activeTab === item.id;
            const isPendingAlert = item.id === 'admin_access' && pendingAccessCount > 0;
            return (
              <button
                key={item.id}
                id={`tab-${item.id}`}
                onClick={() => onSelectTab(item.id)}
                type="button"
                className={`w-full group relative flex items-center justify-between px-3 sm:px-4 py-2.5 sm:py-3 rounded-2xl transition-all duration-200 cursor-pointer text-left ${
                  isActive
                    ? 'bg-[#140f29] border-2 border-purple-500 shadow-[0_0_18px_rgba(168,85,247,0.45)] text-white'
                    : 'bg-[#0e0a1d] hover:bg-purple-950/40 border border-purple-900/40 text-slate-300 hover:text-white'
                }`}
              >
                <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                  <span className="text-base sm:text-lg shrink-0 select-none">{item.emoji}</span>
                  <span className="text-[11px] sm:text-[13px] font-extrabold tracking-wide truncate">
                    {item.label}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 ml-1.5">
                  {item.badge && (
                    <span
                      className={`text-[9px] font-black px-1.5 py-0.5 rounded-md ${
                        isPendingAlert ? 'bg-amber-400 text-black animate-pulse' : 'bg-emerald-500 text-black'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="hidden lg:flex pt-4 mt-4 border-t border-purple-900/30 px-2 text-[11px] text-purple-300/50 items-center justify-between">
        <div className="flex items-center gap-1.5">
          <Plane className="w-3.5 h-3.5 text-amber-400" />
          <span className="font-semibold text-slate-400">Analista Bravo</span>
        </div>
        <span className="font-mono text-[10px] text-amber-400">ADMIN</span>
      </div>
    </aside>
  );
};
