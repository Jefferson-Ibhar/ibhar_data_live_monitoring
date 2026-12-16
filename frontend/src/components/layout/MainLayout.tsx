import React, { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { BottomNav } from './BottomNav';
import { useMonitoring } from '../../hooks/useMonitoring';
import { EmergencyAlertModal } from '../alerts/EmergencyAlertModal';
import { ChristmasTheme } from '../ChristmasTheme/ChristmasTheme';
import { NewYearTheme } from '../NewYearTheme/NewYearTheme';
import { useChristmasTheme } from '../../hooks/useChristmasTheme';
import { useNewYearTheme } from '../../hooks/useNewYearTheme';
import '../seasonal/seasonal.css';

export const MainLayout: React.FC = () => {
  const [isSidebarExpanded, setIsSidebarExpanded] = useState(false);
  const { alerts, markAlertAsRead } = useMonitoring();
  const christmasActive = useChristmasTheme();
  const newYear = useNewYearTheme();
  const seasonalClass = christmasActive
    ? ' seasonal-theme-active christmas-theme-active'
    : newYear !== null
      ? ' seasonal-theme-active new-year-theme-active'
      : '';

  return (
    <div className={`flex min-h-screen bg-white dark:bg-slate-950 transition-colors duration-300${seasonalClass}`}>
      {/* Seasonal decorations (IST): Christmas December 1-28, New Year December 30 - January 30 */}
      {christmasActive && <ChristmasTheme />}
      {newYear !== null && <NewYearTheme year={newYear} />}

      {/* Global Emergency Alert Siren & Video Modal */}
      <EmergencyAlertModal alerts={alerts} onAcknowledgeAlert={markAlertAsRead} />

      {/* Desktop Floating Sidebar */}
      <Sidebar isExpanded={isSidebarExpanded} setIsExpanded={setIsSidebarExpanded} />

      {/* Main Content Area */}
      <div className={`flex-1 flex flex-col min-w-0 pb-16 md:pb-0 transition-all duration-300 ${
        isSidebarExpanded ? 'md:pl-[272px]' : 'md:pl-[96px]'
      }`}>
        <Header />
        <main className="flex-1 p-2 sm:p-3 md:p-4 w-full max-w-full space-y-4">
          <Outlet />
        </main>
      </div>

      {/* Mobile Bottom Bar */}
      <BottomNav />
    </div>
  );
};
