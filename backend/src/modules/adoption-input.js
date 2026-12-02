import { z } from 'zod';
import { applicantContact } from './account-input.js';

const text = (max) => z.string().trim().min(1).max(max).refine((value) => !value.includes('\u0000'));
const id = z.number().int().min(1).max(2147483647);
const urlId = z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(id);
const pagination = {
  page: urlId.pipe(z.number().max(10000)).default(1),
  limit: urlId.pipe(z.number().max(100)).default(25)
};
export const applicationStatuses = ['Pending', 'Approved', 'Rejected', 'Cancelled', 'Completed'];
export const applicationParams = z.strictObject({ applicationId: urlId });
export const applicationQuery = z.strictObject({
  ...pagination, status: z.enum(applicationStatuses).optional(), animalId: urlId.optional()
});
export const applicationCreate = z.strictObject({
  animalId: id,
  ...applicantContact,
  address: text(200), city: text(100), state: text(100), zipCode: text(20),
  housingType: z.enum(['House', 'Apartment', 'Townhouse', 'Other']),
  ownOrRent: z.enum(['Own', 'Rent']), hasPets: z.boolean(), petExperience: text(2000),
  reason: text(2000), additionalInformation: text(2000).optional(), consentConfirmed: z.literal(true)
}).refine(({ firstName, lastName }) => !firstName.includes('\u0000') && !lastName.includes('\u0000'));
export const reasonBody = z.strictObject({ reason: text(500) });

const staffId = id;
const appointmentDate = z.iso.datetime({ offset: true }).transform((value) => new Date(value))
  .refine((date) => Number.isFinite(date.getTime()));
const notes = text(2000).nullable().optional();
export const appointmentParams = z.strictObject({ appointmentId: urlId });
export const appointmentQuery = z.strictObject({
  ...pagination, animalId: urlId.optional(), applicationId: urlId.optional(),
  status: z.enum(['Draft', 'Scheduled', 'Cancelled', 'Completed']).optional()
});
export const appointmentCreate = z.strictObject({
  applicationId: id, animalId: id, staffId, appointmentDate,
  appointmentType: z.enum(['Meet and Greet', 'Adoption Interview', 'Adoption Pickup']), notes
});
export const appointmentEdit = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('reschedule'), staffId, appointmentDate, notes }),
  z.strictObject({ action: z.literal('note'), notes: text(2000).nullable() }),
  z.strictObject({ action: z.literal('cancel'), reason: text(500), notes }),
  z.strictObject({ action: z.literal('complete'), outcome: text(2000), notes })
]);
