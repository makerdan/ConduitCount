export function getCountSessionTitle(title: string | undefined, countDate: Date) {
  const suppliedTitle = title?.trim();
  if (suppliedTitle) return suppliedTitle;

  const readableDate = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(countDate);
  return `Count — ${readableDate}`;
}
