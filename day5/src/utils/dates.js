export function getLocalDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addDaysToDateString(dateString, days) {
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(year, month - 1, day + days, 12);
  return getLocalDateString(date);
}

export function formatDate(dateString) {
  if (!dateString) return "";
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(year, month - 1, day, 12);
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

export function getFollowUpReminder(followUpDate, today = getLocalDateString()) {
  if (!followUpDate) {
    return { text: "No follow-up scheduled", tone: "neutral" };
  }
  if (followUpDate === today) {
    return { text: "Follow up today", tone: "today" };
  }
  if (followUpDate < today) {
    return { text: "Follow-up overdue", tone: "overdue" };
  }
  return {
    text: `Follow up on ${formatDate(followUpDate)}`,
    tone: "upcoming",
  };
}
