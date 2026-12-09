import { redirect } from "next/navigation";
import { auth } from "@/backend/lib/auth";
import { getScheduleView } from "@/backend/actions/schedules";
import { getCategories } from "@/backend/actions/data";
import { getAccounts } from "@/backend/actions/accounts";
import { getPotOptions } from "@/backend/actions/pots";
import {
  IS_MOCK_MODE,
  MOCK_ACCOUNTS,
  MOCK_CATEGORIES,
  MOCK_POT_OPTIONS,
  getMockScheduleView,
} from "@/backend/lib/mock-data";
import { ScheduleClient } from "./schedule-client";

export const dynamic = "force-dynamic";

export const metadata = { title: "Schedule" };

export default async function SchedulePage() {
  if (IS_MOCK_MODE) {
    return <ScheduleClient view={getMockScheduleView()} categories={MOCK_CATEGORIES} accounts={MOCK_ACCOUNTS} pots={MOCK_POT_OPTIONS} />;
  }

  const session = await auth();
  if (!session?.user?.id) redirect("/login?callbackUrl=/schedule");

  const [view, categories, accounts, pots] = await Promise.all([
    getScheduleView(),
    getCategories(),
    getAccounts(),
    getPotOptions(),
  ]);

  return <ScheduleClient view={view} categories={categories} accounts={accounts} pots={pots} />;
}
