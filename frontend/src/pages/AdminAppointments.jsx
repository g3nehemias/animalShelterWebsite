
import { useState } from 'react';
import { useAnimalReferences } from '../animalData.js';
import './AdminAppointments.css';

function AdminAppointments({
    appointments,
    onNavigate,
    onAddAppointment,
    onUpdateAppointment,
    onDeleteAppointment,
    onLogout,
    currentUser,
    hasPermission
}) {
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('All');
    const [showForm, setShowForm] = useState(false);
    const { activeAnimals, animalName, canSelectAnimal, loading, error, reload } = useAnimalReferences();

    const [formData, setFormData] = useState({
        animalId: '',
        applicantName: '',
        date: '',
        time: '',
        type: 'Meet and Greet',
        notes: '',
        status: 'Scheduled'
    });

    const filteredAppointments = appointments.filter((appointment) => {
        const matchesSearch =
            animalName(appointment.animalId).toLowerCase().includes(search.toLowerCase()) ||
            appointment.applicantName.toLowerCase().includes(search.toLowerCase());

        const matchesStatus =
            statusFilter === 'All' || appointment.status === statusFilter;

        return matchesSearch && matchesStatus;
    });

    function handleInputChange(event) {
        const { name, value } = event.target;

        setFormData((previousData) => ({
            ...previousData,
            [name]: value
        }));
    }

    function handleSubmit(event) {
        event.preventDefault();

        if (!hasPermission('appointments')) return;

        if (
            !canSelectAnimal(formData.animalId) ||
            !formData.applicantName.trim() ||
            !formData.date ||
            !formData.time
        ) {
            return;
        }

        onAddAppointment({
            ...formData,
            id: Date.now(),
            animalId: Number(formData.animalId)
        });

        setFormData({
            animalId: '',
            applicantName: '',
            date: '',
            time: '',
            type: 'Meet and Greet',
            notes: '',
            status: 'Scheduled'
        });

        setShowForm(false);
    }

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
                        <h1>Appointment Management</h1>
                        <p>
                            Welcome, {currentUser?.firstName || 'User'}.
                            Schedule and manage shelter appointments.
                        </p>
                    </div>

                    <span className="admin-role">{currentUser?.role}</span>

                    {hasPermission('appointments') && (
                        <button
                            className="appointment-add-button"
                            onClick={() => setShowForm(!showForm)}
                        >
                            {showForm ? 'Cancel' : '+ Schedule Appointment'}
                        </button>
                    )}
                </header>

                {loading && <p role="status">Loading animal references…</p>}
                {error && <p role="alert">{error} <button type="button" onClick={reload}>Retry</button></p>}

                {hasPermission('appointments') && showForm && (
                    <form className="appointment-form" onSubmit={handleSubmit}>
                        <h2>Schedule New Appointment</h2>

                        <label htmlFor="appointment-animal">Animal</label>
                        <select
                            id="appointment-animal"
                            name="animalId"
                            value={formData.animalId}
                            onChange={handleInputChange}
                            disabled={loading || Boolean(error)}
                            required
                        >
                            <option value="">Select an animal</option>
                            {activeAnimals.map((animal) => (
                                <option key={animal.id} value={animal.id}>
                                    {animal.name} - {animal.species}
                                </option>
                            ))}
                        </select>

                        <label>Applicant Name</label>
                        <input
                            type="text"
                            name="applicantName"
                            value={formData.applicantName}
                            onChange={handleInputChange}
                            placeholder="Enter applicant name"
                            required
                        />

                        <label>Appointment Type</label>
                        <select
                            name="type"
                            value={formData.type}
                            onChange={handleInputChange}
                        >
                            <option value="Meet and Greet">Meet and Greet</option>
                            <option value="Adoption Interview">Adoption Interview</option>
                            <option value="Follow-up">Follow-up</option>
                            <option value="Veterinary Visit">Veterinary Visit</option>
                            <option value="Other">Other</option>
                        </select>

                        <label>Date</label>
                        <input
                            type="date"
                            name="date"
                            value={formData.date}
                            onChange={handleInputChange}
                            required
                        />

                        <label>Time</label>
                        <input
                            type="time"
                            name="time"
                            value={formData.time}
                            onChange={handleInputChange}
                            required
                        />

                        <label>Additional Notes</label>
                        <textarea
                            name="notes"
                            value={formData.notes}
                            onChange={handleInputChange}
                            placeholder="Enter appointment notes..."
                        />

                        <button type="submit" disabled={!canSelectAnimal(formData.animalId)}>Save Appointment</button>
                    </form>
                )}

                <section className="appointment-content">
                    <div className="appointment-tools">
                        <input
                            type="text"
                            placeholder="Search by animal or applicant..."
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                        />

                        <select
                            value={statusFilter}
                            onChange={(event) => setStatusFilter(event.target.value)}
                        >
                            <option value="All">All Appointments</option>
                            <option value="Scheduled">Scheduled</option>
                            <option value="Completed">Completed</option>
                            <option value="Cancelled">Cancelled</option>
                        </select>
                    </div>

                    <div className="appointment-list">
                        {filteredAppointments.length === 0 ? (
                            <p className="appointment-empty">
                                No appointments found.
                            </p>
                        ) : (
                            filteredAppointments.map((appointment) => (
                                    <div className="appointment-card" key={appointment.id}>
                                        <div className="appointment-info">
                                            <h3>{animalName(appointment.animalId)}</h3>
                                            <p><strong>Applicant:</strong> {appointment.applicantName}</p>
                                            <p><strong>Type:</strong> {appointment.type}</p>
                                            <p><strong>Date:</strong> {appointment.date}</p>
                                            <p><strong>Time:</strong> {appointment.time}</p>
                                            <p><strong>Notes:</strong> {appointment.notes || 'None'}</p>

                                            <span className={`appointment-status ${appointment.status.toLowerCase()}`}>
                                                {appointment.status}
                                            </span>
                                        </div>

                                        {hasPermission('appointments') && (
                                            <div className="appointment-actions">
                                                <select
                                                    value={appointment.status}
                                                    onChange={(event) =>
                                                        onUpdateAppointment(
                                                            appointment.id,
                                                            event.target.value
                                                        )
                                                    }
                                                >
                                                    <option value="Scheduled">Scheduled</option>
                                                    <option value="Completed">Completed</option>
                                                    <option value="Cancelled">Cancelled</option>
                                                </select>

                                                <button
                                                    onClick={() => onDeleteAppointment(appointment.id)}
                                                >
                                                    Delete
                                                </button>
                                            </div>
                                        )}
                                    </div>
                            ))
                        )}
                    </div>
                </section>
            </main>
        </div>
    );
}

export default AdminAppointments;
