import { ApiError } from '../http/responses.js';

export const internalRoles = ['Staff', 'Manager', 'Administrator'];
const selfService = ['profile:self', 'adoption:self', 'favorites:self'];
const adopter = [...selfService, 'volunteer:self'];
const staff = [...selfService, 'shelter:operate'];
const manager = [...staff, 'staff-schedules:manage', 'volunteers:manage'];
const grants = {
  Adopter: adopter, Staff: staff, Manager: manager,
  Administrator: [...manager, 'internal-users:manage']
};

export function isUsableAccount(user) {
  return user?.accountStatus === 'Active' && Object.hasOwn(grants, user.role)
    && (user.role === 'Adopter' || user.staff?.employmentStatus === 'Active');
}

export const authenticationRequired = () => new ApiError(401, 'AUTHENTICATION_REQUIRED', 'Sign in to continue.');
const forbidden = () => new ApiError(403, 'FORBIDDEN', 'You do not have permission for this action.');

function authorized(check) {
  return (request, response, next) => {
    const user = response.locals.auth?.user;
    if (!user) throw authenticationRequired();
    if (!check(user, request, response)) throw forbidden();
    next();
  };
}

export const requireRoles = (...roles) => authorized((user) => roles.includes(user.role));
export const requirePermission = (permission) => authorized((user) => Object.hasOwn(grants, user.role) && grants[user.role].includes(permission));
export const requireOwner = (ownerId) => authorized((user, request, response) => user.id === ownerId(request, response));
export const requireVeterinarian = authorized((user) => internalRoles.includes(user.role)
  && user.staff?.employmentStatus === 'Active' && user.staff.isVeterinarian);
