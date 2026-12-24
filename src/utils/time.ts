export function formatDateTimeInZone(
  dateInput: Date | number,
  timeZone: string
): { date: string; time: string; iso: string } {
  const d = typeof dateInput === 'number' ? new Date(dateInput) : dateInput;
  const safeDate = Number.isNaN(d.getTime()) ? new Date() : d;

  try {
    const dateFormatter = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
    const timeFormatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });

    return {
      date: dateFormatter.format(safeDate),
      time: timeFormatter.format(safeDate),
      iso: safeDate.toISOString()
    };
  } catch {
    return {
      date: safeDate.toISOString().slice(0, 10),
      time: safeDate.toISOString().slice(11, 16),
      iso: safeDate.toISOString()
    };
  }
}
