import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AppShell } from "../../components/AppShell";
import { UnauthorizedError, requireUserId } from "../../lib/server-auth";

export const dynamic = "force-dynamic";

export default async function WorkspaceLayout({
  children,
}: {
  children: ReactNode;
}) {
  try {
    await requireUserId();
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      redirect("/sign-in");
    }
    throw err;
  }

  const user = await currentUser();
  const fullName = [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim();
  const email = user?.primaryEmailAddress?.emailAddress ?? null;
  const userLabel = fullName || user?.username || email || "Signed-in user";

  return (
    <AppShell userLabel={userLabel} userEmail={email}>
      {children}
    </AppShell>
  );
}
