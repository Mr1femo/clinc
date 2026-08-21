"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname, useRouter } from "@/i18n/routing";
import { useAuth } from "@/features/auth/auth-provider";
import { api } from "@/lib/api";
import {
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  FlaskConical,
  HeartPulse,
  LayoutDashboard,
  Languages,
  LogOut,
  Pill,
  Plus,
  Share2,
  Scan,
  ScrollText,
  Search,
  Settings,
  Stethoscope,
  UserCog,
  Users,
  Wallet,
} from "lucide-react";

const items = [
  { href: "/dashboard", key: "dashboard", icon: LayoutDashboard, roles: null as string[] | null, permission: null as string | null },
  { href: "/appointments", key: "appointments", icon: CalendarDays, roles: ["SUPER_ADMIN", "CENTER_ADMIN", "DOCTOR", "NURSE", "RECEPTIONIST", "MANAGER"], permission: null },
  { href: "/patients", key: "patients", icon: Users, roles: ["SUPER_ADMIN", "CENTER_ADMIN", "DOCTOR", "NURSE", "RECEPTIONIST", "LAB_TECH", "PHARMACIST", "RADIOLOGY_TECH", "REFERRAL_COORDINATOR", "MANAGER"], permission: null },
  { href: "/laboratory", key: "laboratory", icon: FlaskConical, roles: null, permission: "lab:queue" },
  { href: "/pharmacy", key: "pharmacy", icon: Pill, roles: null, permission: "pharmacy:queue" },
  { href: "/nursing", key: "nursing", icon: HeartPulse, roles: null, permission: "nursing:queue" },
  { href: "/radiology", key: "radiology", icon: Scan, roles: null, permission: "radiology:queue" },
  { href: "/referrals", key: "referrals", icon: Share2, roles: null, permission: "referral:queue" },
  { href: "/billing", key: "billing", icon: Wallet, roles: ["SUPER_ADMIN", "CENTER_ADMIN", "RECEPTIONIST", "ACCOUNTANT", "MANAGER"], permission: null },
  { href: "/admin/users", key: "users", icon: UserCog, roles: ["SUPER_ADMIN", "CENTER_ADMIN"], permission: null },
  { href: "/admin/departments", key: "departments", icon: Building2, roles: ["SUPER_ADMIN", "CENTER_ADMIN", "MANAGER"], permission: null },
  { href: "/admin/audit", key: "audit", icon: ScrollText, roles: ["SUPER_ADMIN", "CENTER_ADMIN", "MANAGER"], permission: null },
  { href: "/reports", key: "reports", icon: BarChart3, roles: ["SUPER_ADMIN", "CENTER_ADMIN", "MANAGER", "ACCOUNTANT"], permission: null },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const t = useTranslations();
  const { user, logout, hasRole, has, loading } = useAuth();
  const pathname = usePathname();
  const locale = useLocale();
  const router = useRouter();
  const [unread, setUnread] = useState(0);
  const [q, setQ] = useState("");

  useEffect(() => {
    if (!user) return;
    api<{ count: number }>("/notifications/unread-count")
      .then((n) => setUnread(n.count ?? 0))
      .catch(() => setUnread(0));
  }, [user, pathname]);

  const nav = useMemo(
    () =>
      items.filter((i) => {
        if (i.permission) return has(i.permission);
        return !i.roles || hasRole(...i.roles);
      }),
    [user, pathname, has, hasRole],
  );

  if (loading) return <div className="p-10 text-sm text-muted">{t("common.loading")}</div>;
  if (!user) return null;

  const name = locale === "ar" ? user.fullNameAr : user.fullNameEn;
  const createHref = hasRole("RECEPTIONIST", "CENTER_ADMIN", "SUPER_ADMIN") ? "/appointments" : "/patients";

  function onSearch(e: FormEvent) {
    e.preventDefault();
    router.push(q.trim() ? `/patients?q=${encodeURIComponent(q.trim())}` : "/patients");
  }

  return (
    <div className="min-h-screen bg-canvas p-3 md:p-4">
      <div className="flex min-h-[calc(100vh-1.5rem)] overflow-hidden rounded-3xl bg-white shadow-soft">
        <aside className="flex w-[72px] shrink-0 flex-col items-center border-e border-line py-5">
          <div className="mb-6 grid h-10 w-10 place-items-center rounded-2xl bg-brand-500 text-white">
            <Stethoscope size={18} />
          </div>
          <nav className="flex flex-1 flex-col items-center gap-1">
            {nav.map((i) => {
              const active = pathname === i.href || pathname.startsWith(i.href + "/");
              const Icon = i.icon;
              return (
                <Link
                  key={i.href}
                  href={i.href}
                  title={t(`nav.${i.key}`)}
                  className={`relative grid h-11 w-11 place-items-center rounded-2xl transition ${
                    active ? "bg-brand-50 text-brand-600" : "text-muted hover:bg-slate-50 hover:text-ink"
                  }`}
                >
                  {active ? <span className="absolute start-0 top-2 bottom-2 w-[3px] rounded-full bg-brand-500" /> : null}
                  <Icon size={18} strokeWidth={1.75} />
                </Link>
              );
            })}
          </nav>
          <div className="mt-auto flex flex-col items-center gap-1">
            <button
              title={t("app.language")}
              className="grid h-11 w-11 place-items-center rounded-2xl text-muted hover:bg-slate-50"
              onClick={() => router.replace(pathname, { locale: locale === "ar" ? "en" : "ar" })}
            >
              <Languages size={18} strokeWidth={1.75} />
            </button>
            {hasRole("CENTER_ADMIN", "SUPER_ADMIN") ? (
              <Link href="/admin/users" className="grid h-11 w-11 place-items-center rounded-2xl text-muted hover:bg-slate-50" title={t("nav.users")}>
                <Settings size={18} strokeWidth={1.75} />
              </Link>
            ) : null}
            <button title={t("app.logout")} className="grid h-11 w-11 place-items-center rounded-2xl text-muted hover:bg-rose-50 hover:text-rose-500" onClick={logout}>
              <LogOut size={18} strokeWidth={1.75} />
            </button>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-16 items-center gap-3 border-b border-line px-5">
            <form onSubmit={onSearch} className="relative max-w-xl flex-1">
              <Search size={16} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={t("app.search")}
                className="w-full rounded-full border border-line bg-slate-50/80 py-2.5 ps-9 pe-4 text-sm outline-none placeholder:text-muted focus:border-brand-300 focus:bg-white"
              />
            </form>
            <div className="ms-auto flex items-center gap-2">
              <Link
                href={createHref}
                className="grid h-10 w-10 place-items-center rounded-full bg-brand-500 text-white shadow-sm hover:bg-brand-600"
              >
                <Plus size={18} />
              </Link>
              <Link href="/notifications" className="relative grid h-10 w-10 place-items-center rounded-full text-muted hover:bg-slate-50">
                <Bell size={18} strokeWidth={1.75} />
                {unread > 0 ? (
                  <span className="absolute end-1 top-1 min-w-4 rounded-full bg-rose-500 px-1 text-center text-[10px] leading-4 text-white">
                    {unread}
                  </span>
                ) : null}
              </Link>
              <div className="hidden items-center gap-2 rounded-full border border-line px-2 py-1 sm:flex">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-50 text-brand-600">
                  <Stethoscope size={14} />
                </span>
                <div className="pe-2">
                  <div className="text-xs font-semibold leading-4">{t("app.name")}</div>
                  <div className="text-[10px] text-muted">{name}</div>
                </div>
              </div>
            </div>
          </header>
          <main className="min-w-0 flex-1 overflow-auto bg-[#f7fafc] p-5 md:p-6">{children}</main>
        </div>
      </div>
    </div>
  );
}
