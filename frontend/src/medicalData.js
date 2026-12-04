export const recordTypes = ['Checkup', 'Vaccination', 'Medication', 'Treatment', 'Surgery', 'Other'];
export const clinicalFields = {
    diagnosis: 'Diagnosis',
    vaccinationDetails: 'Vaccination details',
    medicationDetails: 'Medication details',
    treatmentDetails: 'Treatment details',
    notes: 'Notes'
};

const requiredFields = {
    Checkup: ['diagnosis', 'treatmentDetails', 'notes'],
    Vaccination: ['vaccinationDetails'],
    Medication: ['medicationDetails'],
    Treatment: ['treatmentDetails'],
    Surgery: ['treatmentDetails'],
    Other: Object.keys(clinicalFields)
};

export const summaryFields = {
    vaccinationStatus: 'Vaccination status',
    spayNeuterStatus: 'Spay/neuter status',
    generalHealthSummary: 'General health summary',
    dietaryRequirements: 'Dietary requirements',
    behavioralSummary: 'Behavioral summary',
    specialCareRequirements: 'Special care requirements'
};

export const summaryStatuses = {
    vaccinationStatus: { Unknown: 'Unknown', UpToDate: 'Up to date', NotUpToDate: 'Not up to date' },
    spayNeuterStatus: { Unknown: 'Unknown', Spayed: 'Spayed', Neutered: 'Neutered', Intact: 'Intact' }
};

const shelterCalendar = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit'
});

export function shelterDate(now = new Date()) {
    const { year, month, day } = Object.fromEntries(shelterCalendar.formatToParts(now)
        .map(({ type, value }) => [type, value]));
    return `${year.padStart(4, '0')}-${month}-${day}`;
}

export function medicalRecordsPath(animalId) {
    return animalId ? `/staff/animals/${animalId}/medical-records` : '/staff/medical-records';
}

export function clinicalPayload(form) {
    return {
        veterinarianId: Number(form.veterinarianId),
        recordType: form.recordType,
        examinationDate: form.examinationDate,
        nextDueDate: form.nextDueDate || null,
        ...Object.fromEntries(Object.keys(clinicalFields).map((field) => [field, form[field]?.trim() || null]))
    };
}

export function clinicalValidation(record, today) {
    if (!record.examinationDate || record.examinationDate > today) return 'Enter an examination date on or before today in Central Time.';
    if (record.nextDueDate && record.nextDueDate < record.examinationDate) return 'The next due date must be on or after the examination date.';
    const fields = requiredFields[record.recordType];
    if (!fields.some((field) => record[field])) {
        return `Enter ${fields.map((field) => clinicalFields[field].toLowerCase()).join(' or ')} for this record type.`;
    }
    return '';
}

export function summaryValue(field, value) {
    if (Object.hasOwn(summaryStatuses, field)) return Object.hasOwn(summaryStatuses[field], value)
        ? summaryStatuses[field][value] : 'Unknown';
    return value || 'Not recorded';
}

export function summaryPatch(draft, { summary, version }) {
    const changes = Object.keys(summaryFields).map((field) => [field, draft[field]?.trim() || null])
        .filter(([field, value]) => value !== summary[field]);
    return changes.length ? { version, ...Object.fromEntries(changes) } : null;
}
