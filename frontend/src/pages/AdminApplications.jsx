import { useState } from 'react';
import { readAllPages, useAnimalData } from '../animalData.js';
import { calendarDate } from '../adoptionDates.js';
import ApplicationActions from './ApplicationActions.jsx';
import StatusBadge from './StatusBadge.jsx';
import './AdminApplications.css';

function AdminApplications ({
    onNavigate,
    onLogout,
    currentUser,
    hasPermission
}) {
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('All');
    const path = '/staff/applications' + (statusFilter === 'All' ? '' : `?status=${statusFilter}`);
    const { data, loading, error, reload } = useAnimalData(path, readAllPages);

    const filteredApplications = (data ?? []).filter((application) => {
        return application.animal.name.toLowerCase().includes(search.toLowerCase()) ||
            String(application.id).includes(search.trim());
    });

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
                        <button className="admin-menu-item active">
                            Applications
                        </button>
                    )}

                    <button
                        className="admin-menu-item"
                        onClick={() => onNavigate('admin-medical-records')}
                    >
                        Medical Records
                    </button>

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
                        <h1>Application Management</h1>
                        <p>
                            Welcome, {currentUser?.firstName || 'User'}.
                            Review and manage adoption applications.
                        </p>
                    </div>

                    <span className="admin-role">{currentUser?.role}</span>
                </header>

                <section className="admin-application-content">
                    <div className="application-tools">
                        <input 
                            type="text"
                            aria-label="Search applications"
                            placeholder="Search by animal or application ID..."
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                        />

                        <select
                            aria-label="Application status"
                            value={statusFilter}
                            onChange={(event) => setStatusFilter(event.target.value)}
                        >
                            <option value="All">All Applications</option>
                            <option value="Pending">Pending</option>
                            <option value="Approved">Approved</option>
                            <option value="Rejected">Rejected</option>
                            <option value="Cancelled">Cancelled</option>
                            <option value="Completed">Completed</option>
                        </select>
                    </div>

                    <div className="admin-application-list">
                        {loading && <p role="status">Loading applications…</p>}
                        {error && <p role="alert">{error} <button onClick={reload}>Retry</button></p>}
                        {data && (filteredApplications.length === 0 ? (
                            <p>No Applications found</p>
                        ) : (
                            filteredApplications.map((application) => (
                                <div className="admin-application-card" key={application.id}>
                                    <div>
                                        <h3>{application.animal.name}</h3>
                                        <p>Application ID: {application.id}</p>
                                        <p>Submitted: {calendarDate(application.applicationDate)}</p>
                                        <StatusBadge status={application.applicationStatus} />
                                        <details>
                                            <summary>Applicant details</summary>
                                            <p>{application.applicantFirstName} {application.applicantLastName}</p>
                                            <p>{application.applicantEmail} · {application.applicantPhone}</p>
                                            <p>{application.applicantAddress}, {application.applicantCity}, {application.applicantState} {application.applicantZipCode}</p>
                                            <p>Housing: {application.housingType} · {application.ownOrRent}</p>
                                            <p>Current pets: {application.hasPets ? 'Yes' : 'No'}</p>
                                            <p>Pet experience: {application.petExperience}</p>
                                            <p>Adoption reason: {application.reason}</p>
                                            {application.additionalInformation && <p>{application.additionalInformation}</p>}
                                            <p>Consent: {application.consentConfirmed ? 'Confirmed' : 'Unconfirmed'}</p>
                                        </details>
                                        {application.rejectionReason && <p>Rejection reason: {application.rejectionReason}</p>}
                                        {application.cancellationReason && <p>Cancellation reason: {application.cancellationReason}</p>}
                                    </div>

                                    <ApplicationActions application={application} staff onChanged={reload} />
                                </div>
                            ))
                        ))}
                    </div>
                </section>
            </main>
        </div>
    );
}

export default AdminApplications;
