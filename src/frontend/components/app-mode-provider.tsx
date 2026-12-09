"use client";

import React, { createContext, useContext } from "react";
import type { AppMode, PaydayAdjust } from "@/backend/lib/types/database.types";

interface AppModeContextValue {
  appMode: AppMode;
  paydayDay: number;
  paydayAdjust: PaydayAdjust;
}

const AppModeContext = createContext<AppModeContextValue>({
  appMode: "INVOICE",
  paydayDay: 25,
  paydayAdjust: "prev_business_day",
});

export function AppModeProvider({
  appMode,
  paydayDay,
  paydayAdjust,
  children,
}: AppModeContextValue & { children: React.ReactNode }) {
  return (
    <AppModeContext.Provider value={{ appMode, paydayDay, paydayAdjust }}>
      {children}
    </AppModeContext.Provider>
  );
}

export function useAppMode(): AppModeContextValue {
  return useContext(AppModeContext);
}
