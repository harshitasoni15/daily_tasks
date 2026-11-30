import { useState } from "react";

const INITIAL_FORM = {
  company: "",
  role: "",
  applicationDate: "",
  stage: "Applied",
  followUpDate: "",
  notes: "",
};

export default function AddApplicationForm({ onAddApplication }) {
  const [form, setForm] = useState(INITIAL_FORM);
  const [validationMessage, setValidationMessage] = useState("");

  function updateField(event) {
    setForm((currentForm) => ({
      ...currentForm,
      [event.target.name]: event.target.value,
    }));
    setValidationMessage("");
  }

  function handleSubmit(event) {
    event.preventDefault();
    const added = onAddApplication({
      ...form,
      company: form.company.trim(),
      role: form.role.trim(),
      notes: form.notes.trim(),
    });

    if (!added) {
      setValidationMessage(
        "An application for this company and role already exists.",
      );
      return;
    }

    setForm(INITIAL_FORM);
    setValidationMessage("");
  }

  return (
    <form className="add-form" onSubmit={handleSubmit}>
      <div className="section-heading">
        <div>
          <p className="eyebrow">Keep your search organized</p>
          <h2>Add an application</h2>
        </div>
      </div>

      <div className="form-grid">
        <label>
          Company
          <input
            name="company"
            value={form.company}
            onChange={updateField}
            placeholder="e.g. Northstar Labs"
            required
          />
        </label>
        <label>
          Job role
          <input
            name="role"
            value={form.role}
            onChange={updateField}
            placeholder="e.g. Product Designer"
            required
          />
        </label>
        <label>
          Application date
          <input
            name="applicationDate"
            type="date"
            value={form.applicationDate}
            onChange={updateField}
            required
          />
        </label>
        <label>
          Stage
          <select name="stage" value={form.stage} onChange={updateField}>
            <option>Applied</option>
            <option>Assessment</option>
            <option>Interview</option>
            <option>Offer</option>
            <option>Rejected</option>
          </select>
        </label>
        <label>
          Follow-up date <span className="optional">(optional)</span>
          <input
            name="followUpDate"
            type="date"
            value={form.followUpDate}
            onChange={updateField}
          />
        </label>
        <label>
          Notes <span className="optional">(optional)</span>
          <input
            name="notes"
            value={form.notes}
            onChange={updateField}
            placeholder="A detail to remember"
          />
        </label>
      </div>

      <div className="form-footer">
        <p className="validation-message" role="alert">
          {validationMessage}
        </p>
        <button className="primary-button" type="submit">
          Add application
        </button>
      </div>
    </form>
  );
}
