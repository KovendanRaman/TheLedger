import { auth } from "@/backend/lib/auth";

/**
 * The signed-in user's id. Throws when there is no session.
 * Not a server action: import it from actions, never from client code.
 */
export async function requireUserId(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not authenticated.");
  return session.user.id;
}
