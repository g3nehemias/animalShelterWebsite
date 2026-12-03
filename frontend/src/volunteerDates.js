const central = 'America/Chicago';
const display = new Intl.DateTimeFormat('en-US', {
    timeZone: central, dateStyle: 'medium', timeStyle: 'long'
});
const local = new Intl.DateTimeFormat('en-US', {
    timeZone: central, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit',
    minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3, hourCycle: 'h23'
});

export function formatCentral(value) {
    return display.format(new Date(value));
}

export function centralInput(value) {
    if (!value) return '';
    const { year, month, day, hour, minute, second, fractionalSecond } =
        Object.fromEntries(local.formatToParts(new Date(value)).map(({ type, value: part }) => [type, part]));
    const dateMinute = `${year.padStart(4, '0')}-${month}-${day}T${hour}:${minute}`;
    if (fractionalSecond !== '000') return `${dateMinute}:${second}.${fractionalSecond}`;
    return second === '00' ? dateMinute : `${dateMinute}:${second}`;
}
