const dateLabelOptions: Intl.DateTimeFormatOptions = {
  month: "short",
  day: "numeric",
  year: "numeric",
};

export function dateLabel(value?: string | null) {
  if (!value) return "—";

  // A date-only value represents a calendar day, not a UTC instant.
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T00:00:00`)
    : new Date(value);

  return date.toLocaleDateString(undefined, dateLabelOptions);
}
