import {
  handleCronRadarSync,
  handlePostRadarSync,
} from "../../../../lib/radar/radar-api-handlers";

export async function GET(request: Request) {
  return handleCronRadarSync(request);
}

export async function POST(request: Request) {
  return handlePostRadarSync(request);
}
