// Sidebar for people who work for a Travel partner (a licensed operator). One page: the events waiting for their decision.
import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { CalendarCheck, LogOut, X, Plane } from 'lucide-react';
import { useUIStore } from '@/store/uiStore';
import { useAuthStore } from '@/store/authStore';
import { cn } from '@/utils/helpers';
import logo from '@/assets/images/runserv_light.png';

const TravelPartnerSidebar: React.FC = () => {
  const { sidebarOpen, setSidebarOpen, isMobile } = useUIStore();
  const { user, logout } = useAuthStore();
  const navigate = useNavigate();
  const t = user?.travelPartner;
  const close = () => setSidebarOpen(false);
  return (
    <>
      {isMobile && sidebarOpen && <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-20" onClick={close} />}
      <aside data-testid="travel-sidebar" className={cn('flex flex-col z-30 transition-all duration-300 bg-[#0f1623]', isMobile ? 'fixed inset-y-0 left-0' : 'relative', sidebarOpen ? 'w-[232px]' : isMobile ? '-translate-x-full' : 'w-0 overflow-hidden')}>
        <div className="h-0.5 w-full bg-primary-500 flex-shrink-0" />
        <div className="flex items-center justify-between h-14 px-4 flex-shrink-0">
          <img src={logo} alt="Runserv" className="h-7 w-auto" />
          {isMobile && <button onClick={close} className="w-7 h-7 flex items-center justify-center rounded-lg text-white/40 hover:text-white hover:bg-white/10"><X className="h-4 w-4" /></button>}
        </div>
        <div className="mx-3 mb-2 px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-primary-600 flex items-center justify-center flex-shrink-0"><Plane className="h-4 w-4 text-white" /></div>
            <div className="min-w-0"><p className="text-sm font-semibold text-white truncate leading-tight">{t?.partnerName}</p><p className="text-[11px] text-white/50 mt-0.5">Travel partner · {t?.role === 'VIEWER' ? 'View only' : t?.role === 'OWNER' ? 'Owner' : 'Approver'}</p></div>
          </div>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 pb-4">
          <NavLink to="/" end onClick={() => isMobile && close()} className={({ isActive }) => cn('flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium mb-0.5', isActive ? 'bg-white/10 text-white' : 'text-white/60 hover:bg-white/10 hover:text-white/90')}>
            <span className="flex items-center justify-center w-8 h-8 rounded-lg flex-shrink-0"><CalendarCheck className="h-4 w-4" /></span><span className="flex-1">Events</span>
          </NavLink>
        </nav>
        <div className="px-3 pb-4 flex-shrink-0">
          <button onClick={() => { logout(); navigate('/login'); }} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-white/50 hover:bg-white/10 hover:text-white/90 transition-colors"><LogOut className="h-4 w-4" /> Sign out</button>
        </div>
      </aside>
    </>
  );
};
export default TravelPartnerSidebar;
