import { redirect } from "next/navigation";
import { auth } from "@/backend/lib/auth";
import { getBudgetView } from "@/backend/actions/budgets";
import { IS_MOCK_MODE, getMockBudgetView } from "@/backend/lib/mock-data";
import { BudgetsClient } from "./budgets-client";

export const dynamic = "force-dynamic";

export const metadata = { title: "Budgets" };

export default async function BudgetsPage() {
  if (IS_MOCK_MODE) return <BudgetsClient view={getMockBudgetView()} />;

  const session = await auth();
  if (!session?.user?.id) redirect("/login?callbackUrl=/budgets");

  return <BudgetsClient view={await getBudgetView()} />;
}
