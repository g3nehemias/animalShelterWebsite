
import { useState } from 'react';
import './AdminAnimalProfile.css';
import { accountApi } from '../accountApi.js';
import { animalForm, animalPayload, formatAge } from '../animalData.js';
import { useAction } from '../useAction.js';
import AnimalFields from './AnimalFields.jsx';
import ArchiveAnimal from './ArchiveAnimal.jsx';

function AdminAnimalProfile({
    animal,
    medicalRecords,
    appointments,
    applications,
    adoptionHistory,
    onNavigate,
    onAnimalChanged,
    onAddMedicalRecord,
    onAddAppointment,
    onAddAdoptionRecord
}) {
    const canAddRecords = !animal.archivedAt;
    const [activeTab, setActiveTab] = useState('Overview');
    const save = useAction();
    const [showMedicalForm, setShowMedicalForm] = useState(false);
    const [showAppointmentForm, setShowAppointmentForm] = useState(false);

    const [form, setForm] = useState(null);

    const [medicalForm, setMedicalForm] = useState({
        date: '',
        type: 'Checkup',
        veterinarian: '',
        treatment: '',
        notes: ''
    });

    const [appointmentForm, setAppointmentForm] = useState({
        applicantName: '',
        type: 'Meet and Greet',
        date: '',
        time: '',
        notes: '',
        status: 'Scheduled'
    });

    const [showAdoptionForm, setShowAdoptionForm] = useState(false);

    const [adoptionForm, setAdoptionForm] = useState({
        adopterName: '',
        adoptionDate: '',
        applicationId: '',
        notes: ''
    });

    function handleAnimalChange(event) {
        const { name, value } = event.target;

        setForm((previous) => ({
            ...previous,
            [name]: value
        }));
    }

    function handleSaveAnimal(event) {
        event.preventDefault();
        save.run(async () => {
            const payload = animalPayload(form, animal);
            if (Object.keys(payload).length) {
                await accountApi.saveAnimal(payload, animal.id);
                onAnimalChanged();
            }
            setForm(null);
        });
    }

    function handleMedicalChange(event) {
        const { name, value } = event.target;

        setMedicalForm((previous) => ({
            ...previous,
            [name]: value
        }));
    }

    function handleMedicalSubmit(event) {
        event.preventDefault();
        if (!canAddRecords) return;

        onAddMedicalRecord({
            ...medicalForm,
            id: Date.now(),
            animalId: animal.id
        });

        setMedicalForm({
            date: '',
            type: 'Checkup',
            veterinarian: '',
            treatment: '',
            notes: ''
        });

        setShowMedicalForm(false);
    }

    function handleAppointmentChange(event) {
        const { name, value } = event.target;

        setAppointmentForm((previous) => ({
            ...previous,
            [name]: value
        }));
    }

    function handleAppointmentSubmit(event) {
        event.preventDefault();
        if (!canAddRecords) return;

        onAddAppointment({
            ...appointmentForm,
            id: Date.now(),
            animalId: animal.id
        });

        setAppointmentForm({
            applicantName: '',
            type: 'Meet and Greet',
            date: '',
            time: '',
            notes: '',
            status: 'Scheduled'
        });

        setShowAppointmentForm(false);
    }
    
    function handleAdoptionChange(event) {
    const { name, value } = event.target;

    setAdoptionForm((previous) => ({
        ...previous,
        [name]: value
    }));
}

    function handleAdoptionSubmit(event) {
        event.preventDefault();
        if (!canAddRecords) return;

        onAddAdoptionRecord({
            ...adoptionForm,
            id: Date.now(),
            animalId: animal.id,
            applicationId: adoptionForm.applicationId || null
        });

        setAdoptionForm({
            adopterName: '',
            adoptionDate: '',
            applicationId: '',
            notes: ''
        });

        setShowAdoptionForm(false);
    }

    const tabs = [
        'Overview',
        'Medical Records',
        'Appointments',
        'Applications',
        'Adoption History'
    ];

    return (
        <div className="animal-profile-page">
            <header className="animal-profile-header">
                <button
                    className="profile-back-button"
                    onClick={() => onNavigate('admin-animals')}
                >
                    ← Back to Animal Management
                </button>

                <div className="profile-header-actions">
                    <button
                        className="profile-edit-button"
                        disabled={save.pending}
                        onClick={() => { save.setError(''); setForm(form ? null : animalForm(animal)); }}
                    >
                        {form ? 'Cancel Editing' : 'Edit Animal'}
                    </button>

                    <ArchiveAnimal className="profile-archive-button" animal={animal} includeAnimal
                        onChanged={() => onNavigate('admin-animals')} />
                </div>
            </header>

            <section className="animal-profile-banner">
                {animal.photoUrl ? (
                    <img src={animal.photoUrl} alt={animal.name} referrerPolicy="no-referrer" />
                ) : (
                    <div className="profile-image-placeholder">
                        No Image
                    </div>
                )}

                <div className="animal-profile-heading">
                    <span className="profile-eyebrow">ANIMAL PROFILE</span>
                    <h1>{animal.name}</h1>
                    <p>{animal.breed} · {animal.species}</p>
                    <span className={`profile-status ${animal.adoptionStatus.toLowerCase()}`}>
                        {animal.adoptionStatus}
                    </span>
                </div>

                <div className="animal-profile-id">
                    <span>Animal ID</span>
                    <strong>#{animal.id}</strong>
                </div>
            </section>

            <section className="animal-profile-tabs">
                {tabs.map((tab) => (
                    <button
                        key={tab}
                        className={activeTab === tab ? 'active' : ''}
                        onClick={() => setActiveTab(tab)}
                    >
                        {tab}
                    </button>
                ))}
            </section>

            {form && (
                <section className="profile-content-card">
                    <h2>Edit Animal Information</h2>

                    <form onSubmit={handleSaveAnimal}>
                        <fieldset className="animal-edit-fields" disabled={save.pending}>
                            <div className="profile-form-grid">
                                <AnimalFields values={form} onChange={handleAnimalChange} />
                            </div>
                        </fieldset>
                        {save.error && <p role="alert">{save.error}</p>}

                        <div className="profile-form-actions">
                            <button
                                type="button"
                                disabled={save.pending}
                                onClick={() => setForm(null)}
                            >
                                Cancel
                            </button>
                            <button type="submit" disabled={save.pending}>{save.pending ? 'Saving…' : 'Save Changes'}</button>
                        </div>
                    </form>
                </section>
            )}

            {activeTab === 'Overview' && (
                <section className="profile-content-card">
                    <h2>Animal Information</h2>

                    <div className="profile-details-grid">
                        <div>
                            <span>Species</span>
                            <strong>{animal.species}</strong>
                        </div>
                        <div>
                            <span>Breed</span>
                            <strong>{animal.breed}</strong>
                        </div>
                        <div>
                            <span>Age</span>
                            <strong>{formatAge(animal.age)}</strong>
                        </div>
                        <div>
                            <span>Gender</span>
                            <strong>{animal.gender}</strong>
                        </div>
                        <div>
                            <span>Size</span>
                            <strong>{animal.size}</strong>
                        </div>
                        <div>
                            <span>Adoption Status</span>
                            <strong>{animal.adoptionStatus}</strong>
                        </div>
                        <div>
                            <span>Record Status</span>
                            <strong>{animal.archivedAt ? 'Archived' : 'Active'}</strong>
                        </div>
                    </div>

                    {animal.description && <p>{animal.description}</p>}
                    {animal.archivedAt && <p><strong>Archive reason:</strong> {animal.archiveReason}</p>}
                    <h2 className="profile-overview-subheading">Record Summary</h2>

                    <div className="profile-summary-grid">
                        <div>
                            <strong>{medicalRecords.length}</strong>
                            <span>Medical Records</span>
                        </div>
                        <div>
                            <strong>{appointments.length}</strong>
                            <span>Appointments</span>
                        </div>
                        <div>
                            <strong>{applications.length}</strong>
                            <span>Applications</span>
                        </div>
                    </div>
                </section>
            )}

            {activeTab === 'Medical Records' && (
                <section className="profile-content-card">
                    <div className="profile-section-heading">
                        <div>
                            <h2>Medical Records</h2>
                            <p>Medical history and treatments for {animal.name}.</p>
                        </div>

                        {canAddRecords && (
                            <button onClick={() => setShowMedicalForm(!showMedicalForm)}>
                                {showMedicalForm ? 'Cancel' : '+ Add Record'}
                            </button>
                        )}
                    </div>

                    {canAddRecords && showMedicalForm && (
                        <form className="profile-entry-form" onSubmit={handleMedicalSubmit}>
                            <div className="profile-form-grid">
                                <div>
                                    <label>Date</label>
                                    <input
                                        type="date"
                                        name="date"
                                        value={medicalForm.date}
                                        onChange={handleMedicalChange}
                                        required
                                    />
                                </div>
                                <div>
                                    <label>Record Type</label>
                                    <select
                                        name="type"
                                        value={medicalForm.type}
                                        onChange={handleMedicalChange}
                                    >
                                        <option>Checkup</option>
                                        <option>Vaccination</option>
                                        <option>Treatment</option>
                                        <option>Surgery</option>
                                        <option>Other</option>
                                    </select>
                                </div>
                                <div>
                                    <label>Veterinarian</label>
                                    <input
                                        name="veterinarian"
                                        value={medicalForm.veterinarian}
                                        onChange={handleMedicalChange}
                                        required
                                    />
                                </div>
                                <div>
                                    <label>Treatment</label>
                                    <input
                                        name="treatment"
                                        value={medicalForm.treatment}
                                        onChange={handleMedicalChange}
                                        required
                                    />
                                </div>
                                <div className="profile-full-width">
                                    <label>Notes</label>
                                    <textarea
                                        name="notes"
                                        value={medicalForm.notes}
                                        onChange={handleMedicalChange}
                                    />
                                </div>
                            </div>
                            <button type="submit">Save Medical Record</button>
                        </form>
                    )}

                    {medicalRecords.length === 0 ? (
                        <p className="profile-empty-state">No medical records have been added for this animal.</p>
                    ) : (
                        <div className="profile-record-list">
                            {medicalRecords.map((record) => (
                                <article className="profile-record" key={record.id}>
                                    <div>
                                        <h3>{record.type}</h3>
                                        <span>{record.date}</span>
                                    </div>
                                    <p><strong>Veterinarian:</strong> {record.veterinarian}</p>
                                    <p><strong>Treatment:</strong> {record.treatment}</p>
                                    {record.notes && <p>{record.notes}</p>}
                                </article>
                            ))}
                        </div>
                    )}
                </section>
            )}

            {activeTab === 'Appointments' && (
                <section className="profile-content-card">
                    <div className="profile-section-heading">
                        <div>
                            <h2>Appointments</h2>
                            <p>Scheduled and previous appointments for {animal.name}.</p>
                        </div>

                        {canAddRecords && (
                            <button onClick={() => setShowAppointmentForm(!showAppointmentForm)}>
                                {showAppointmentForm ? 'Cancel' : '+ Add Appointment'}
                            </button>
                        )}
                    </div>

                    {canAddRecords && showAppointmentForm && (
                        <form className="profile-entry-form" onSubmit={handleAppointmentSubmit}>
                            <div className="profile-form-grid">
                                <div>
                                    <label>Applicant Name</label>
                                    <input
                                        name="applicantName"
                                        value={appointmentForm.applicantName}
                                        onChange={handleAppointmentChange}
                                        required
                                    />
                                </div>
                                <div>
                                    <label>Appointment Type</label>
                                    <select
                                        name="type"
                                        value={appointmentForm.type}
                                        onChange={handleAppointmentChange}
                                    >
                                        <option>Meet and Greet</option>
                                        <option>Adoption Visit</option>
                                        <option>Veterinary Visit</option>
                                        <option>Follow-up</option>
                                    </select>
                                </div>
                                <div>
                                    <label>Date</label>
                                    <input
                                        type="date"
                                        name="date"
                                        value={appointmentForm.date}
                                        onChange={handleAppointmentChange}
                                        required
                                    />
                                </div>
                                <div>
                                    <label>Time</label>
                                    <input
                                        type="time"
                                        name="time"
                                        value={appointmentForm.time}
                                        onChange={handleAppointmentChange}
                                        required
                                    />
                                </div>
                                <div className="profile-full-width">
                                    <label>Notes</label>
                                    <textarea
                                        name="notes"
                                        value={appointmentForm.notes}
                                        onChange={handleAppointmentChange}
                                    />
                                </div>
                            </div>
                            <button type="submit">Save Appointment</button>
                        </form>
                    )}

                    {appointments.length === 0 ? (
                        <p className="profile-empty-state">No appointments have been scheduled for this animal.</p>
                    ) : (
                        <div className="profile-record-list">
                            {appointments.map((appointment) => (
                                <article className="profile-record" key={appointment.id}>
                                    <div>
                                        <h3>{appointment.type}</h3>
                                        <span>{appointment.date} · {appointment.time}</span>
                                    </div>
                                    <p><strong>Applicant:</strong> {appointment.applicantName}</p>
                                    <p><strong>Status:</strong> {appointment.status}</p>
                                    {appointment.notes && <p>{appointment.notes}</p>}
                                </article>
                            ))}
                        </div>
                    )}
                </section>
            )}

            {activeTab === 'Applications' && (
                <section className="profile-content-card">
                    <h2>Adoption Applications</h2>
                    <p>Applications associated with {animal.name}.</p>

                    {applications.length === 0 ? (
                        <p className="profile-empty-state">No adoption applications have been submitted for this animal.</p>
                    ) : (
                        <div className="profile-record-list">
                            {applications.map((application) => (
                                <article className="profile-record" key={application.id}>
                                    <div>
                                        <h3>Application #{application.id}</h3>
                                        <span>{application.date}</span>
                                    </div>
                                    <p><strong>Applicant:</strong> {application.applicantName || 'Not available'}</p>
                                    <p><strong>Status:</strong> {application.status}</p>
                                </article>
                            ))}
                        </div>
                    )}
                </section>
            )}

            {activeTab === 'Adoption History' && (
                <section className="profile-content-card">
                    <div className="profile-section-heading">
                        <div>
                            <h2>Adoption History</h2>
                            <p>Demo records for {animal.name}. The adoption workflow is pending.</p>
                        </div>

                        {canAddRecords && (
                            <button onClick={() => setShowAdoptionForm(!showAdoptionForm)}>
                                {showAdoptionForm ? 'Cancel' : '+ Record Adoption'}
                            </button>
                        )}
                    </div>

                    {canAddRecords && showAdoptionForm && (
                        <form
                            className="profile-entry-form"
                            onSubmit={handleAdoptionSubmit}
                        >
                            <div className="profile-form-grid">
                                <div>
                                    <label>Adopter Name</label>
                                    <input
                                        name="adopterName"
                                        value={adoptionForm.adopterName}
                                        onChange={handleAdoptionChange}
                                        required
                                    />
                                </div>

                                <div>
                                    <label>Adoption Date</label>
                                    <input
                                        type="date"
                                        name="adoptionDate"
                                        value={adoptionForm.adoptionDate}
                                        onChange={handleAdoptionChange}
                                        required
                                    />
                                </div>

                                <div>
                                    <label>Related Application</label>
                                    <select
                                        name="applicationId"
                                        value={adoptionForm.applicationId}
                                        onChange={handleAdoptionChange}
                                    >
                                        <option value="">No linked application</option>

                                        {applications.map((application) => (
                                            <option
                                                key={application.id}
                                                value={application.id}
                                            >
                                                Application #{application.id}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div className="profile-full-width">
                                    <label>Additional Notes</label>
                                    <textarea
                                        name="notes"
                                        value={adoptionForm.notes}
                                        onChange={handleAdoptionChange}
                                        placeholder="Optional adoption details..."
                                    />
                                </div>
                            </div>

                            <button type="submit">
                                Save Adoption Record
                            </button>
                        </form>
                    )}

                    {adoptionHistory.length === 0 ? (
                        <p className="profile-empty-state">
                            No finalized adoption history is currently recorded
                            for this animal.
                        </p>
                    ) : (
                        <div className="profile-record-list">
                            {adoptionHistory.map((record) => (
                                <article className="profile-record" key={record.id}>
                                    <div>
                                        <h3>{record.adopterName}</h3>
                                        <span>
                                            Adopted on {record.adoptionDate}
                                        </span>
                                    </div>

                                    {record.applicationId && (
                                        <p>
                                            <strong>Application:</strong>{' '}
                                            #{record.applicationId}
                                        </p>
                                    )}

                                    {record.notes && (
                                        <p>
                                            <strong>Notes:</strong> {record.notes}
                                        </p>
                                    )}

                                    <p>
                                        <strong>Status:</strong> Completed Adoption
                                    </p>
                                </article>
                            ))}
                        </div>
                    )}
                </section>
            )}
        </div>
    );
}

export default AdminAnimalProfile;
