import { z } from 'zod';
import { applicantContact } from './account-input.js';
import { ApiError } from '../http/responses.js';

const text = (max) => z.string().trim().min(1).max(max).refine((value) => !value.includes('\u0000'));
const id = z.number().int().positive().max(2147483647);
const urlId = z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(id);
const pagination = {
  page: urlId.pipe(z.number().max(10000)).default(1),
  limit: urlId.pipe(z.number().max(100)).default(25)
};
export const pageQuery = z.strictObject(pagination);
export const applicationQuery = z.strictObject({
  ...pagination,
  status: z.enum(['Pending', 'Approved', 'Rejected', 'Withdrawn', 'Revoked']).optional(),
  eligible: z.literal('true').optional()
});
export const opportunityQuery = z.strictObject({
  ...pagination, status: z.enum(['Draft', 'Published', 'Closed', 'Cancelled']).optional(),
  upcoming: z.literal('true').optional()
});
export const assignmentQuery = z.strictObject({
  ...pagination, status: z.enum(['Scheduled', 'Completed', 'Cancelled']).optional(),
  opportunityId: urlId.optional(), userId: urlId.optional()
});
export const selfAssignmentQuery = assignmentQuery.omit({ userId: true, opportunityId: true });
export const recordParams = z.strictObject({ id: urlId });
export const reasonBody = z.strictObject({ reason: text(500) });
export const applicationCreate = z.strictObject({
  phone: applicantContact.phone, availability: text(2000), interests: text(2000),
  experience: text(2000).optional(), reason: text(2000),
  additionalInformation: text(2000).optional(), policyAgreed: z.literal(true)
});

// Parse a Central wall-clock value without applying the process or browser timezone.
const centralOffset = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', timeZoneName: 'longOffset' });
const localPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/;
const day = 86_400_000;

function offsetAt(timestamp) {
  const name = centralOffset.formatToParts(timestamp).find(({ type }) => type === 'timeZoneName').value;
  if (name === 'GMT') return 0;
  const [, sign, hours, minutes, seconds = 0] = /^GMT([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(name);
  return (sign === '-' ? -1 : 1) * (Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)) * 1000;
}

export function centralInstant(value, label) {
  const invalid = (message) => new ApiError(400, 'INVALID_SHIFT_TIME', `${label} ${message}`);
  if (!localPattern.test(value) || value.startsWith('0000')) throw invalid('must be a local Central date and time.');
  const minute = value.slice(0, 16);
  const seconds = value.slice(17) || '00';
  const [whole, fraction = ''] = seconds.split('.');
  const normalized = `${minute}:${whole}.${fraction.padEnd(3, '0')}Z`;
  const wallClock = new Date(normalized);
  if (!Number.isFinite(+wallClock) || wallClock.toISOString() !== normalized) throw invalid('must be a valid calendar date and time.');
  const offsets = new Set([offsetAt(+wallClock - day), offsetAt(+wallClock + day)]);
  const matches = [...offsets].map((offset) => +wallClock - offset)
    .filter((timestamp) => timestamp + offsetAt(timestamp) === +wallClock);
  if (!matches.length) throw invalid('does not exist in Central Time due to the clock change.');
  if (matches.length > 1) throw invalid('is ambiguous in Central Time due to the clock change.');
  return new Date(matches[0]);
}

const opportunityFields = z.strictObject({
  title: text(120), description: text(4000), duties: text(4000), location: text(200),
  startsAtLocal: z.string().max(23), endsAtLocal: z.string().max(23),
  capacity: id, specialInstructions: text(4000).nullable().optional()
});
export const opportunityCreate = opportunityFields;
export const opportunityEdit = opportunityFields.partial().refine((values) => Object.keys(values).length > 0);
export const assignmentCreate = z.strictObject({ userId: id, opportunityId: id });

export function opportunityTimes({ startsAtLocal, endsAtLocal, ...fields }) {
  return {
    ...fields,
    ...(startsAtLocal !== undefined && { startsAt: centralInstant(startsAtLocal, 'Shift start') }),
    ...(endsAtLocal !== undefined && { endsAt: centralInstant(endsAtLocal, 'Shift end') })
  };
}
