import AdopterNavigation from './AdopterNavigation.jsx';
import { useState } from 'react';
import { accountApi } from '../accountApi.js';
import { useAction } from '../useAction.js';
import './AdoptionApplication.css';

function AdoptionApplication({ animal, user, onNavigate }) {
    const submission = useAction();
    const [formData, setFormData] = useState({
        firstName: user.firstName ?? '',
        lastName: user.lastName ?? '',
        email: user.email ?? '',
        phone: user.phone ?? '',
        address: user.address ?? '',
        city: user.city ?? '',
        state: user.state ?? '',
        zipCode: user.zipCode ?? '',
        housingType: '',
        ownOrRent: '',
        hasPets: '',
        petExperience: '',
        reason: '',
        agreement: false
    });

    function handleChange(event) {
        const { name, value, type, checked } = event.target;

        setFormData({
            ...formData,
            [name]: type === 'checkbox' ? checked : value
        });
    }

    function handleSubmit(event) {
        event.preventDefault();

        const { agreement, hasPets, ...answers } = formData;
        submission.run(async () => {
            await accountApi.submitApplication({
                ...answers, animalId: animal.id, hasPets: hasPets === 'Yes', consentConfirmed: agreement
            });
            onNavigate('applications');
        });
    }

    return (
        <div className="application-page">
            <AdopterNavigation user={user} currentPage="application" onNavigate={onNavigate} />

            <main className="application-content">
                <button
                    className="back-button"
                    onClick={() => onNavigate('animal-details', animal)}
                    disabled={submission.pending}
                >
                    Back to Animal Details
                </button>

                <header className="application-header">
                    <h1>Adoption Application</h1>
                    <p>Please complete the form below to apply for adoption</p>
                </header>

                <section className="applying-for">
                    <h2>Applying to Adopt</h2>
                    <p><strong>Animal:</strong> {animal.name}</p>
                    <p><strong>Breed:</strong> {animal.breed}</p>
                    <p><strong>Species:</strong> {animal.species}</p>
                </section>

                <form className="application-form" onSubmit={handleSubmit}>
                    <section className="form-section">
                        <h2>Personal Information</h2>

                        <div className="form-grid">
                            <div className="form-group">
                                <label htmlFor="firstName">First Name</label>
                                <input id="firstName" name="firstName" maxLength={49} autoComplete="given-name" value={formData.firstName}
                                    onChange={handleChange} required />
                            </div>

                            <div className="form-group">
                                <label htmlFor="lastName">Last Name</label>
                                <input id="lastName" name="lastName" maxLength={49} autoComplete="family-name" value={formData.lastName}
                                    onChange={handleChange} required />
                            </div>

                            <div className="form-group">
                                <label htmlFor="email">Email Address</label>
                                <input type="email" id="email" name="email" maxLength={255} autoComplete="email" value={formData.email}
                                    onChange={handleChange} required />
                            </div>

                            <div className="form-group">
                                <label htmlFor="phone">Phone Number</label>
                                <input type="tel" id="phone" name="phone" maxLength={20} autoComplete="tel" value={formData.phone}
                                    onChange={handleChange} required />
                            </div>

                            <div className="form-group full-width">
                                <label htmlFor="address">Street Address</label>
                                <input id="address" name="address" maxLength={200} autoComplete="street-address" value={formData.address}
                                    onChange={handleChange} required />
                            </div>

                            <div className="form-group">
                                <label htmlFor="city">City</label>
                                <input id="city" name="city" maxLength={100} autoComplete="address-level2" value={formData.city}
                                    onChange={handleChange} required />
                            </div>

                            <div className="form-group">
                                <label htmlFor="state">State</label>
                                <input id="state" name="state" maxLength={100} autoComplete="address-level1" value={formData.state}
                                    onChange={handleChange} required />
                            </div>

                            <div className="form-group">
                                <label htmlFor="zipCode">ZIP Code</label>
                                <input id="zipCode" name="zipCode" maxLength={20} autoComplete="postal-code" value={formData.zipCode}
                                    onChange={handleChange} required />
                            </div>
                        </div>
                    </section>

                    <section className="form-section">
                        <h2>Living Situation</h2>

                        <div className="form-grid">
                            <div className="form-group">
                                <label htmlFor="housingType">Type of Housing</label>
                                <select id="housingType" name="housingType" value={formData.housingType}
                                    onChange={handleChange} required>
                                    <option value="">Select housing type</option>
                                    <option value="House">House</option>
                                    <option value="Apartment">Apartment</option>
                                    <option value="Townhouse">Townhouse</option>
                                    <option value="Other">Other</option>
                                </select>
                            </div>

                            <div className="form-group">
                                <label htmlFor="ownOrRent">Do you own or rent?</label>
                                <select id="ownOrRent" name="ownOrRent" value={formData.ownOrRent}
                                    onChange={handleChange} required>
                                    <option value="">Select an option</option>
                                    <option value="Own">Own</option>
                                    <option value="Rent">Rent</option>
                                </select>
                            </div>

                            <div className="form-group">
                                <label htmlFor="hasPets">Do you currently have pets?</label>
                                <select id="hasPets" name="hasPets" value={formData.hasPets}
                                    onChange={handleChange} required>
                                    <option value="">Select an option</option>
                                    <option value="Yes">Yes</option>
                                    <option value="No">No</option>
                                </select>
                            </div>
                        </div>
                    </section>

                    <section className="form-section">
                        <h2>Pet Experience</h2>

                        <div className="form-group">
                            <label htmlFor="petExperience">Tell us about your previous experience with pets.</label>
                            <textarea
                                id="petExperience"
                                name="petExperience"
                                value={formData.petExperience}
                                onChange={handleChange}
                                rows="4"
                                maxLength={2000}
                                required
                            />
                        </div>

                        <div className="form-group">
                            <label htmlFor="adoptionReason">Why would you like to adopt this animal?</label>
                            <textarea
                                id="adoptionReason"
                                name="reason"
                                value={formData.reason}
                                onChange={handleChange}
                                rows="4"
                                maxLength={2000}
                                required
                            />
                        </div>
                    </section>

                    <section className="form-section">
                        <h2>Agreement</h2>

                        <label className="agreement-option">
                            <input
                                type="checkbox"
                                name="agreement"
                                checked={formData.agreement}
                                onChange={handleChange}
                                required
                            />
                            I confirm that the information provided is accurate
                            and agree to the shelter's adoption review process.
                        </label>
                    </section>

                    {submission.error && <p role="alert">{submission.error}</p>}
                    <div className="application-actions">
                        <button type="button" className="cancel-button"
                            disabled={submission.pending} onClick={() => onNavigate('animal-details', animal)}>
                            Cancel
                        </button>

                        <button type="submit" className="submit-button" disabled={submission.pending}>
                            {submission.pending ? 'Submitting…' : 'Submit Application'}
                        </button>
                    </div>
                </form>
            </main>
        </div>
    );
}

export default AdoptionApplication;
