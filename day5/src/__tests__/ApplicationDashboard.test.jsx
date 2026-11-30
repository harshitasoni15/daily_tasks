import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import ApplicationDashboard from "../components/ApplicationDashboard.jsx";
import { getFollowUpReminder } from "../utils/dates.js";

describe("ApplicationDashboard", () => {
  it("shows loading, then sample applications and their reminders", async () => {
    render(<ApplicationDashboard />);

    expect(screen.getByText("Loading applications...")).toBeInTheDocument();
    expect(await screen.findByText("Northstar Labs")).toBeInTheDocument();
    expect(screen.getByText("Follow up today")).toBeInTheDocument();
    expect(screen.getByText("Follow-up overdue")).toBeInTheDocument();
    expect(screen.getByLabelText("3 total applications")).toBeInTheDocument();
  });

  it("filters by stage and updates an application's stage", async () => {
    render(<ApplicationDashboard />);
    await screen.findByText("Northstar Labs");

    fireEvent.change(screen.getByLabelText("Filter by stage"), {
      target: { value: "Assessment" },
    });
    expect(screen.getByText("Verdant")).toBeInTheDocument();
    expect(screen.queryByText("Northstar Labs")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Filter by stage"), {
      target: { value: "All" },
    });
    fireEvent.change(screen.getByLabelText("Stage for Northstar Labs"), {
      target: { value: "Offer" },
    });
    const updatedCard = within(screen.getByText("Northstar Labs").closest("article"));
    expect(updatedCard.getByText("Offer", { selector: ".stage-badge" })).toBeInTheDocument();
    expect(updatedCard.getByLabelText("Stage for Northstar Labs")).toHaveValue("Offer");
  });

  it("adds an application and rejects a duplicate ignoring case and whitespace", async () => {
    render(<ApplicationDashboard />);
    await screen.findByText("Northstar Labs");

    fireEvent.change(screen.getByLabelText("Company", { selector: "input" }), {
      target: { value: "  northSTAR labs " },
    });
    fireEvent.change(screen.getByLabelText("Job role"), {
      target: { value: " Product Designer " },
    });
    fireEvent.change(screen.getByLabelText("Application date"), {
      target: { value: "2026-11-28" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add application" }));

    expect(
      await screen.findByText(
        "An application for this company and role already exists.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("3 total applications")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Company", { selector: "input" }), {
      target: { value: "Acme Studio" },
    });
    fireEvent.change(screen.getByLabelText("Job role"), {
      target: { value: "Developer" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add application" }));

    expect(await screen.findByText("Acme Studio")).toBeInTheDocument();
    expect(screen.getByText("No follow-up scheduled")).toBeInTheDocument();
    expect(screen.getByLabelText("4 total applications")).toBeInTheDocument();
  });

  it("shows an empty state and allows adding the first application", async () => {
    render(<ApplicationDashboard />);
    await screen.findByText("Northstar Labs");
    fireEvent.click(screen.getByRole("button", { name: "Clear applications" }));

    expect(screen.getByText("No job applications yet.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add application" })).toBeInTheDocument();
  });

  it("shows an error and retry returns to the application list", async () => {
    render(<ApplicationDashboard />);
    await screen.findByText("Northstar Labs");

    fireEvent.click(screen.getByRole("button", { name: "Demo fetch error" }));
    expect(await screen.findByText(/couldn't load your applications/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByText("Northstar Labs")).toBeInTheDocument();
  });
});

describe("follow-up date reminders", () => {
  it("classifies upcoming, today, overdue, and missing dates", () => {
    expect(getFollowUpReminder("2026-11-29", "2026-11-28").tone).toBe("upcoming");
    expect(getFollowUpReminder("2026-11-28", "2026-11-28").text).toBe(
      "Follow up today",
    );
    expect(getFollowUpReminder("2026-11-27", "2026-11-28").text).toBe(
      "Follow-up overdue",
    );
    expect(getFollowUpReminder("", "2026-11-28").text).toBe(
      "No follow-up scheduled",
    );
  });
});
