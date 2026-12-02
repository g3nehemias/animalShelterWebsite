import AdopterNavigation from './AdopterNavigation.jsx';
import { useState } from 'react';
import { animalQuery, formatAge, useAnimalData } from '../animalData.js';
import AnimalPagination from './AnimalPagination.jsx';
import StatusBadge from './StatusBadge.jsx';
import './Animals.css';

const textFilters = [
    ['q', 'Search animals', 'Search by name, species or breed…'], ['species', 'Species', 'Species'],
    ['breed', 'Breed', 'Breed'], ['location', 'Location', 'Location']
];
const selectionFilters = [
    ['gender', 'Gender', ['', 'Male', 'Female', 'Unknown']], ['size', 'Size', ['', 'Small', 'Medium', 'Large']],
    ['status', 'Adoption status', ['Available', 'Reserved', 'Adopted']]
];

function Animals({ onNavigate, user, favorites = false }) {
    const [filters, setFilters] = useState({ page: 1, status: 'Available' });
    const path = favorites ? animalQuery('/me/favorites', { page: filters.page }) : animalQuery('/animals', filters);
    const { data, loading, error, reload } = useAnimalData(path);
    const animals = data?.items.map((item) => favorites ? item.animal : item) ?? [];

    function change(event) {
        const { name, value } = event.target;
        setFilters((previous) => ({ ...previous, [name]: value, page: 1 }));
    }

    return (
        <div className="animals-page">
            <AdopterNavigation user={user} currentPage={favorites ? 'favorites' : 'animals'} onNavigate={onNavigate} />

            <header className="animals-header">
                <h1>{favorites ? 'Favorites' : 'Find Your Best New Friend'}</h1>
                {!favorites && <p>Browse our animals looking for their forever homes</p>}
            </header>

            <main className="animals-content">
                {!favorites && (
                    <section className="animals-filters" aria-label="Animal filters">
                        {textFilters.map(([name, label, placeholder]) => (
                            <label key={name} className={name === 'q' ? 'animals-filter-search' : undefined}>
                                {label}
                                <input name={name} type="search" placeholder={placeholder}
                                    maxLength={name === 'species' ? 50 : 100} value={filters[name] ?? ''} onChange={change} />
                            </label>
                        ))}
                        {selectionFilters.map(([name, label, options]) => (
                            <label key={name}>{label}
                                <select name={name} aria-label={label} value={filters[name] ?? ''} onChange={change}>
                                    {options.map((value) => <option key={value} value={value}>{value || 'Any'}</option>)}
                                </select>
                            </label>
                        ))}
                        <label>Minimum age in months
                            <input name="minAge" type="number" min="0" value={filters.minAge ?? ''} onChange={change} />
                        </label>
                        <label>Maximum age in months
                            <input name="maxAge" type="number" min="0" value={filters.maxAge ?? ''} onChange={change} />
                        </label>
                    </section>
                )}

                {loading && <p role="status">{favorites ? 'Loading favorites…' : 'Loading animals…'}</p>}
                {error && <p role="alert">{error} <button onClick={reload}>Retry</button></p>}
                <section className="animals-grid">
                    {animals.map((animal) => (
                        <article className="animal-card" key={animal.id}>
                            {animal.photoUrl && <img src={animal.photoUrl} alt={animal.name} referrerPolicy="no-referrer" />}
                            <div className="animal-card-info">
                                <h2>{animal.name}</h2>
                                <p>{animal.breed}</p>
                                <p>{formatAge(animal.age)} · {animal.gender}</p>
                                <p>{[animal.size, animal.species].filter(Boolean).join(' · ')}</p>
                                <div><StatusBadge status={animal.adoptionStatus} /></div>
                                <button type="button" onClick={() => onNavigate('animal-details', animal)}>View Details</button>
                            </div>
                        </article>
                    ))}
                    {data && !animals.length && <p className="no-animals">{favorites ? 'No saved animals' : 'No animals match your search'}</p>}
                </section>
                <AnimalPagination data={data} loading={loading} onPage={(page) => setFilters((previous) => ({ ...previous, page }))} />
            </main>
        </div>
    );
}

export default Animals;
