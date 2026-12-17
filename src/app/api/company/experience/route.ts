import { handlePostExperience } from "../../../../lib/company-api-handlers";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handlePostExperience(request);
}
