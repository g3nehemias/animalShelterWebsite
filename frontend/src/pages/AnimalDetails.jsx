import AdopterNavigation from './AdopterNavigation.jsx';
import AnimalPhoto from './AnimalPhoto.jsx';
import StatusBadge from './StatusBadge.jsx';
import HealthSummary from './HealthSummary.jsx';
import './AnimalDetails.css';
import { accountApi } from '../accountApi.js';
import { formatAge, useAnimalData } from '../animalData.js';
import { useAction } from '../useAction.js';

function AnimalDetails({ animal, onNavigate, user }) {
    const favorite = useAnimalData(user?.role === 'Adopter' ? '/me/favorites/' + animal.id : null);
    const health = useAnimalData(`/animals/${animal.id}/health-summary`);
    const saveFavorite = useAction();

    function toggleFavorite() {
        saveFavorite.run(async () => {
            await accountApi.setFavorite(animal.id, !favorite.data.saved);
            favorite.reload();
        });
    }

    return (
        <div className="animal-details-page">

            <AdopterNavigation user={user} currentPage="animal-details" onNavigate={onNavigate} />

            <main className="animal-details-content">

                <section className="animal-profile">

                    <div className="animal-profile-image">
                        <AnimalPhoto animal={animal} />
                    </div>

                    <div className="animal-profile-info">
                        <h1>{animal.name}</h1>
                        <h3>{animal.breed}</h3>

                        <div className="animal-basic-info">
                            <p><strong>Species:</strong> {animal.species}</p>
                            <p><strong>Age:</strong> {formatAge(animal.age)}</p>
                            <p><strong>Gender:</strong> {animal.gender}</p>
                            <p><strong>Size:</strong> {animal.size || 'Unspecified'}</p>
                        </div>

                        <StatusBadge status={animal.adoptionStatus}
                            label={animal.adoptionStatus === 'Available' ? 'Available for Adoption' : animal.adoptionStatus} />

                        {animal.adoptionStatus === 'Available' && (!user || user.role === 'Adopter') && (
                            <button className="adopt-button" onClick={() => onNavigate('application', animal)}>Apply to Adopt</button>
                        )}
                        {favorite.loading && <p role="status">Loading favorite…</p>}
                        {favorite.error && <p role="alert">{favorite.error} <button onClick={favorite.reload}>Retry</button></p>}
                        {favorite.data && (
                            <button className="adopt-button" aria-pressed={favorite.data.saved}
                                disabled={saveFavorite.pending || favorite.loading} onClick={toggleFavorite}>
                                {favorite.data.saved ? 'Remove Favorite' : 'Save Favorite'}
                            </button>
                        )}
                        {saveFavorite.error && <p role="alert">{saveFavorite.error}</p>}
                    </div>
                </section>

                <section className="animal-description">
                    <h2> About {animal.name}</h2>
                    <p>{animal.description || 'Contact the shelter to learn more about this animal.'}</p>
                    {animal.color && <p><strong>Color:</strong> {animal.color}</p>}
                    {animal.location && <p><strong>Location:</strong> {animal.location}</p>}
                    <button type="button" className="text-button" onClick={() => onNavigate('contact', animal)}>
                        Ask about {animal.name}
                    </button>
                </section>

                <section className="animal-care">
                    <h2>Medical & Care Information</h2>
                    {health.loading && <p role="status">Loading health summary…</p>}
                    {health.error && <p role="alert">Health summary unavailable. <button type="button" onClick={health.reload}>Retry</button></p>}
                    {!health.loading && !health.error && health.data && <HealthSummary summary={health.data.summary} />}
                </section>
            </main>
        </div>
    );
}

export default AnimalDetails;
