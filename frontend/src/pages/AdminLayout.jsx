import { resolvePage } from '../access.js';
import './AdminLayout.css';

const destinations = [
    ['admin-dashboard', 'Dashboard'],
    ['admin-animals', 'Animal Management'],
    ['admin-applications', 'Applications'],
    ['admin-medical-records', 'Medical Records'],
    ['admin-appointments', 'Appointments'],
    ['admin-inquiries', 'Inquiries'],
    ['admin-inventory', 'Inventory'],
    ['admin-staff-schedule', 'Staff Schedule'],
    ['admin-volunteers', 'Volunteer Management'],
    ['admin-users', 'User Management'],
    ['account', 'My Account']
];

export default function AdminLayout({ page, user, onNavigate, onLogout, logoutDisabled, children }) {
    const activePage = page === 'admin-animal-profile' ? 'admin-animals' : page;

    return (
        <div className="admin-page">
            <aside className="admin-sidebar">
                <div className="admin-brand">
                    <h2>Animal Shelter</h2>
                    <p>Management System</p>
                </div>
                <nav className="admin-menu" aria-label="Internal navigation">
                    {destinations.filter(([route]) => resolvePage(route, user) === route).map(([route, label]) => (
                        <button key={route} type="button" className={route === activePage ? 'admin-menu-item active' : 'admin-menu-item'}
                            aria-current={route === activePage ? 'page' : undefined}
                            onClick={route === page ? undefined : () => onNavigate(route)}>
                            {label}
                        </button>
                    ))}
                </nav>
                <button type="button" className="admin-logout" onClick={onLogout} disabled={logoutDisabled}>Log Out</button>
            </aside>
            {children}
        </div>
    );
}
