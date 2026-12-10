"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MoreHorizontal, Plus, X } from "lucide-react";
import { cn } from "@/backend/lib/utils";
import { mobileNav } from "@/backend/lib/features";
import { useFeatures } from "@/frontend/components/app-mode-provider";
import { NAV_ICONS } from "@/frontend/components/nav-icons";

const isActive = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

const TYPING_INPUTS = new Set(["text", "search", "email", "number", "tel", "url", "password", "date", ""]);

/** True while something on the page needs the bottom of the screen: an open pop-up, or the keyboard. */
function useNavShouldHide(): boolean {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [typing, setTyping] = useState(false);

  useEffect(() => {
    // Any modal pop-up except the nav's own "More" sheet.
    const check = () =>
      setDialogOpen(!!document.querySelector('[aria-modal="true"]:not([data-nav-sheet])'));
    check();
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-modal"] });

    // On phones the keyboard pushes fixed bars up over the field being typed in.
    const isTypingTarget = (el: EventTarget | null) =>
      el instanceof HTMLTextAreaElement ||
      el instanceof HTMLSelectElement ||
      (el instanceof HTMLInputElement && TYPING_INPUTS.has(el.type));
    const onFocusIn = (e: FocusEvent) => setTyping(isTypingTarget(e.target));
    const onFocusOut = () => setTyping(false);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);

    return () => {
      observer.disconnect();
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, []);

  return dialogOpen || typing;
}

/**
 * Phone navigation: Home, Activity, the central Add button, the most useful
 * section that's switched on, and More (everything else) in a bottom sheet.
 */
export function BottomNav({ className }: { className?: string }) {
  const pathname = usePathname();
  const { features } = useFeatures();
  const { bar, more } = mobileNav(features);
  const [moreOpen, setMoreOpen] = useState(false);
  const hidden = useNavShouldHide();
  const moreActive = more.some((i) => isActive(pathname, i.href));

  useEffect(() => setMoreOpen(false), [pathname]);

  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMoreOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [moreOpen]);

  const slots = [
    ...bar.slice(0, 2).map((i) => ({ kind: "link" as const, ...i })),
    { kind: "add" as const },
    { kind: "link" as const, ...bar[2] },
    { kind: "more" as const },
  ];

  const itemClass = (active: boolean) =>
    cn(
      "flex flex-col items-center gap-1 px-3 py-2 rounded-2xl transition-all duration-300 min-w-[56px]",
      active
        ? "shadow-sm scale-105"
        : "text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-slate-700 dark:hover:text-white"
    );
  const activeStyle = { color: "#6366f1", backgroundColor: "rgba(99,102,241,0.1)" };

  return (
    <>
      {moreOpen && (
        <div className="fixed inset-0 z-[60] lg:hidden" role="dialog" aria-modal="true" aria-label="More sections" data-nav-sheet>
          <button className="absolute inset-0 bg-black/30" aria-label="Close" onClick={() => setMoreOpen(false)} />
          <div className="absolute bottom-0 left-0 right-0 rounded-t-3xl bg-white dark:bg-[#1a1a2e] p-4 pb-[calc(2.5rem+env(safe-area-inset-bottom))] shadow-2xl">
            <div className="flex items-center justify-between mb-3 px-1">
              <p className="text-[15px] font-bold">More</p>
              <button className="p-2 rounded-full hover:bg-muted/50" aria-label="Close" onClick={() => setMoreOpen(false)}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {more.map((i) => {
                const Icon = NAV_ICONS[i.id];
                const active = isActive(pathname, i.href);
                return (
                  <Link
                    key={i.id}
                    href={i.href}
                    className={cn(
                      "flex flex-col items-center gap-2 rounded-2xl p-4 text-[13px] font-semibold border border-border/40 dark:border-white/10",
                      active ? "text-primary bg-primary/10 border-primary/30" : "text-foreground hover:bg-muted/40"
                    )}
                  >
                    <Icon className="h-5 w-5" />
                    {i.label}
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <nav
        className={cn(
          "fixed bottom-0 left-0 right-0 z-50 lg:hidden pb-[env(safe-area-inset-bottom)] transition-[transform,opacity] duration-200 ease-out",
          hidden && "translate-y-full opacity-0 pointer-events-none",
          className
        )}
        aria-label="Main"
        aria-hidden={hidden || undefined}
        inert={hidden || undefined}
      >
        <div className="mx-auto max-w-md">
          <div className="mx-4 mb-6 flex items-center justify-around bg-white/80 dark:bg-[#1a1a2e]/80 backdrop-blur-xl border border-white/50 dark:border-white/10 rounded-[1.5rem] px-2 py-2 shadow-[0_8px_30px_rgb(0,0,0,0.06)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.3)]">
            {slots.map((slot) => {
              if (slot.kind === "add") {
                return (
                  <Link
                    key="add"
                    href="/add"
                    aria-label="Add"
                    className="flex items-center justify-center text-white -mt-8 w-14 h-14 rounded-full border-4 border-background transition-transform hover:scale-105"
                    style={{ background: "linear-gradient(135deg, #6366f1, #8b5cf6)", boxShadow: "0 8px 24px rgba(99,102,241,0.35)" }}
                  >
                    <Plus className="h-6 w-6" strokeWidth={2.5} />
                  </Link>
                );
              }
              if (slot.kind === "more") {
                return (
                  <button
                    key="more"
                    type="button"
                    onClick={() => setMoreOpen(true)}
                    aria-expanded={moreOpen}
                    className={itemClass(moreActive)}
                    style={moreActive ? activeStyle : undefined}
                  >
                    <MoreHorizontal className="h-5 w-5" strokeWidth={moreActive ? 2.5 : 2} />
                    <span className={cn("text-[10px] font-bold", moreActive ? "opacity-100" : "opacity-70 font-medium")}>More</span>
                  </button>
                );
              }
              const Icon = NAV_ICONS[slot.id];
              const active = isActive(pathname, slot.href);
              return (
                <Link key={slot.id} href={slot.href} className={itemClass(active)} style={active ? activeStyle : undefined}>
                  <Icon className="h-5 w-5" strokeWidth={active ? 2.5 : 2} />
                  <span className={cn("text-[10px] font-bold", active ? "opacity-100" : "opacity-70 font-medium")}>{slot.label}</span>
                </Link>
              );
            })}
          </div>
        </div>
      </nav>
    </>
  );
}
