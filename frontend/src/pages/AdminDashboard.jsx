import { useAnimalData } from '../animalData.js';

import './AdminDashboard.css';

function AdminDashboard({ onNavigate, onLogout, currentUser, hasPermission }) {
    const { data, loading, error, reload } = useAnimalData('/staff/dashboard/animals');
    const applications = useAnimalData('/staff/dashboard/applications');
    return (
        <div className="admin-page">
            <aside className="admin-sidebar">
                <div className="admin-brand">
                    <h2>Animal Shelter</h2>
                    <p>Management System</p>
                </div>

                <nav className="admin-menu">
                    <button className="admin-menu-item active">
                        Dashboard
                    </button>

                    {hasPermission('animals') && (
                        <button
                            className="admin-menu-item"
                            onClick={() => onNavigate('admin-animals')}
                        >
                            Animal Management
                        </button>
                    )}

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
                        <button
                            className="admin-menu-item"
                            onClick={() => onNavigate('admin-appointments')}
                        >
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

                    {hasPermission('volunteers') && (
                        <button className="admin-menu-item" onClick={() => onNavigate('admin-volunteers')}>
                            Volunteer Management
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

                    <button className="admin-menu-item" onClick={() => onNavigate('account')}>My Account</button>
                </nav>

                <button className="admin-logout" onClick={onLogout}>
                    Log Out
                </button>
            </aside>

            <main className="admin-main">
                <header className="admin-header">
                    <div>
                        <h1>Dashboard</h1>
                        <p>
                            Welcome back, {currentUser?.firstName || 'User'}
                        </p>
                    </div>

                    <span className="admin-role">
                        {currentUser?.role}
                    </span>
                </header>

                {loading && <p role="status">Loading animal statistics…</p>}
                {error && <p role="alert">{error} <button onClick={reload}>Retry</button></p>}
                <section className="admin-stats">
                    <div className="admin-stat-card">
                        <h3>Total Animals</h3>
                        <p>{data?.total ?? '—'}</p>
                        <span>Currently in the shelter</span>
                    </div>

                    <div className="admin-stat-card">
                        <h3>Available Animals</h3>
                        <p>{data?.available ?? '—'}</p>
                        <span>Ready for adoption</span>
                    </div>

                    <div className="admin-stat-card">
                        <h3>Pending Applications</h3>
                        <p>{applications.data?.pending ?? '—'}</p>
                        <span>Awaiting review</span>
                        {applications.loading && <span role="status">Loading applications…</span>}
                        {applications.error && <p role="alert">{applications.error} <button onClick={applications.reload}>Retry application metrics</button></p>}
                    </div>

                    <div className="admin-stat-card">
                        <h3>Adopted Animals</h3>
                        <p>{data?.adopted ?? '—'}</p>
                        <span>Successfully adopted</span>
                    </div>
                </section>

                <section className="admin-overview">
                    <div className="admin-overview-card">
                        <h2>Quick Overview</h2>
                        <p>
                            Use the navigation menu to access the shelter
                            management features available to your role.
                        </p>

                        <ul>
                            {hasPermission('applications') && (
                                <li>Review pending adoption applications</li>
                            )}

                            {hasPermission('animals') && (
                                <li>Keep animal profiles up to date</li>
                            )}

                            {hasPermission('medical-records') && (
                                <li>Review animal medical records</li>
                            )}

                            {hasPermission('edit-medical-records') && (
                                <li>Add and update animal medical records</li>
                            )}

                            {hasPermission('appointments') && (
                                <li>Manage shelter appointments</li>
                            )}

                            {hasPermission('inventory') && (
                                <li>Manage shelter supply levels</li>
                            )}

                            {hasPermission('staff-schedule') && (
                                <li>Manage staff schedules</li>
                            )}

                            {hasPermission('users') && (
                                <li>Manage staff accounts and permissions</li>
                            )}
                        </ul>
                    </div>
                </section>
            </main>
        </div>
    );
}

export default AdminDashboard;
