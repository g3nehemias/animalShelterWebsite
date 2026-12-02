import AdopterNavigation from './AdopterNavigation.jsx';
import { useState } from 'react';
import { calendarDate, formatAppointmentDate } from '../adoptionDates.js';
import { useAnimalData } from '../animalData.js';
import AnimalPagination from './AnimalPagination.jsx';
import ApplicationActions from './ApplicationActions.jsx';
import StatusBadge from './StatusBadge.jsx';
import './MyApplications.css';

function MyApplications({ onNavigate, user }) {
    const [page, setPage] = useState(1);
    const { data, error, loading, reload } = useAnimalData(`/me/applications?page=${page}`);
    const applications = data?.items ?? [];
    return (
        <div className="my-applications-page">

            <AdopterNavigation user={user} currentPage="applications" onNavigate={onNavigate} />

            <main className="my-applications-content">
                <header className="my-applications-header">
                    <h1>My Adoption Applications</h1>
                    <p>Track the status of your adoption applications.</p>
                </header>

                <section className="applications-list">
                    {loading && <p role="status">Loading applications…</p>}
                    {error && <p role="alert">{error} <button onClick={reload}>Retry</button></p>}
                    {data && (applications.length > 0 ? (
                        applications.map((application) => (
                            <article
                                className="application-card"
                                key={application.id}
                            >
                                <div className="application-card-info">
                                    <h2>{application.animal.name}</h2>
                                    <p>
                                        Application ID: {application.id}
                                    </p>
                                    <p>
                                        Submitted: {calendarDate(application.applicationDate)}
                                    </p>
                                    {application.rejectionReason && <p>Rejection reason: {application.rejectionReason}</p>}
                                    {application.cancellationReason && <p>Cancellation reason: {application.cancellationReason}</p>}
                                    {application.adoptionCompletionDate && <p>Adopted on {calendarDate(application.adoptionCompletionDate)}</p>}
                                    {application.appointments.map((appointment) => <p key={appointment.id}>
                                        {appointment.appointmentType} · <StatusBadge status={appointment.appointmentStatus} />
                                        {appointment.appointmentDate && <> · <time dateTime={appointment.appointmentDate}>
                                            {formatAppointmentDate(appointment.appointmentDate)}
                                        </time></>}
                                    </p>)}
                                    <ApplicationActions application={application} onChanged={reload} />
                                </div>

                                <div className="application-card-status">
                                    <StatusBadge status={application.applicationStatus} />
                                </div>
                            </article>
                        ))
                    ) : (
                        <div className="no-applications">
                            <h2>No Applications Yet</h2>
                            <p>You haven't submitted any adoption applications.</p>
                            <button onClick={() => onNavigate('animals')}>
                                Browse Animals
                            </button>
                        </div>
                    ))}
                    <AnimalPagination data={data} loading={loading} onPage={setPage} label="Application pages" />
                </section>
            </main>
        </div>
    );
}

export default MyApplications;
