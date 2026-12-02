const appointmentFormatter = new Intl.DateTimeFormat(undefined, {
    year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short'
});
const pad = (value) => String(value).padStart(2, '0');

// Date-only API fields carry a calendar day, even when serialized at midnight UTC.
export function calendarDate(value) {
    return value?.slice(0, 10) ?? '';
}

export function formatAppointmentDate(value) {
    return appointmentFormatter.format(new Date(value));
}

export function appointmentLocalFields(value) {
    if (!value) return { date: '', time: '' };
    const local = new Date(value);
    return {
        date: `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}`,
        time: `${pad(local.getHours())}:${pad(local.getMinutes())}`
    };
}

export function appointmentInstant(date, time, original) {
    const existing = appointmentLocalFields(original);
    // Retain the original instant when only the employee changes, including at a repeated local hour.
    if (original && date === existing.date && time === existing.time) return original;
    return new Date(`${date}T${time}`).toISOString();
}
