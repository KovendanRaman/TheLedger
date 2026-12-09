import {
  ArrowLeftRight,
  CalendarClock,
  FileText,
  LayoutDashboard,
  PieChart,
  PiggyBank,
  Settings,
  Target,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { NavId } from "@/backend/lib/features";

export const NAV_ICONS: Record<NavId, LucideIcon> = {
  dashboard: LayoutDashboard,
  activity: ArrowLeftRight,
  schedule: CalendarClock,
  income: Wallet,
  budgets: Target,
  pots: PiggyBank,
  statements: FileText,
  analytics: PieChart,
  settings: Settings,
};
