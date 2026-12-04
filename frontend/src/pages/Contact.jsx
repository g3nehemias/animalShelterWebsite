import { useState } from 'react';
import { accountApi } from '../accountApi.js';
import { useAction } from '../useAction.js';
import AdopterNavigation from './AdopterNavigation.jsx';
import './Account.css';
import './Contact.css';

export default function Contact({ user, animal, onNavigate }) {
    const submission = useAction();
    const [sent, setSent] = useState(false);

    function submit(event) {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        setSent(false);
        submission.run(async () => {
            await accountApi.submitInquiry({
                name: fields.get('name').trim(),
                email: fields.get('email').trim(),
                message: fields.get('message').trim(),
                ...(animal && { animalId: animal.id })
            });
            form.reset();
            setSent(true);
        });
    }

    return (
        <div className="account-page">
            <AdopterNavigation user={user} currentPage="contact" onNavigate={onNavigate} />
            <main className="account-content">
                <header className="account-header"><h1>Contact the Shelter</h1></header>
                <section className="account-form contact-card" aria-labelledby="contact-details">
                    <h2 id="contact-details">Demonstration contact information</h2>
                    <p>Phone <a href="tel:+14175550100">(417) 555-0100</a></p>
                    <p>Email <a href="mailto:shelter@example.invalid">shelter@example.invalid</a></p>
                    <p>Example hours are Monday through Friday, 9 a.m. to 5 p.m. Central Time.</p>
                </section>
                <form className="account-form contact-card" onSubmit={submit} aria-labelledby="contact-inquiry">
                    <h2 id="contact-inquiry">{animal ? `Ask about ${animal.name}` : 'General inquiry'}</h2>
                    <fieldset disabled={submission.pending}>
                        <label className="account-field">Your name
                            <input name="name" autoComplete="name" maxLength={100} required />
                        </label>
                        <label className="account-field">Email address
                            <input name="email" type="email" autoComplete="email" maxLength={255} required />
                        </label>
                        <label className="account-field">Message
                            <textarea name="message" rows={5} maxLength={2000} required />
                        </label>
                        <button type="submit" className="save-account-button">
                            {submission.pending ? 'Sending…' : 'Send inquiry'}
                        </button>
                    </fieldset>
                    {sent && <p role="status">Your inquiry was submitted.</p>}
                    {submission.error && <p role="alert">{submission.error}</p>}
                </form>
            </main>
        </div>
    );
}
