'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button, IconButton } from '@/components/ui/button';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import {
  BarcodeIcon,
  BuildingIcon,
  CheckSquareIcon,
  ClipboardListIcon,
  CloseIcon,
  DatabaseIcon,
  FileTextIcon,
  FlaskIcon,
  HistoryIcon,
  LabBuddyMark,
  LayersIcon,
  LayoutDashboardIcon,
  LockIcon,
  LogOutIcon,
  MenuIcon,
  PanelLeftIcon,
  ReceiptIcon,
  ServerIcon,
  SettingsIcon,
  UserIcon,
  UsersIcon,
} from '@/components/pilot/icons';
import { NAV_GROUPS, type NavItemDef, type WorkspaceRouteId } from './navigation';

function navIcon(id: WorkspaceRouteId) {
  switch (id) {
    case 'dashboard': return <LayoutDashboardIcon size={16} />;
    case 'reception': return <ClipboardListIcon size={16} />;
    case 'patients': return <UserIcon size={16} />;
    case 'orders': return <FileTextIcon size={16} />;
    case 'billing': return <ReceiptIcon size={16} />;
    case 'specimens': return <BarcodeIcon size={16} />;
    case 'worklist': return <FlaskIcon size={16} />;
    case 'clinical-review': return <CheckSquareIcon size={16} />;
    case 'reports': return <FileTextIcon size={16} />;
    case 'catalog': return <LayersIcon size={16} />;
    case 'masters': return <DatabaseIcon size={16} />;
    case 'administration': return <UsersIcon size={16} />;
    case 'settings': return <SettingsIcon size={16} />;
    case 'audit': return <HistoryIcon size={16} />;
    case 'jobs': return <ServerIcon size={16} />;
    case 'backup': return <DatabaseIcon size={16} />;
    default: return <LayoutDashboardIcon size={16} />;
  }
}

export function AppShell({
  organizationName,
  branchName,
  displayName,
  activeTitle,
  activeRoute,
  navItems,
  canSwitchLocation,
  onNavigate,
  onChangeLocation,
  onLock,
  onSwitchEmployee,
  onLogout,
  children,
}: {
  organizationName: string;
  branchName: string;
  displayName: string;
  activeTitle: string;
  activeRoute: WorkspaceRouteId;
  navItems: ReadonlyArray<NavItemDef>;
  canSwitchLocation: boolean;
  onNavigate: (route: WorkspaceRouteId) => void;
  onChangeLocation: () => void;
  onLock: () => void;
  onSwitchEmployee: () => void;
  onLogout: () => void;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const wasMobileOpenRef = useRef(false);

  useEffect(() => {
    if (mobileOpen) {
      wasMobileOpenRef.current = true;
      const previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      closeButtonRef.current?.focus();

      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          setMobileOpen(false);
          return;
        }
        if (e.key !== 'Tab' || !drawerRef.current) return;
        const focusables = drawerRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (e.shiftKey && (active === first || !drawerRef.current.contains(active))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      };

      window.addEventListener('keydown', onKey);
      return () => {
        document.body.style.overflow = previousOverflow;
        window.removeEventListener('keydown', onKey);
      };
    }

    if (wasMobileOpenRef.current) {
      wasMobileOpenRef.current = false;
      menuButtonRef.current?.focus();
    }
  }, [mobileOpen]);

  function handleSelect(route: WorkspaceRouteId) {
    setMobileOpen(false);
    onNavigate(route);
  }

  function renderNavContent(isMobile: boolean) {
    const compact = !isMobile && collapsed;
    return (
      <div className="flex h-full flex-col">
        {/* Sidebar Brand */}
        <div
          className={cn(
            'flex h-14 shrink-0 items-center border-b border-border px-3',
            compact ? 'justify-center' : 'justify-between gap-2',
          )}
        >
          <button
            type="button"
            data-lb-control="true"
            onClick={() => handleSelect('home')}
            className="flex min-w-0 cursor-pointer items-center gap-2.5 rounded-[8px] px-1 py-1 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            aria-label="LabBuddy workspace home"
            title="LabBuddy"
          >
            <LabBuddyMark
              size={26}
              className="shrink-0 rounded-[7px] dark:ring-1 dark:ring-white/20"
            />
            {!compact && (
              <span className="truncate text-[15px] font-semibold tracking-[-0.02em] text-foreground">
                LabBuddy
              </span>
            )}
          </button>
          {isMobile ? (
            <IconButton
              ref={closeButtonRef}
              aria-label="Close navigation"
              onClick={() => setMobileOpen(false)}
            >
              <CloseIcon size={16} />
            </IconButton>
          ) : (
            !compact && (
              <IconButton
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
                onClick={() => setCollapsed(true)}
              >
                <PanelLeftIcon size={15} />
              </IconButton>
            )
          )}
        </div>

        {/* Navigation Groups */}
        <nav
          aria-label="Workstation"
          className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4"
        >
          {NAV_GROUPS.map(group => {
            const items = navItems.filter(item => item.group === group.id);
            if (items.length === 0) return null;
            return (
              <div key={group.id} className="space-y-0.5">
                {group.label && !compact && (
                  <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.07em] text-muted-foreground">
                    {group.label}
                  </p>
                )}
                {group.label && compact && (
                  <div aria-hidden="true" className="mx-2 my-1.5 border-t border-border" />
                )}
                {items.map(item => {
                  const isActive =
                    activeRoute === item.id ||
                    Boolean(item.match?.includes(activeRoute));
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-lb-control="true"
                      aria-current={isActive ? 'page' : undefined}
                      aria-label={item.label}
                      title={compact ? item.label : undefined}
                      onClick={() => handleSelect(item.id)}
                      className={cn(
                        'flex w-full cursor-pointer items-center rounded-[8px] text-left text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                        compact ? 'h-9 justify-center px-0' : 'h-9 gap-2.5 px-2.5',
                        isActive
                          ? 'bg-[#111111] text-white dark:bg-[#25282d] dark:text-[#f5f5f5] dark:ring-1 dark:ring-[#3a3f47]'
                          : 'text-[var(--lb-text)] hover:bg-[var(--lb-hover-bg)] hover:text-foreground',
                      )}
                    >
                      <span
                        className={cn(
                          'shrink-0',
                          isActive ? 'text-[#6bff91]' : 'text-muted-foreground',
                        )}
                      >
                        {navIcon(item.id)}
                      </span>
                      {!compact && <span className="truncate">{item.label}</span>}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        {/* Bottom Utility */}
        <div className="shrink-0 border-t border-border p-2.5 space-y-1">
          {!isMobile && compact && (
            <button
              type="button"
              data-lb-control="true"
              aria-label="Expand sidebar"
              title="Expand sidebar"
              onClick={() => setCollapsed(false)}
              className="flex h-9 w-full cursor-pointer items-center justify-center rounded-[8px] text-muted-foreground hover:bg-[var(--lb-hover-bg)] hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <PanelLeftIcon size={16} />
            </button>
          )}
          <a
            href="/"
            data-lb-control="true"
            title={compact ? 'System status' : undefined}
            onClick={event => {
              if (!window.dispatchEvent(new Event('staff-exit', { cancelable: true }))) {
                event.preventDefault();
                return;
              }
              setMobileOpen(false);
            }}
            className={cn(
              'flex h-8 items-center rounded-[8px] text-xs font-medium text-muted-foreground hover:bg-[var(--lb-hover-bg)] hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
              compact ? 'justify-center px-0' : 'gap-2.5 px-2.5',
            )}
          >
            <span className="size-2 shrink-0 rounded-full bg-[#36c95d]" aria-hidden="true" />
            {!compact && <span className="truncate">System status</span>}
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="lb-shell flex min-h-screen w-full bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside
        aria-label="Primary navigation"
        className={cn(
          'hidden shrink-0 border-r border-border bg-[var(--lb-sidebar-bg)] lg:sticky lg:top-0 lg:block lg:h-screen transition-[width] duration-150',
          collapsed ? 'w-16' : 'w-[228px]',
        )}
      >
        {renderNavContent(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            aria-hidden="true"
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileOpen(false)}
          />
          <aside
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="relative z-10 flex h-full w-[260px] max-w-[85vw] flex-col border-r border-border bg-[var(--lb-sidebar-bg)] shadow-[var(--lb-shadow-overlay)]"
          >
            {renderNavContent(true)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Slim Sticky Header */}
        <header className="sticky top-0 z-30 flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border bg-card px-4 py-2 sm:px-6 print:hidden">
          <div className="flex min-w-0 items-center gap-3">
            <IconButton
              ref={menuButtonRef}
              aria-label="Open navigation menu"
              aria-expanded={mobileOpen}
              className="lg:hidden"
              onClick={() => setMobileOpen(true)}
            >
              <MenuIcon size={18} />
            </IconButton>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-base font-semibold tracking-[-0.02em] text-foreground">
                  {branchName}
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full border border-mint-border bg-mint-soft px-2 py-0.5 text-[10px] font-medium text-success">
                  <span className="size-1.5 rounded-full bg-[#36c95d]" aria-hidden="true" />
                  Active branch
                </span>
                {activeRoute !== 'home' && (
                  <span className="hidden text-xs text-muted-foreground sm:inline">
                    / <span className="font-medium text-foreground">{activeTitle}</span>
                  </span>
                )}
              </div>
              <p className="truncate text-[11px] text-muted-foreground">
                <span className="font-medium text-[var(--lb-text)]">{organizationName}</span>
                <span aria-hidden="true"> · </span>
                <span>Signed in as {displayName}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <ThemeToggle variant="compact" />
            {canSwitchLocation && (
              <Button variant="secondary" size="sm" onClick={onChangeLocation}>
                <BuildingIcon size={13} />
                <span className="hidden sm:inline">Change location</span>
                <span className="sm:hidden">Branch</span>
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={onLock}>
              <LockIcon size={13} />
              <span className="hidden md:inline">Lock workstation</span>
              <span className="md:hidden">Lock</span>
            </Button>
            <Button variant="ghost" size="sm" onClick={onSwitchEmployee}>
              Switch employee
            </Button>
            <Button variant="ghost" size="sm" onClick={onLogout}>
              <LogOutIcon size={13} />
              Sign out
            </Button>
          </div>
        </header>

        {/* Active Module Content */}
        <div className="mx-auto w-full max-w-[1520px] flex-1 px-4 py-5 sm:px-6">
          {children}
        </div>
      </div>
    </div>
  );
}
