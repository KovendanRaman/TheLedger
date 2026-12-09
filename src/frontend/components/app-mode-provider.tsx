"use client";

import React, { createContext, useContext } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import type { Features, PaydayAdjust } from "@/backend/lib/types/database.types";
import { routeAllowed } from "@/backend/lib/features";

interface FeaturesContextValue {
  features: Features;
  paydayDay: number;
  paydayAdjust: PaydayAdjust;
}

const DEFAULT: FeaturesContextValue = {
  features: { budget: true, parentBilling: false, savings: true },
  paydayDay: 25,
  paydayAdjust: "prev_business_day",
};

const FeaturesContext = createContext<FeaturesContextValue>(DEFAULT);

export function FeaturesProvider({
  features,
  paydayDay,
  paydayAdjust,
  children,
}: FeaturesContextValue & { children: React.ReactNode }) {
  return (
    <FeaturesContext.Provider value={{ features, paydayDay, paydayAdjust }}>
      {children}
    </FeaturesContext.Provider>
  );
}

export function useFeatures(): FeaturesContextValue {
  return useContext(FeaturesContext);
}

/** Shows a short notice instead of a page whose feature is switched off. */
export function FeatureGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { features } = useFeatures();
  if (routeAllowed(pathname, features)) return <>{children}</>;
  return (
    <div className="min-h-[60vh] flex items-center justify-center px-6">
      <div className="max-w-sm text-center space-y-3">
        <p className="text-[18px] font-bold">This section is switched off</p>
        <p className="text-[14px] text-muted-foreground">You can turn it back on under Features in Settings.</p>
        <Link href="/settings" className="inline-flex h-10 items-center px-5 rounded-full gradient-primary text-white text-[14px] font-semibold">
          Open Settings
        </Link>
      </div>
    </div>
  );
}
