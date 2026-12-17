import { handleGetRadarOpportunities } from "../../../../lib/radar/radar-api-handlers";

export async function GET(request: Request) {
  return handleGetRadarOpportunities(request);
}
