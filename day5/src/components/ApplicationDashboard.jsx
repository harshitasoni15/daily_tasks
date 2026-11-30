import { useEffect, useState } from "react";
import AddApplicationForm from "./AddApplicationForm.jsx";
import ApplicationCard from "./ApplicationCard.jsx";
import StageFilter from "./StageFilter.jsx";
import { addDaysToDateString, getLocalDateString } from "../utils/dates.js";

function createSampleApplications() {
  const today = getLocalDateString();
  return [
    {
      id: "sample-northstar",
      company: "Northstar Labs",
      role: "Product Designer",
      applicationDate: "2026-11-18",
      stage: "Interview",
      followUpDate: addDaysToDateString(today, 2),
      notes: "Portfolio review with the design team.",
    },
    {
      id: "sample-verdant",
      company: "Verdant",
      role: "Frontend Developer",
      applicationDate: "2026-11-14",
      stage: "Assessment",
      followUpDate: today,
      notes: "Complete the take-home exercise.",
    },
    {
      id: "sample-atelier",
      company: "Atelier Co.",
      role: "UX Researcher",
      applicationDate: "2026-11-08",
      stage: "Applied",
      followUpDate: addDaysToDateString(today, -3),
      notes: "",
    },
  ];
}

const LOAD_DELAY_MS = 350;

export default function ApplicationDashboard() {
  const [applications, setApplications] = useState([]);
  const [selectedStage, setSelectedStage] = useState("All");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function loadApplications(simulateFailure = false) {
    setLoading(true);
    setError("");

    try {
      await new Promise((resolve) => setTimeout(resolve, LOAD_DELAY_MS));
      if (simulateFailure) {
        throw new Error("We couldn't load your applications. Please try again.");
      }
      setApplications(createSampleApplications());
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadApplications();
  }, []);

  function handleAddApplication(newApplication) {
    const duplicate = applications.some(
      (application) =>
        application.company.trim().toLowerCase() ===
          newApplication.company.trim().toLowerCase() &&
        application.role.trim().toLowerCase() ===
          newApplication.role.trim().toLowerCase(),
    );

    if (duplicate) return false;

    setApplications((currentApplications) => [
      {
        ...newApplication,
        id: `application-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      },
      ...currentApplications,
    ]);
    setError("");
    return true;
  }

  function handleStageChange(applicationId, stage) {
    setApplications((currentApplications) =>
      currentApplications.map((application) =>
        application.id === applicationId ? { ...application, stage } : application,
      ),
    );
  }

  const visibleApplications =
    selectedStage === "All"
      ? applications
      : applications.filter((application) => application.stage === selectedStage);

  return (
    <main className="page-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Application Tracker home">
          <span className="brand-mark">A</span>
          <span>apply<span className="brand-accent">wise</span></span>
        </a>
        <span className="topbar-note">Your job search, in one place</span>
      </header>

      <section className="hero">
        <div>
          <p className="eyebrow">JOB SEARCH DASHBOARD</p>
          <h1>Keep every opportunity moving.</h1>
          <p className="hero-copy">
            Track applications, know what is next, and never miss a follow-up.
          </p>
        </div>
        <div className="total-card" aria-label={`${applications.length} total applications`}>
          <span className="total-number">{applications.length}</span>
          <span className="total-label">Total applications</span>
        </div>
      </section>

      <AddApplicationForm onAddApplication={handleAddApplication} />

      <section className="list-section" aria-labelledby="applications-heading">
        <div className="list-toolbar">
          <div>
            <p className="eyebrow">YOUR PIPELINE</p>
            <h2 id="applications-heading">Applications</h2>
          </div>
          <div className="list-actions">
            <StageFilter
              selectedStage={selectedStage}
              onStageChange={setSelectedStage}
            />
            {applications.length > 0 && (
              <button
                className="text-button"
                type="button"
                onClick={() => setApplications([])}
              >
                Clear applications
              </button>
            )}
          </div>
        </div>

        <div className="demo-controls">
          <span>
            {visibleApplications.length} shown
            {selectedStage !== "All" && ` in ${selectedStage}`}
          </span>
          <button
            className="text-button"
            type="button"
            disabled={loading}
            onClick={() => loadApplications(true)}
          >
            Demo fetch error
          </button>
        </div>

        {loading ? (
          <p className="state-panel" role="status">
            <span className="spinner" aria-hidden="true" />
            Loading applications...
          </p>
        ) : error ? (
          <div className="state-panel error-panel" role="alert">
            <p>{error}</p>
            <button
              className="secondary-button"
              type="button"
              onClick={() => loadApplications()}
            >
              Retry
            </button>
          </div>
        ) : applications.length === 0 ? (
          <div className="state-panel empty-panel">
            <span className="empty-icon" aria-hidden="true">+</span>
            <h3>No job applications yet.</h3>
            <p>Add your first application using the form above.</p>
          </div>
        ) : visibleApplications.length === 0 ? (
          <div className="state-panel empty-panel">
            <h3>No applications in this stage.</h3>
            <p>Choose another stage or select All to see your full list.</p>
          </div>
        ) : (
          <div className="application-grid">
            {visibleApplications.map((application) => (
              <ApplicationCard
                key={application.id}
                application={application}
                onStageChange={handleStageChange}
              />
            ))}
          </div>
        )}
      </section>

      <footer className="page-footer">
        <span>Small steps make a great search.</span>
        <span>Saved in this session only</span>
      </footer>
    </main>
  );
}
