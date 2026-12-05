"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  Briefcase,
  Eye,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Search,
  Sliders,
  Sun,
  User,
  X,
} from "lucide-react";
import { useAuth } from "@/components/auth-context";
import { useTheme } from "@/components/theme-provider";
import { BrandMark } from "@/components/brand-mark";

interface NavItem {
  label: string;
  href: string;
  matchPrefix?: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { label: "Overview", href: "/app/dashboard", icon: LayoutDashboard },
  { label: "Research", href: "/app/research", icon: Search },
  { label: "Portfolio", href: "/app/portfolio", icon: Briefcase },
  { label: "Watchlists", href: "/app/watchlists", icon: Eye },
  { label: "Simulations", href: "/app/simulation", icon: Sliders },
  {
    label: "Learning",
    href: "/app/learning",
    matchPrefix: "/app/learning",
    icon: BookOpen,
  },
  { label: "Profile", href: "/app/profile", icon: User },
];

export function ThemeToggleButton() {
  const { theme, toggleTheme } = useTheme();
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={
        theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
      }
      title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-hairline bg-surface hover:bg-subtle text-ink-secondary hover:text-ink-primary transition-colors"
    >
      {theme === "dark" ? (
        <Sun className="h-4 w-4" />
      ) : (
        <Moon className="h-4 w-4" />
      )}
    </button>
  );
}

interface AppShellProps {
  children: React.ReactNode;
  maxWidthClass?: string;
  rightSlot?: React.ReactNode;
}

export function AppShell({
  children,
  maxWidthClass = "max-w-7xl",
  rightSlot,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileMenuOpen]);

  const handleLogout = async () => {
    await logout();
    router.push("/login");
  };

  const isActive = (item: NavItem) => {
    if (item.matchPrefix) {
      return pathname.startsWith(item.matchPrefix);
    }
    return pathname === item.href;
  };

  return (
    <div className="min-h-screen bg-canvas text-ink-primary flex flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:px-3 focus:py-2 focus:rounded-lg focus:bg-brand focus:text-white focus:text-xs focus:font-semibold"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-40 h-14 border-b border-hairline bg-surface/90 backdrop-blur-md">
        <div
          className={`${maxWidthClass} mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4`}
        >
          {/* Left: Brand + Desktop Navigation */}
          <div className="flex items-center gap-6 min-w-0">
            <Link
              href="/app/dashboard"
              className="flex items-center gap-2.5 shrink-0 focus-visible:rounded-md"
            >
              <BrandMark className="h-7 w-7" />
              <span className="text-base font-bold tracking-tight text-ink-primary">
                FinSight
              </span>
            </Link>

            <nav
              aria-label="Primary workspace navigation"
              className="hidden lg:flex items-center gap-1"
            >
              {NAV_ITEMS.map((item) => {
                const active = isActive(item);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? "bg-brand-tint text-brand-ink"
                        : "text-ink-muted hover:text-ink-primary hover:bg-subtle"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Right: Optional Page Slot, Theme Toggle, User & Logout, Mobile Menu */}
          <div className="flex items-center gap-2 shrink-0">
            {rightSlot}
            <ThemeToggleButton />

            {user && (
              <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-hairline">
                <Link
                  href="/app/profile"
                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-ink-secondary hover:text-ink-primary hover:bg-subtle transition-colors max-w-[140px] truncate"
                  title={user.email}
                >
                  {user.name}
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  aria-label="Log out"
                  title="Sign out"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-hairline bg-surface hover:bg-subtle text-xs font-medium text-ink-muted hover:text-ink-primary transition-colors"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden xl:inline">Sign out</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-workspace-nav"
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              className="lg:hidden h-9 w-9 inline-flex items-center justify-center rounded-lg border border-hairline bg-surface hover:bg-subtle text-ink-secondary"
            >
              {mobileMenuOpen ? (
                <X className="h-4 w-4" />
              ) : (
                <Menu className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        {/* Mobile / Tablet Navigation Drawer */}
        {mobileMenuOpen && (
          <div
            id="mobile-workspace-nav"
            className="lg:hidden border-b border-hairline bg-surface shadow-popover px-4 py-3 space-y-2"
          >
            <nav
              aria-label="Mobile workspace navigation"
              className="grid grid-cols-2 sm:grid-cols-4 gap-1.5"
            >
              {NAV_ITEMS.map((item) => {
                const active = isActive(item);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`flex items-center gap-2 px-3 py-2.5 rounded-lg text-xs font-semibold transition-colors ${
                      active
                        ? "bg-brand-tint text-brand-ink"
                        : "text-ink-secondary hover:bg-subtle hover:text-ink-primary"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            {user && (
              <div className="pt-2 border-t border-hairline flex items-center justify-between text-xs">
                <div className="truncate">
                  <span className="font-semibold text-ink-primary">
                    {user.name}
                  </span>
                  <span className="text-ink-muted ml-1.5">({user.email})</span>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-hairline bg-subtle text-xs font-medium text-ink-secondary hover:text-ink-primary"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign out</span>
                </button>
              </div>
            )}
          </div>
        )}
      </header>

      <main
        id="main-content"
        className={`flex-1 w-full ${maxWidthClass} mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8`}
      >
        {children}
      </main>
    </div>
  );
}
