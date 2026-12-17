import { auth } from "@clerk/nextjs/server";
import { LandingPage } from "../components/LandingPage";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const { userId } = await auth();
  return <LandingPage isSignedIn={Boolean(userId)} />;
}
