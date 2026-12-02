import { z } from 'zod';
import { internalRoles } from './authorization.js';

const name = z.string().trim().min(1).max(49);
const email = z.string().trim().toLowerCase().max(255).pipe(z.email());
const phone = z.string().trim().min(7).max(20).regex(/^\+?[0-9(). -]+$/).refine((value) => value.replace(/\D/g, '').length >= 7);
const contact = { firstName: name, lastName: name, phone };
export const applicantContact = { ...contact, email };
export const newPassword = z.string().max(256).refine((value) => {
  const characters = [...value].length;
  return characters >= 12 && characters <= 128;
});
const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const role = z.enum(internalRoles);
const employment = z.enum(['Active', 'Inactive']);
const position = z.string().trim().min(1).max(100);

export const registration = z.strictObject({ ...contact, email, password: newPassword });
export const login = z.strictObject({ email, password: z.string().min(1).max(256) });
export const emailRequest = z.strictObject({ email });
export const tokenConfirmation = z.strictObject({ token, password: newPassword });
export const profilePatch = z.strictObject({
  ...contact,
  address: z.string().trim().min(1).max(200).nullable(),
  city: z.string().trim().min(1).max(100).nullable(),
  state: z.string().trim().min(1).max(100).nullable(),
  zipCode: z.string().trim().min(1).max(20).nullable()
}).partial().refine((value) => Object.keys(value).length > 0);
export const employeeCreate = z.strictObject({
  ...contact, email, role, position, isVeterinarian: z.boolean().default(false)
});
export const employeePatch = z.strictObject({
  ...contact, role, position, isVeterinarian: z.boolean(), employmentStatus: employment,
  accountStatus: z.enum(['Active', 'Inactive', 'PendingActivation'])
}).partial().refine((value) => Object.keys(value).length > 0);
export const userIdParams = z.strictObject({
  userId: z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.number().int().max(2147483647))
});
const pageNumber = z.string().regex(/^[1-9]\d*$/).transform(Number);
export const userList = z.strictObject({
  page: pageNumber.pipe(z.number().int().max(100000)).default(1),
  limit: pageNumber.pipe(z.number().int().max(100)).default(25)
});
