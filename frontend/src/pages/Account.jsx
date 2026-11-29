import { useState } from 'react';
import { accountApi } from '../accountApi.js';
import { phonePattern, profileChanges, profileFields } from '../accountFields.js';
import { hasPermission } from '../access.js';
import { useAction } from '../useAction.js';
import './Account.css';

function Account({ user, onNavigate, onProfileUpdated, onLogout, logoutPending }) {
    const [draft, setDraft] = useState(null);
    const [message, setMessage] = useState('');
    const { run, pending, error, setError } = useAction();
    const account = draft ?? user;
    const isEditing = draft !== null;

    function handleChange(event) {
        const { name, value } = event.target;
        setDraft((previous) => ({ ...previous, [name]: value }));
    }

    function handleSubmit(event) {
        event.preventDefault();
        run(async () => {
            const changes = profileChanges(draft, user);
            if (Object.keys(changes).length === 0) {
                setMessage('No changes to save.');
            } else {
                const { user: updated } = await accountApi.updateProfile(changes);
                onProfileUpdated(updated);
                setMessage('Account information saved successfully.');
            }
            setDraft(null);
        });
    }

    return (
        <div className="account-page">

            <nav className="navbar">
                <div className="navbar-brand">
                    Animal Shelter Management System
                </div>

                <div className="navbar-links">
                    {hasPermission(user, 'dashboard') ? (
                        <button onClick={() => onNavigate('admin-dashboard')}>Dashboard</button>
                    ) : (
                        <>
                            <button onClick={() => onNavigate('home')}>Home</button>
                            <button onClick={() => onNavigate('animals')}>Browse Animals</button>
                            <button onClick={() => onNavigate('applications')}>My Applications</button>
                        </>
                    )}
                    <button onClick={() => onNavigate('account')}>Account</button>
                </div>
            </nav>

            <main className="account-content">

                <header className="account-header">
                    <h1>My Account</h1>
                    <p>Manage your personal information and account details.</p>
                </header>

                <form className="account-form" onSubmit={handleSubmit}>

                    <section className="account-section">
                        <h2>Personal Information</h2>

                        <div className="account-grid">
                            <div className="account-field">
                                <label htmlFor="account-firstName">First Name</label>
                                <input
                                    id="account-firstName" name="firstName" maxLength={49}
                                    value={account.firstName ?? ''}
                                    onChange={handleChange}
                                    disabled={!isEditing || pending}
                                    required
                                />
                            </div>

                            <div className="account-field">
                                <label htmlFor="account-lastName">Last Name</label>
                                <input
                                    id="account-lastName" name="lastName" maxLength={49}
                                    value={account.lastName ?? ''}
                                    onChange={handleChange}
                                    disabled={!isEditing || pending}
                                    required
                                />
                            </div>

                            <div className="account-field">
                                <label htmlFor="account-email">Email Address</label>
                                <input
                                    type="email"
                                    id="account-email" name="email" maxLength={255}
                                    value={user.email}
                                    readOnly
                                />
                            </div>

                            <div className="account-field">
                                <label htmlFor="account-phone">Phone Number</label>
                                <input
                                    type="tel"
                                    id="account-phone" name="phone" maxLength={20}
                                    value={account.phone ?? ''}
                                    pattern={account.phone !== user.phone ? phonePattern : undefined}
                                    title="Include at least seven digits."
                                    required={account.phone !== user.phone}
                                    onChange={handleChange}
                                    disabled={!isEditing || pending}
                                />
                            </div>
                        </div>
                    </section>

                    <section className="account-section">
                        <h2>Address Information</h2>

                        <div className="account-grid">
                            <div className="account-field full-width">
                                <label htmlFor="account-address">Street Address</label>
                                <input
                                    id="account-address" name="address" maxLength={200}
                                    value={account.address ?? ''}
                                    onChange={handleChange}
                                    disabled={!isEditing || pending}
                                />
                            </div>

                            <div className="account-field">
                                <label htmlFor="account-city">City</label>
                                <input
                                    id="account-city" name="city" maxLength={100}
                                    value={account.city ?? ''}
                                    onChange={handleChange}
                                    disabled={!isEditing || pending}
                                />
                            </div>

                            <div className="account-field">
                                <label htmlFor="account-state">State</label>
                                <input
                                    id="account-state" name="state" maxLength={100}
                                    value={account.state ?? ''}
                                    onChange={handleChange}
                                    disabled={!isEditing || pending}
                                />
                            </div>

                            <div className="account-field">
                                <label htmlFor="account-zipCode">ZIP Code</label>
                                <input
                                    id="account-zipCode" name="zipCode" maxLength={20}
                                    value={account.zipCode ?? ''}
                                    onChange={handleChange}
                                    disabled={!isEditing || pending}
                                />
                            </div>
                        </div>
                    </section>

                    {error && <p role="alert">{error}</p>}
                    {message && <p className="account-message" role="status">{message}</p>}

                    <div className="account-actions">
                        {isEditing ? (
                            <>
                                <button
                                    type="button"
                                    className="cancel-edit-button"
                                    disabled={pending}
                                    onClick={() => {
                                        setDraft(null);
                                        setError('');
                                        setMessage('');
                                    }}
                                >
                                    Cancel
                                </button>

                                <button type="submit" className="save-account-button" disabled={pending}>
                                    {pending ? 'Saving…' : 'Save Changes'}
                                </button>
                            </>
                        ) : (
                            <button
                                type="button"
                                className="edit-account-button"
                                onClick={() => {
                                    setDraft(profileFields(user));
                                    setMessage('');
                                }}
                            >
                                Edit Information
                            </button>
                        )}
                    </div>

                </form>

                <section className="account-logout">
                    <h2>Account Actions</h2>
                    <p>Want to leave your account?</p>

                    <button
                        className="logout-button"
                        onClick={onLogout}
                        disabled={logoutPending || pending}
                    >
                        Log Out
                    </button>
                </section>

            </main>
        </div>
    );
}

export default Account;
