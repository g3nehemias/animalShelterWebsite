import './AnimalDetails.css';
import { accountApi } from '../accountApi.js';
import { formatAge, useAnimalData } from '../animalData.js';
import { useAction } from '../useAction.js';

function AnimalDetails({ animal, onNavigate, user }) {
    const favorite = useAnimalData(user?.role === 'Adopter' ? '/me/favorites/' + animal.id : null);
    const saveFavorite = useAction();

    function toggleFavorite() {
        saveFavorite.run(async () => {
            await accountApi.setFavorite(animal.id, !favorite.data.saved);
            favorite.reload();
        });
    }

    return (
        <div className="animal-details-page">

            <nav className="navbar">
                <div className="navbar-brand">
                    Animal Shelter Management System
                </div>

                <div className="navbar-links">
                    <button onClick={() => onNavigate('home')}>Home</button>
                    <button onClick={() => onNavigate('animals')}>Browse Animals</button>
                    {user ? (
                        <>
                            <button onClick={() => onNavigate('applications')}>My Applications</button>
                            <button onClick={() => onNavigate('account')}>Account</button>
                            {user.role === 'Adopter' && <button onClick={() => onNavigate('favorites')}>Favorites</button>}
                        </>
                    ) : <button onClick={() => onNavigate('login')}>Sign In</button>}
                </div>
            </nav>

            <main className="animal-details-content">

                <section className="animal-profile">

                    <div className="animal-profile-image">
                        {animal.photoUrl && <img src={animal.photoUrl} alt={animal.name} referrerPolicy="no-referrer" />}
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

                        <div className="adoption-status">
                            {animal.adoptionStatus === 'Available' ? 'Available for Adoption' : animal.adoptionStatus}
                        </div>

                        {animal.adoptionStatus === 'Available' && (
                            <button className="adopt-button" onClick={() => onNavigate('application')}>Apply to Adopt</button>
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
                </section>

                <section className="animal-care">
                    <h2>Medical & Care Information</h2>
                    <p><strong>Vaccinations:</strong> Information available from shelter staff.</p>
                    <p><strong>Spay / Neuter:</strong> Information available from shelter staff.</p>
                    <p><strong>Special Care:</strong> Contact the shelter for more information.</p>
                </section>
            </main>
        </div>
    );
}

export default AnimalDetails;