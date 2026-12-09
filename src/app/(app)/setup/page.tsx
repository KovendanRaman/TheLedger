import { redirect } from "next/navigation";
import { auth } from "@/backend/lib/auth";
import { getCategories, getUserProfile } from "@/backend/actions/data";
import { getScheduleView } from "@/backend/actions/schedules";
import { getPotOptions } from "@/backend/actions/pots";
import { getAccounts } from "@/backend/actions/accounts";
import { getBudgetView } from "@/backend/actions/budgets";
import {
  IS_MOCK_MODE,
  MOCK_ACCOUNTS,
  MOCK_CATEGORIES,
  MOCK_POT_OPTIONS,
  MOCK_PROFILE,
  MOCK_SCHEDULES,
  getMockBudgetView,
} from "@/backend/lib/mock-data";
import { SetupWizard, type SetupData } from "./setup-wizard";

export const dynamic = "force-dynamic";

export const metadata = { title: "Set up" };

export default async function SetupPage() {
  let data: SetupData;

  if (IS_MOCK_MODE) {
    data = {
      paydayDay: MOCK_PROFILE.paydayDay,
      paydayAdjust: MOCK_PROFILE.paydayAdjust,
      schedules: MOCK_SCHEDULES,
      pots: MOCK_POT_OPTIONS,
      categories: MOCK_CATEGORIES,
      accounts: MOCK_ACCOUNTS,
      budgets: Object.fromEntries(
        getMockBudgetView().cycles[1].envelopes.filter((e) => e.baseAmount !== null).map((e) => [e.category.id, e.baseAmount!])
      ),
      featureSavings: true,
    };
  } else {
    const session = await auth();
    if (!session?.user?.id) redirect("/login?callbackUrl=/setup");
    const [profile, scheduleView, pots, categories, accounts, budgetView] = await Promise.all([
      getUserProfile(),
      getScheduleView(),
      getPotOptions(),
      getCategories(),
      getAccounts(),
      getBudgetView(),
    ]);
    if (!profile) redirect("/login");
    data = {
      paydayDay: profile.paydayDay,
      paydayAdjust: profile.paydayAdjust,
      schedules: scheduleView.schedules,
      pots,
      categories,
      accounts,
      budgets: Object.fromEntries(
        budgetView.cycles[1].envelopes.filter((e) => e.baseAmount !== null).map((e) => [e.category.id, e.baseAmount!])
      ),
      featureSavings: profile.features.savings,
    };
  }

  return <SetupWizard data={data} />;
}
