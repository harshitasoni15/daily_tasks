const STAGES = ["All", "Applied", "Assessment", "Interview", "Offer", "Rejected"];

export default function StageFilter({ selectedStage, onStageChange }) {
  return (
    <label className="filter-control">
      <span>Filter by stage</span>
      <select
        aria-label="Filter by stage"
        value={selectedStage}
        onChange={(event) => onStageChange(event.target.value)}
      >
        {STAGES.map((stage) => (
          <option key={stage} value={stage}>
            {stage}
          </option>
        ))}
      </select>
    </label>
  );
}
