import {
  handleGetAnalysisJobs,
  handlePostStartAnalysisJob,
} from "../../../../lib/intelligence/intelligence-api-handlers";

export async function GET(request: Request) {
  return handleGetAnalysisJobs(request);
}

export async function POST(request: Request) {
  return handlePostStartAnalysisJob(request);
}
