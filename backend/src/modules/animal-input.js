import { z } from 'zod';

export const publicStatuses = ['Available', 'Reserved', 'Adopted'];
const sizes = ['Small', 'Medium', 'Large'];
const text = (max) => z.string().trim().min(1).max(max);
const int = (min, max) => z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(min).max(max));
const photoUrl = text(2048).refine((value) => {
  const url = URL.parse(value);
  return /^https?:\/\//i.test(value) && url?.hostname && !url.username && !url.password;
});
const admissionDate = z.iso.date().refine((value) => !value.startsWith('0000')).transform((value) => new Date(`${value}T00:00:00.000Z`));
const fields = {
  name: text(100), species: text(50), breed: text(100).nullable().optional(),
  age: z.number().int().min(0).max(2147483647), gender: z.enum(['Male', 'Female', 'Unknown']), admissionDate,
  size: z.enum(sizes).nullable().optional(), description: text(2000).nullable().optional(),
  color: text(80).nullable().optional(), location: text(100).nullable().optional(), photoUrl: photoUrl.nullable().optional(),
  intakeWeightLb: z.number().positive().max(9999.99).multipleOf(0.01).nullable().optional()
};

export const animalCreate = z.strictObject(fields);
export const animalPatch = animalCreate.partial().refine((value) => Object.keys(value).length > 0);
export const animalParams = z.strictObject({ animalId: int(1, 2147483647) });
export const archiveBody = z.strictObject({ reason: text(500) });
const pagination = { page: int(1, 10000).default(1), limit: int(1, 100).default(24) };
const filters = {
  ...pagination, q: text(100).optional(), species: text(50).optional(), breed: text(100).optional(),
  gender: z.enum(['Male', 'Female', 'Unknown']).optional(), size: z.enum(sizes).optional(),
  location: text(100).optional(), minAge: int(0, 2147483647).optional(), maxAge: int(0, 2147483647).optional()
};
const ageRange = ({ minAge, maxAge }) => minAge === undefined || maxAge === undefined || minAge <= maxAge;
export const publicAnimalQuery = z.strictObject({ ...filters, status: z.enum(publicStatuses).default('Available') }).refine(ageRange);
export const staffAnimalQuery = z.strictObject({
  ...filters, status: z.enum([...publicStatuses, 'Fostered', 'Unavailable']).optional(),
  archived: z.enum(['true', 'false']).transform((value) => value === 'true').optional()
}).refine(ageRange);
export const favoritesQuery = z.strictObject(pagination);
