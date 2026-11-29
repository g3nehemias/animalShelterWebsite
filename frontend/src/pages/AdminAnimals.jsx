
import { useState } from 'react';
import './AdminAnimals.css';
import { accountApi } from '../accountApi.js';
import { animalForm, animalPayload, animalQuery, formatAge, useAnimalData } from '../animalData.js';
import { useAction } from '../useAction.js';
import AnimalFields from './AnimalFields.jsx';
import AnimalPagination from './AnimalPagination.jsx';
import ArchiveAnimal from './ArchiveAnimal.jsx';

function AdminAnimals({ onNavigate, onLogout, currentUser, hasPermission }) {
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('');
    const [showArchived, setShowArchived] = useState(false);
    const [page, setPage] = useState(1);
    const [formData, setFormData] = useState(null);
    const [editingAnimal, setEditingAnimal] = useState(null);
    const { data, loading, error, reload } = useAnimalData(animalQuery('/staff/animals', {
        archived: showArchived, status: statusFilter, q: search, page
    }));
    const save = useAction();

    function openForm(animal) {
        save.setError('');
        setEditingAnimal(animal);
        setFormData(animalForm(animal));
    }

    function handleChange(event) {
        const { name, value } = event.target;
        setFormData((previous) => ({ ...previous, [name]: value }));
    }

    function handleSubmit(event) {
        event.preventDefault();
        save.run(async () => {
            const payload = animalPayload(formData, editingAnimal);
            if (Object.keys(payload).length) await accountApi.saveAnimal(payload, editingAnimal?.id);
            setFormData(null);
            reload();
        });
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

                    <button className="admin-menu-item active">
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


                <button
                    className="admin-logout"
                    onClick={onLogout}
                >
                    Log Out
                </button>
            </aside>

            <main className="admin-main">
                <header className="admin-header">
                    <div>
                        <h1>Animal Management</h1>
                        <p> Welcome, {currentUser?.firstName || 'User'}.
                            Manage shelter animals.
                        </p>
                    </div>

                     <span className="admin-role">
                        {currentUser?.role}
                    </span>

                    {hasPermission('animals') && (
                        <button
                            className="add-animal-button"
                            onClick={() => openForm(null)}
                        >
                            + Add New Animal
                        </button>
                    )}
                </header>

                <section className="animal-management-tools">
                    <input
                        type="text"
                        placeholder="Search by name, species, or breed..."
                        aria-label="Search shelter animals" maxLength={100} value={search}
                        onChange={(event) => { setSearch(event.target.value); setPage(1); }}
                    />

                    <select
                        aria-label="Adoption status" value={statusFilter}
                        onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}
                    >
                        <option value="">All Statuses</option>
                        <option value="Available">Available</option>
                        <option>Reserved</option>
                        <option>Fostered</option>
                        <option>Unavailable</option>
                        <option value="Adopted">Adopted</option>
                    </select>

                    <button
                        className="archive-toggle-button"
                        onClick={() => { setShowArchived(!showArchived); setPage(1); }}
                    >
                        {showArchived ? 'View Active Animals' : 'View Archived Animals'}
                    </button>
                </section>

                {formData && (
                    <section className="animal-form-card">
                        <h2>{editingAnimal ? 'Edit Animal' : 'Add New Animal'}</h2>

                        <form onSubmit={handleSubmit}>
                            <fieldset className="animal-edit-fields" disabled={save.pending}>
                                <div className="animal-form-grid">
                                    <AnimalFields values={formData} onChange={handleChange} />
                                </div>
                            </fieldset>
                            {save.error && <p role="alert">{save.error}</p>}

                            <div className="animal-form-actions">
                                <button
                                    type="button"
                                    className="cancel-animal-button"
                                    disabled={save.pending}
                                    onClick={() => setFormData(null)}
                                >
                                    Cancel
                                </button>

                                <button type="submit" className="save-animal-button" disabled={save.pending}>
                                    {save.pending ? 'Saving…' : editingAnimal ? 'Save Changes' : 'Add Animal'}
                                </button>
                            </div>
                        </form>
                    </section>
                )}

                <section className="admin-animal-list">
                    <div className="animal-list-heading">
                        <h2>{showArchived ? 'Archived Animals' : 'Shelter Animals'}</h2>
                        {data && <span>{data.total} animals</span>}
                    </div>

                    {loading && <p role="status">Loading animals…</p>}
                    {error && <p role="alert">{error} <button onClick={reload}>Retry</button></p>}
                    {data?.items.length === 0 && <p className="empty-animal-list">No animals found.</p>}
                    <div className="admin-animal-grid">
                        {data?.items.map((animal) => (
                                <article className="admin-animal-card" key={animal.id}>
                                    {animal.photoUrl ? (
                                        <img src={animal.photoUrl} alt={animal.name} referrerPolicy="no-referrer" />
                                    ) : (
                                        <div className="animal-image-placeholder">
                                            No Image
                                        </div>
                                    )}

                                    <div className="admin-animal-info">
                                        <div className="animal-card-heading">
                                            <h3>{animal.name}</h3>
                                            <span className={`animal-status ${animal.adoptionStatus.toLowerCase()}`}>
                                                {animal.adoptionStatus}
                                            </span>
                                        </div>

                                        <p>{animal.breed}</p>
                                        <p>{animal.species} · {formatAge(animal.age)} · {animal.gender}</p>
                                        <p>Size: {animal.size}</p>

                                        <div className="admin-animal-actions">
                                            <button onClick={() => onNavigate('admin-animal-profile', animal)}>View Profile</button>
                                            <button onClick={() => openForm(animal)}>Edit</button>
                                            <ArchiveAnimal className="archive-animal-button" animal={animal}
                                                onChanged={() => { if (data.items.length === 1 && page > 1) setPage(page - 1); else reload(); }} />
                                        </div>
                                    </div>
                                </article>
                        ))}
                    </div>
                    <AnimalPagination data={data} loading={loading} onPage={setPage} />
                </section>
            </main>
        </div>
    );
}

export default AdminAnimals;
