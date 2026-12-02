
import { useState } from 'react';
import { calendarDate } from '../adoptionDates.js';
import AnimalPhoto from './AnimalPhoto.jsx';
import StatusBadge from './StatusBadge.jsx';
import './AdminAnimalProfile.css';
import { accountApi } from '../accountApi.js';
import { animalForm, animalPayload, formatAge, readAllPages, useAnimalData } from '../animalData.js';
import { useAction } from '../useAction.js';
import AnimalFields from './AnimalFields.jsx';
import ArchiveAnimal from './ArchiveAnimal.jsx';
import AdoptionAppointmentsPanel from './AdoptionAppointmentsPanel.jsx';
import ApplicationActions from './ApplicationActions.jsx';

function AdminAnimalProfile({
    animal,
    medicalRecords,
    onNavigate,
    onAnimalChanged,
    onAddMedicalRecord
}) {
    const canAddRecords = !animal.archivedAt;
    const [activeTab, setActiveTab] = useState('Overview');
    const save = useAction();
    const [showMedicalForm, setShowMedicalForm] = useState(false);

    const [form, setForm] = useState(null);

    const [medicalForm, setMedicalForm] = useState({
        date: '',
        type: 'Checkup',
        veterinarian: '',
        treatment: '',
        notes: ''
    });

    const applicationPath = `/staff/applications?animalId=${animal.id}`;
    const applicationData = useAnimalData(activeTab === 'Adoption History' ? applicationPath + '&status=Completed'
        : ['Overview', 'Applications'].includes(activeTab) ? applicationPath : null, readAllPages);
    const appointmentCount = useAnimalData(activeTab === 'Overview' ? `/staff/adoption-appointments?animalId=${animal.id}&limit=1` : null);

    function refreshAdoptions() {
        applicationData.reload();
        onAnimalChanged();
    }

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
                <AnimalPhoto animal={animal} />

                <div className="animal-profile-heading">
                    <span className="profile-eyebrow">ANIMAL PROFILE</span>
                    <h1>{animal.name}</h1>
                    <p>{animal.breed} · {animal.species}</p>
                    <StatusBadge status={animal.adoptionStatus} />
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
                            <StatusBadge status={animal.adoptionStatus} />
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
                            <strong>{appointmentCount.data?.total ?? '—'}</strong>
                            <span>Appointments</span>
                        </div>
                        <div>
                            <strong>{applicationData.data?.length ?? '—'}</strong>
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
                            <p>Medical records demo. Entries are kept for this page session.</p>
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
                    <h2>Adoption Appointments</h2>
                    <AdoptionAppointmentsPanel animal={animal} />
                </section>
            )}

            {['Applications', 'Adoption History'].includes(activeTab) && (
                <section className="profile-content-card">
                    <h2>{activeTab === 'Applications' ? 'Adoption Applications' : 'Adoption History'}</h2>
                    {applicationData.loading && <p role="status">Loading applications…</p>}
                    {applicationData.error && <p role="alert">{applicationData.error} <button onClick={applicationData.reload}>Retry</button></p>}
                    {applicationData.data?.length === 0 && <p className="profile-empty-state">
                        {activeTab === 'Applications' ? 'No adoption applications for this animal.' : 'No completed adoptions for this animal.'}
                    </p>}
                    <div className="profile-record-list">
                        {applicationData.data?.map((application) => (
                            <article className="profile-record" key={application.id}>
                                <div>
                                    <h3>Application #{application.id}</h3>
                                    <span>{calendarDate(application.adoptionCompletionDate ?? application.applicationDate)}</span>
                                </div>
                                <p><strong>Applicant:</strong> {application.applicantFirstName} {application.applicantLastName}</p>
                                <p><strong>Status:</strong> <StatusBadge status={application.applicationStatus} /></p>
                                {application.rejectionReason && <p>Rejection reason: {application.rejectionReason}</p>}
                                {application.cancellationReason && <p>Cancellation reason: {application.cancellationReason}</p>}
                                <ApplicationActions application={application} staff onChanged={refreshAdoptions} />
                            </article>
                        ))}
                    </div>
                </section>
            )}

        </div>
    );
}

export default AdminAnimalProfile;
