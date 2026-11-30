import { formatDate, getFollowUpReminder } from "../utils/dates.js";

const STAGES = ["Applied", "Assessment", "Interview", "Offer", "Rejected"];

export default function ApplicationCard({ application, onStageChange }) {
  const reminder = getFollowUpReminder(application.followUpDate);

  return (
    <article className="application-card">
      <div className="card-heading">
        <div>
          <p className="company-name">{application.company}</p>
          <h3>{application.role}</h3>
        </div>
        <span className={`stage-badge stage-${application.stage.toLowerCase()}`}>
          {application.stage}
        </span>
      </div>

      <dl className="application-details">
        <div>
          <dt>Applied</dt>
          <dd>{formatDate(application.applicationDate)}</dd>
        </div>
        <div>
          <dt>Follow-up</dt>
          <dd className={`reminder reminder-${reminder.tone}`} role="status">
            {reminder.text}
          </dd>
        </div>
      </dl>

      {application.notes && <p className="application-notes">{application.notes}</p>}

      <label className="stage-update">
        <span>Update stage</span>
        <select
          aria-label={`Stage for ${application.company}`}
          value={application.stage}
          onChange={(event) => onStageChange(application.id, event.target.value)}
        >
          {STAGES.map((stage) => (
            <option key={stage} value={stage}>
              {stage}
            </option>
          ))}
        </select>
      </label>
    </article>
  );
}
