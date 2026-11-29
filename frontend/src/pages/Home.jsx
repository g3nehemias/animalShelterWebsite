import './Home.css';
import { useAnimalData } from '../animalData.js';

function Home({ onBrowseAnimals, onNavigate, user }) {
    const { data, loading, error, reload } = useAnimalData('/animals?limit=3');
    const featuredAnimals = data?.items ?? [];
    return (
        <div className="home-page">

            <nav className="navbar">
                <div className="navbar-brand">
                    Animal Shelter Management System
                </div>

                <div className="navbar-links">
                    <button onClick={() => onNavigate('home')}>Home</button>
                    <button onClick={onBrowseAnimals}>Browse Animals</button>
                    {user ? (
                        <>
                            <button onClick={() => onNavigate('applications')}>My Applications</button>
                            <button onClick={() => onNavigate('account')}>Account</button>
                            {user.role === 'Adopter' && <button onClick={() => onNavigate('favorites')}>Favorites</button>}
                        </>
                    ) : <button onClick={() => onNavigate('login')}>Sign In</button>}
                </div>
            </nav>

            <main className="home-content">
                <section className="home-heading">
                    <h1>Featured Animals</h1>
                    <p>Meet your new best friend and give an animal a loving home.</p>
                </section>

                {loading && <p role="status">Loading animals…</p>}
                {error && <p role="alert">{error} <button onClick={reload}>Retry</button></p>}
                {data && !featuredAnimals.length && <p>No animals are currently available.</p>}
                <section className="featured-animals">
                    {featuredAnimals.map((animal) => (
                        <article className="home-animal-card" key={animal.id}>
                            {animal.photoUrl && <img src={animal.photoUrl} alt={animal.name} referrerPolicy="no-referrer" />}

                            <div className="home-animal-info">
                                <h2>{animal.name}</h2>
                                <p>{animal.species} / {animal.breed}</p>

                                <button
                                    type="button"
                                    onClick={() => onNavigate('animal-details', animal)}
                                >
                                    View Details 
                                </button>
                            </div>
                        </article>
                    ))}
                </section>
            </main>
        </div>
    );
}

export default Home;