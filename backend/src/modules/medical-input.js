import { z } from 'zod';
import { animalParams, favoritesQuery } from './animal-input.js';

const id = z.number().int().min(1).max(2147483647);
const urlId = z.string().regex(/^\d+$/).transform(Number).pipe(id);
const text = (max) => z.string().trim().min(1).max(max).refine((value) => !value.includes('\u0000'));
const date = z.iso.date().refine((value) => !value.startsWith('0000'));
export const recordTypes = ['Checkup', 'Vaccination', 'Medication', 'Treatment', 'Surgery', 'Other'];
const requiredContent = {
  Checkup: ['diagnosis', 'treatmentDetails', 'notes'],
  Vaccination: ['vaccinationDetails'],
  Medication: ['medicationDetails'],
  Treatment: ['treatmentDetails'],
  Surgery: ['treatmentDetails'],
  Other: ['diagnosis', 'vaccinationDetails', 'medicationDetails', 'treatmentDetails', 'notes']
};

export const medicalRecordCreate = z.strictObject({
  veterinarianId: id, examinationDate: date, recordType: z.enum(recordTypes), nextDueDate: date.nullable().optional(),
  diagnosis: text(2000).nullable().optional(), vaccinationDetails: text(2000).nullable().optional(),
  medicationDetails: text(2000).nullable().optional(), treatmentDetails: text(2000).nullable().optional(),
  notes: text(2000).nullable().optional()
}).refine((record) => requiredContent[record.recordType].some((field) => record[field])
  && (!record.nextDueDate || record.nextDueDate >= record.examinationDate));

const animalMedicalQuery = favoritesQuery.extend({
  veterinarianId: urlId.optional(), recordType: z.enum(recordTypes).optional(),
  from: date.optional(), to: date.optional()
});
export const medicalQuery = animalMedicalQuery.extend({
  animalId: animalParams.shape.animalId.optional(), q: text(100).optional()
}).refine(({ from, to }) => !from || !to || from <= to);
export const scopedMedicalQuery = animalMedicalQuery.refine(({ from, to }) => !from || !to || from <= to);
export const veterinarianQuery = favoritesQuery.extend({ q: text(100).optional() });

export const healthSummaryPatch = z.strictObject({
  version: z.number().int().min(0).max(2147483647),
  vaccinationStatus: z.enum(['Unknown', 'UpToDate', 'NotUpToDate']).optional(),
  spayNeuterStatus: z.enum(['Unknown', 'Spayed', 'Neutered', 'Intact']).optional(),
  generalHealthSummary: text(2000).nullable().optional(), dietaryRequirements: text(2000).nullable().optional(),
  behavioralSummary: text(2000).nullable().optional(), specialCareRequirements: text(2000).nullable().optional()
}).refine((value) => Object.keys(value).length > 1);
