import './AnimalPhoto.css';

export default function AnimalPhoto({ animal }) {
    return animal.photoUrl
        ? <img src={animal.photoUrl} alt={animal.name} referrerPolicy="no-referrer" />
        : <div className="animal-photo-placeholder">Photo unavailable</div>;
}
