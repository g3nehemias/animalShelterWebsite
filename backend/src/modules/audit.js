import { internalRoles } from './authorization.js';

const accountStatus = ['Active', 'Inactive', 'PendingActivation'];
const employmentStatus = ['Active', 'Inactive'];
const roles = ['Adopter', ...internalRoles];
const eligibility = [true, false];
const detailValues = {
  REGISTERED: {}, SIGNED_IN: {}, PASSWORD_RESET: {}, EMPLOYEE_PROVISIONED: { role: roles },
  ADMINISTRATOR_INITIALIZED: {}, EMPLOYEE_ACTIVATED: {},
  ROLE_CHANGED: { previousRole: roles, role: roles },
  ACCOUNT_STATUS_CHANGED: { previousStatus: accountStatus, status: accountStatus },
  EMPLOYMENT_STATUS_CHANGED: { previousStatus: employmentStatus, status: employmentStatus },
  VETERINARIAN_ELIGIBILITY_CHANGED: { previousEligibility: eligibility, eligible: eligibility }
};

export function writeAudit(tx, action, actorUserId, entityId, details = {}) {
  if (!Object.hasOwn(detailValues, action)) throw new Error('Unsupported audit action.');
  const changeDetails = Object.fromEntries(Object.entries(detailValues[action])
    .filter(([field, values]) => values.includes(details[field]))
    .map(([field]) => [field, details[field]]));
  return tx.auditLog.create({
    data: { userId: actorUserId, action, entityType: 'User', entityId, changeDetails }
  });
}
