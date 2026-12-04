export const internalRoles = ['Staff', 'Manager', 'Administrator'];

const operations = ['dashboard', 'animals', 'applications', 'medical-records', 'appointments', 'inventory', 'inquiries'];

export function hasPermission(user, permission) {
  if (!internalRoles.includes(user?.role) || user.accountStatus !== 'Active' || user.staff?.employmentStatus !== 'Active') return false;
  if (permission === 'users') return user.role === 'Administrator';
  if (['staff-schedule', 'volunteers'].includes(permission)) return user.role === 'Manager' || user.role === 'Administrator';
  if (permission === 'edit-medical-records') return true;
  return operations.includes(permission);
}

const pagePermissions = {
  'admin-dashboard': 'dashboard',
  'admin-animals': 'animals',
  'admin-animal-profile': 'animals',
  'admin-applications': 'applications',
  'admin-medical-records': 'medical-records',
  'admin-appointments': 'appointments',
  'admin-inventory': 'inventory',
  'admin-inquiries': 'inquiries',
  'admin-users': 'users',
  'admin-staff-schedule': 'staff-schedule',
  'admin-volunteers': 'volunteers'
};

export function landingPage(user) {
  if (!user) return 'login';
  return hasPermission(user, 'dashboard') ? 'admin-dashboard' : 'home';
}

export function resolvePage(page, user) {
  if (Object.hasOwn(pagePermissions, page)) {
    if (!user) return 'login';
    return hasPermission(user, pagePermissions[page]) ? page : 'forbidden';
  }
  if (['home', 'animals', 'animal-details', 'volunteer', 'contact'].includes(page)) return page;
  if (['volunteer-application', 'volunteer-schedule'].includes(page)) {
    return user ? (user.role === 'Adopter' && user.accountStatus === 'Active' ? page : 'forbidden') : 'login';
  }
  if (page === 'favorites') return user ? (user.role === 'Adopter' ? page : 'forbidden') : 'login';
  if (['application', 'applications'].includes(page)) return user ? (user.role === 'Adopter' ? page : 'forbidden') : 'login';
  if (page === 'account') return user ? page : 'login';
  if (['login', 'forgot-password', 'reset-password', 'activate-account'].includes(page)) return page;
  if (page === 'register' && !user) return page;
  return landingPage(user);
}
