import AdoptionAppointmentsPanel from './AdoptionAppointmentsPanel.jsx';
import './AdminAppointments.css';

function AdminAppointments({ currentUser }) {
    return (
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
    );
}

export default AdminAppointments;
