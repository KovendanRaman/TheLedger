import { redirect } from "next/navigation";
import { auth } from "@/backend/lib/auth";
import { getAllocationPresets, getIncomeView } from "@/backend/actions/income";
import { getPotOptions } from "@/backend/actions/pots";
import { IS_MOCK_MODE, MOCK_POT_OPTIONS, getMockIncomeView } from "@/backend/lib/mock-data";
import { IncomeClient } from "./income-client";

export const dynamic = "force-dynamic";

export const metadata = { title: "Income" };

export default async function IncomePage({
  searchParams,
}: {
  searchParams: Promise<{ allocate?: string }>;
}) {
  const { allocate } = await searchParams;

  if (IS_MOCK_MODE) {
    return <IncomeClient view={getMockIncomeView()} allocateId={allocate ?? null} pots={MOCK_POT_OPTIONS} />;
  }

  const session = await auth();
  if (!session?.user?.id) redirect("/login?callbackUrl=/income");

  const [view, pots, presets] = await Promise.all([getIncomeView(), getPotOptions(), getAllocationPresets()]);
  return <IncomeClient view={view} allocateId={allocate ?? null} pots={pots} presets={presets} />;
}
