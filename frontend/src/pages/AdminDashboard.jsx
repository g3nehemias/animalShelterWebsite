import { useAnimalData } from '../animalData.js';

import './AdminDashboard.css';

const statisticIcons = {
    paw: <>
        <ellipse cx="5" cy="9" rx="2" ry="2.5" transform="rotate(-25 5 9)" />
        <ellipse cx="9.5" cy="5.5" rx="2" ry="2.5" transform="rotate(-12 9.5 5.5)" />
        <ellipse cx="14.5" cy="5.5" rx="2" ry="2.5" transform="rotate(12 14.5 5.5)" />
        <ellipse cx="19" cy="9" rx="2" ry="2.5" transform="rotate(25 19 9)" />
        <path d="M8.35 13.5c1-1.3 2.15-2 3.65-2s2.65.7 3.65 2l2.4 3c1.5 1.9.3 4.5-2.05 4.5-1.55 0-2.65-1-4-1s-2.45 1-4 1c-2.35 0-3.55-2.6-2.05-4.5z" />
    </>,
    heart: <path d="M20.8 4.6a5.3 5.3 0 0 0-7.5 0L12 5.9l-1.3-1.3a5.3 5.3 0 0 0-7.5 7.5l1.3 1.3 7.5 7.5 7.5-7.5 1.3-1.3a5.3 5.3 0 0 0 0-7.5Z" />,
    clipboard: <>
        <rect x="8.5" y="2.5" width="7" height="4" rx="1" />
        <path d="M8.5 4.5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-13a2 2 0 0 0-2-2h-2.5M8 11h.01M11 11h5M8 15.5h.01M11 15.5h5" />
    </>,
    home: <>
        <path d="m3 10 9-7.5 9 7.5M5 8.5v11a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5v-11" />
        <path d="M10 21v-6h4v6" />
    </>
};

function AdminDashboard({ currentUser, hasPermission }) {
    const { data, loading, error, reload } = useAnimalData('/staff/dashboard/animals');
    const applications = useAnimalData('/staff/dashboard/applications');
    const statistics = [
        ['Total Animals', data?.total, 'paw'],
        ['Available Animals', data?.available, 'heart'],
        ['Pending Applications', applications.data?.pending, 'clipboard'],
        ['Adopted Animals', data?.adopted, 'home']
    ];
    return (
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

            {loading && <p className="dashboard-metric-feedback" role="status">Loading animal statistics…</p>}
            {error && <p className="dashboard-metric-feedback" role="alert">{error} <button onClick={reload}>Retry</button></p>}
            {applications.loading && <p className="dashboard-metric-feedback" role="status">Loading applications…</p>}
            {applications.error && <p className="dashboard-metric-feedback" role="alert">
                {applications.error} <button onClick={applications.reload}>Retry application metrics</button>
            </p>}
            <section className="admin-stats" aria-label="Shelter statistics">
                {statistics.map(([label, value, icon]) => (
                    <div key={label} className="admin-stat-card">
                        <span className="admin-stat-icon">
                            <svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 24 24"
                                fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                                {statisticIcons[icon]}
                            </svg>
                        </span>
                        <h2>{label}</h2>
                        <p>{value ?? '—'}</p>
                    </div>
                ))}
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
                            <li>Add animal medical records</li>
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
    );
}

export default AdminDashboard;
