import { redirect } from "next/navigation";
import { auth } from "@/backend/lib/auth";
import { getPotsView } from "@/backend/actions/pots";
import { getAccounts } from "@/backend/actions/accounts";
import { IS_MOCK_MODE, MOCK_ACCOUNTS, getMockPotsView } from "@/backend/lib/mock-data";
import { PotsClient } from "./pots-client";

export const dynamic = "force-dynamic";

export const metadata = { title: "Savings & investments" };

export default async function PotsPage() {
  if (IS_MOCK_MODE) return <PotsClient view={getMockPotsView()} accounts={MOCK_ACCOUNTS} />;

  const session = await auth();
  if (!session?.user?.id) redirect("/login?callbackUrl=/pots");

  const [view, accounts] = await Promise.all([getPotsView(), getAccounts()]);
  return <PotsClient view={view} accounts={accounts} />;
}
