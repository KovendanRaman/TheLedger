import { redirect } from "next/navigation";
import { auth } from "@/backend/lib/auth";
import { getIncomeView } from "@/backend/actions/income";
import { IS_MOCK_MODE, getMockIncomeView } from "@/backend/lib/mock-data";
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
    return <IncomeClient view={getMockIncomeView()} allocateId={allocate ?? null} />;
  }

  const session = await auth();
  if (!session?.user?.id) redirect("/login?callbackUrl=/income");

  return <IncomeClient view={await getIncomeView()} allocateId={allocate ?? null} />;
}
