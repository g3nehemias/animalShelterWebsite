import { useState } from 'react';
import { useAnimalData } from '../animalData.js';
import { formatCentral } from '../volunteerDates.js';
import AnimalPagination from './AnimalPagination.jsx';
import './Account.css';
import './Contact.css';

export default function AdminInquiries() {
    const [page, setPage] = useState(1);
    const inbox = useAnimalData(`/staff/inquiries?page=${page}`);
    const data = inbox.loading ? null : inbox.data;
    return (
        <main className="admin-main">
            <header className="admin-header"><h1>Shelter Inquiries</h1></header>
            {inbox.loading && <p role="status">Loading inquiries…</p>}
            {inbox.error && <p role="alert">{inbox.error} <button type="button" onClick={inbox.reload}>Retry</button></p>}
            {data?.items.length === 0 && <p>No inquiries found.</p>}
            {data?.items.map((item) => (
                <article key={item.id} className="account-form contact-card">
                    <h2>{item.animal ? `About ${item.animal.name}` : 'General inquiry'}</h2>
                    <time dateTime={item.createdAt}>{formatCentral(item.createdAt)}</time>
                    <p><strong>{item.name}</strong> · {item.email}</p>
                    <p className="inquiry-message">{item.message}</p>
                </article>
            ))}
            <AnimalPagination data={data} loading={inbox.loading} onPage={setPage} label="Inquiry pages" />
        </main>
    );
}
