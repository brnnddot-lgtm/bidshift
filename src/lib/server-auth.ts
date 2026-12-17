import { auth } from "@clerk/nextjs/server";

export class UnauthorizedError extends Error {
  constructor(message = "Authentication required.") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

export type AuthSessionGetter = () => Promise<{ userId: string | null }>;

export async function requireUserId(
  getAuth: AuthSessionGetter = auth
): Promise<string> {
  const { userId } = await getAuth();
  if (!userId || !userId.trim()) {
    throw new UnauthorizedError();
  }
  return userId.trim();
}
