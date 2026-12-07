'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { PanelLeft } from 'lucide-react';
import AccountSidebar from '@/components/dashboard/AccountSidebar';
import { usePortalName } from '@/components/PortalName';

const STORAGE_KEY = 'portal-sidebar';

type SidebarControls = {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
};

const SidebarContext = createContext<SidebarControls | null>(null);

export function SidebarMenuButton() {
  const ctx = useContext(SidebarContext);
  if (!ctx || ctx.open) return null;
  return (
    <button
      type="button"
      onClick={ctx.onOpen}
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/80 text-gray-700 shadow-sm hover:text-indigo-700"
      title="Open menu"
      aria-label="Open menu"
    >
      <PanelLeft className="w-5 h-5" />
    </button>
  );
}

export default function DashboardShell({ children }: { children: ReactNode }) {
  usePortalName();
  const [open, setOpen] = useState(true);

  useEffect(() => {
    try {
      if (localStorage.getItem(STORAGE_KEY) === 'closed') setOpen(false);
    } catch {
      // ignore
    }
  }, []);

  const setOpenPersist = (next: boolean) => {
    setOpen(next);
    try {
      localStorage.setItem(STORAGE_KEY, next ? 'open' : 'closed');
    } catch {
      // ignore
    }
  };

  const controls: SidebarControls = {
    open,
    onOpen: () => setOpenPersist(true),
    onClose: () => setOpenPersist(false),
  };

  return (
    <SidebarContext.Provider value={controls}>
      <AccountSidebar open={open} onClose={controls.onClose} />
      <div className={open ? 'pl-[4.75rem] transition-[padding] duration-200' : ''}>{children}</div>
    </SidebarContext.Provider>
  );
}
