import AdoptionAppointmentsPanel from './AdoptionAppointmentsPanel.jsx';
import './AdminAppointments.css';

function AdminAppointments({ onNavigate, onLogout, currentUser, hasPermission }) {
    return (
        <div className="admin-page">
            <aside className="admin-sidebar">
                <div className="admin-brand">
                    <h2>Animal Shelter</h2>
                    <p>Management System</p>
                </div>

                <nav className="admin-menu">
                    <button
                        className="admin-menu-item"
                        onClick={() => onNavigate('admin-dashboard')}
                    >
                        Dashboard
                    </button>

                    <button
                        className="admin-menu-item"
                        onClick={() => onNavigate('admin-animals')}
                    >
                        Animal Management
                    </button>

                    {hasPermission('applications') && (
                        <button
                            className="admin-menu-item"
                            onClick={() => onNavigate('admin-applications')}
                        >
                            Applications
                        </button>
                    )}

                    {hasPermission('medical-records') && (
                        <button
                            className="admin-menu-item"
                            onClick={() => onNavigate('admin-medical-records')}
                        >
                            Medical Records
                        </button>
                    )}

                    {hasPermission('appointments') && (
                        <button className="admin-menu-item active">
                            Appointments
                        </button>
                    )}

                    {hasPermission('inventory') && (
                        <button
                            className="admin-menu-item"
                            onClick={() => onNavigate('admin-inventory')}
                        >
                            Inventory
                        </button>
                    )}

                    {hasPermission('staff-schedule') && (
                        <button
                            className="admin-menu-item"
                            onClick={() => onNavigate('admin-staff-schedule')}
                        >
                            Staff Schedule
                        </button>
                    )}

                    {hasPermission('users') && (
                        <button
                            className="admin-menu-item"
                            onClick={() => onNavigate('admin-users')}
                        >
                            User Management
                        </button>
                    )}
                </nav>
                
                <button className="admin-logout" onClick={onLogout}>
                    Log Out
                </button>
            </aside>

            <main className="admin-main">
                <header className="admin-header">
                    <div>
                        <h1>Adoption Appointment Management</h1>
                        <p>Schedule and manage adoption appointments.</p>
                    </div>
                    <span className="admin-role">{currentUser?.role}</span>
                </header>
                <AdoptionAppointmentsPanel />
            </main>
        </div>
    );
}

export default AdminAppointments;
