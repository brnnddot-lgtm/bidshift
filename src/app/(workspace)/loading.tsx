import { LoadingState } from "../../components/StateViews";

export default function WorkspaceLoading() {
  return (
    <div className="bb-section-pad">
      <div className="bb-panel">
        <LoadingState label="Loading workspace..." />
      </div>
    </div>
  );
}
