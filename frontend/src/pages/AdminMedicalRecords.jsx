import { useState } from 'react';
import { useAnimalReferences } from '../animalData.js';
import './AdminMedicalRecords.css';
function AdminMedicalRecords({
    medicalRecords,
    onNavigate,
    onAddRecord,
    onLogout,
    currentUser,
    hasPermission
}) {
    const [search, setSearch] = useState('');
    const [typeFilter, setTypeFilter] = useState('All');
    const [showForm, setShowForm] = useState(false);
    const canEditMedicalRecords = hasPermission('edit-medical-records');
    const { activeAnimals, animalName, canSelectAnimal, loading, error, reload } = useAnimalReferences();

    const [formData, setFormData] = useState({
        animalId: '',
        date: '',
        type: 'Vaccination',
        veterinarian: '',
        treatment: '',
        notes: ''
    });

    const filteredRecords = medicalRecords.filter((record) => {
        const matchesSearch =
            animalName(record.animalId).toLowerCase().includes(search.toLowerCase()) ||
            record.treatment.toLowerCase().includes(search.toLowerCase());

        const matchesType =
            typeFilter === 'All' || record.type === typeFilter;

        return matchesSearch && matchesType;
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

        if (!canEditMedicalRecords) return;

        if (!canSelectAnimal(formData.animalId) || !formData.date || !formData.treatment) {
            return;
        }

        onAddRecord({
            ...formData,
            id: Date.now(),
            animalId: Number(formData.animalId)
        });

        setFormData({
            animalId: '',
            date: '',
            type: 'Vaccination',
            veterinarian: '',
            treatment: '',
            notes: ''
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
                        <button className="admin-menu-item active">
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
                    <h1>Medical Records</h1>
                    <p>Medical records demo. Entries are kept for this page session. Veterinary appointments are outside the adoption schedule.</p>
                    <p>
                        Welcome, {currentUser?.firstName || 'User'}.
                        Track animal health, treatments, and vaccinations.
                    </p>
                </div>

                <span className="admin-role">{currentUser?.role}</span>

                    {canEditMedicalRecords && (
                        <button
                            className="medical-add-button"
                            onClick={() => setShowForm(!showForm)}
                        >
                            {showForm ? 'Cancel' : 'Add Medical Record'}
                        </button>
                    )}
                </header>

                {loading && <p role="status">Loading animal references…</p>}
                {error && <p role="alert">{error} <button type="button" onClick={reload}>Retry</button></p>}

                {canEditMedicalRecords && showForm && (
                    <form className="medical-form" onSubmit={handleSubmit}>
                        <h2>Add Medical Record</h2>

                        <label htmlFor="medical-record-animal">Animal</label>
                        <select
                            id="medical-record-animal"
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

                        <label>Date</label>
                        <input
                            type="date"
                            name="date"
                            value={formData.date}
                            onChange={handleInputChange}
                            required
                        />

                        <label>Record Type</label>
                        <select
                            name="type"
                            value={formData.type}
                            onChange={handleInputChange}
                        >
                            <option value="Vaccination">Vaccination</option>
                            <option value="Checkup">Checkup</option>
                            <option value="Treatment">Treatment</option>
                            <option value="Surgery">Surgery</option>
                            <option value="Medication">Medication</option>
                            <option value="Other">Other</option>
                        </select>

                        <label>Veterinarian</label>
                        <input
                            type="text"
                            name="veterinarian"
                            value={formData.veterinarian}
                            onChange={handleInputChange}
                            placeholder="Veterinarian name"
                        />

                        <label>Treatment</label>
                        <input
                            type="text"
                            name="treatment"
                            value={formData.treatment}
                            onChange={handleInputChange}
                            placeholder="Treatment or procedure"
                            required
                        />

                        <label>Additional Notes</label>
                        <textarea
                            name="notes"
                            value={formData.notes}
                            onChange={handleInputChange}
                            placeholder="Enter additional medical details..."
                        />

                        <button type="submit" disabled={!canSelectAnimal(formData.animalId)}>Save Medical Record</button>
                    </form>
                )}

                <section className="medical-content">
                    <div className="medical-tools">
                        <input
                            type="text"
                            placeholder="Search by animal or treatment..."
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                        />
                        <select
                            value={typeFilter}
                            onChange={(event) => setTypeFilter(event.target.value)}
                        >
                            <option value="All">All Record Types</option>
                            <option value="Vaccination">Vaccination</option>
                            <option value="Checkup">Checkup</option>
                            <option value="Treatment">Treatment</option>
                            <option value="Surgery">Surgery</option>
                            <option value="Medication">Medication</option>
                            <option value="Other">Other</option>
                        </select>
                    </div>

                    <div className="medical-record-list">
                        {filteredRecords.length === 0 ? (
                            <p className="medical-empty">
                                No medical records found
                            </p>
                        ) : (
                            filteredRecords.map((record) => (
                                    <div className="medical-record-card" key={record.id}>
                                        <div>
                                            <h3>{animalName(record.animalId)}</h3>
                                            <span className="medical-record-type">
                                                {record.type}
                                            </span>
                                            <p><strong>Date:</strong> {record.date}</p>
                                            <p><strong>Veterinarian:</strong> {record.veterinarian || 'Not specified'}</p>
                                            <p><strong>Treatment:</strong> {record.treatment}</p>
                                            <p><strong>Notes:</strong> {record.notes || 'None'}</p>
                                        </div>
                                    </div>
                            ))
                        )}
                    </div>
                </section>
            </main>
        </div>
    );
}    

export default AdminMedicalRecords;
