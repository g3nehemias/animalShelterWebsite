import { useState } from 'react';
import { accountApi } from '../accountApi.js';
import { readAllPages, useAnimalData } from '../animalData.js';
import { useAction } from '../useAction.js';
import { useShiftClock } from '../useShiftClock.js';
import { centralInput, formatCentral } from '../volunteerDates.js';
import StatusBadge from './StatusBadge.jsx';
import { CancellationReason, ShiftTime, VolunteerConfirmation, VolunteerList } from './VolunteerShared.jsx';
import './AdminDashboard.css';

const paths = {
    Applications: '/staff/volunteer-applications', Opportunities: '/staff/volunteer-opportunities',
    Assignments: '/staff/volunteer-assignments'
};
const statuses = {
    Applications: ['Pending', 'Approved', 'Rejected', 'Withdrawn', 'Revoked'],
    Opportunities: ['Draft', 'Published', 'Closed', 'Cancelled'],
    Assignments: ['Scheduled', 'Completed', 'Cancelled']
};

export default function AdminVolunteers({ user, onNavigate, onLogout }) {
    const [section, setSection] = useState('Applications');
    const save = useAction();
    const [selection, setSelection] = useState(null);
    function choose(action) {
        save.setError('');
        setSelection(action);
    }
    function navigateSection(next) {
        save.setError('');
        setSection(next);
    }

    return <div className="admin-page volunteer-admin">
        <aside className="admin-sidebar">
            <div className="admin-brand"><h2>Animal Shelter</h2><p>Management System</p></div>
            <nav className="admin-menu" aria-label="Internal navigation">
                <button className="admin-menu-item" onClick={() => onNavigate('admin-dashboard')}>Dashboard</button>
                <button className="admin-menu-item active" aria-current="page">Volunteer Management</button>
                <button className="admin-menu-item" onClick={() => onNavigate('admin-staff-schedule')}>Staff Schedule</button>
                <button className="admin-menu-item" onClick={() => onNavigate('account')}>My Account</button>
            </nav>
            <button className="admin-logout" disabled={save.pending} onClick={onLogout}>Log Out</button>
        </aside>
        <main className="admin-main volunteer-content">
            <header className="admin-header">
                <div><h1>Volunteer Management</h1><p>Review enrollment, publish shifts, and assign volunteers.</p></div>
                <span className="admin-role">{user.role}</span>
            </header>
            <nav className="volunteer-sections" aria-label="Volunteer management sections">
                {Object.keys(paths).map((name) => <button type="button" key={name} aria-pressed={name === section}
                    disabled={save.pending} onClick={() => navigateSection(name)}>{name}</button>)}
            </nav>
            <ManagementSection key={section} section={section} save={save} choose={choose} confirming={Boolean(selection)} />
            <VolunteerConfirmation selection={selection} save={save} onDismiss={() => choose(null)} />
        </main>
    </div>;
}

function ManagementSection({ section, save, choose, confirming }) {
    const [filter, setFilter] = useState('');
    const [editing, setEditing] = useState(null);
    const [optionRevision, setOptionRevision] = useState(0);
    const now = useShiftClock(section === 'Assignments');
    const path = paths[section];
    const query = filter ? `${path}?status=${filter}` : path;
    return <>
        <h2>{section}</h2>
        <label className="volunteer-filter">Status
            <select value={filter} disabled={save.pending} onChange={(event) => {
                setFilter(event.target.value);
                setEditing(null);
                save.setError('');
            }}>
                <option value="">All statuses</option>
                {statuses[section].map((status) => <option key={status}>{status}</option>)}
            </select>
        </label>
        <VolunteerList key={query} path={query} empty={`No ${section.toLowerCase()} found.`} label={section}>
            {({ items, loading, reload, setPage }) => {
                const busy = loading || save.pending;
                function confirm(item, action, label, reason, message) {
                    choose({ label, reason, message, path: `${path}/${item.id}/${action}`, onChanged: () => {
                        if (editing?.id === item.id) setEditing(null);
                        if (section === 'Assignments') setOptionRevision((revision) => revision + 1);
                        reload();
                    } });
                }
                return <>
                    {section === 'Opportunities' && <OpportunityEditor key={editing?.id ?? 'new'} item={editing}
                        save={save} busy={busy} onEditingDone={() => { setEditing(null); reload(); }} />}
                    {section === 'Assignments' && <AssignmentForm key={optionRevision} save={save} busy={busy} onAssigned={() => {
                        setPage(1);
                        reload();
                    }} />}
                    {!confirming && save.error && <p role="alert">{save.error}</p>}
                    {save.pending && !confirming && <p role="status">Saving…</p>}
                    <div className="volunteer-grid">{items.map((item) => {
                        const props = { item, busy, confirm };
                        if (section === 'Applications') return <ReviewCard key={item.id} {...props} />;
                        if (section === 'Opportunities') return <OpportunityCard key={item.id} {...props} onEdit={() => {
                            save.setError('');
                            setEditing(item);
                        }} />;
                        return <AssignmentCard key={item.id} {...props} now={now} />;
                    })}</div>
                </>;
            }}
        </VolunteerList>
    </>;
}

function ReviewCard({ item, busy, confirm }) {
    return <article className="volunteer-card">
        <div className="volunteer-card-heading"><h3>{item.applicantName}</h3><StatusBadge status={item.status} /></div>
        <p>{item.applicantEmail} · {item.phone}</p>
        <p>Submitted <time dateTime={item.submittedAt}>{formatCentral(item.submittedAt)}</time></p>
        <details>
            <summary>Application #{item.id}</summary>
            <dl>
                <dt>Availability</dt><dd>{item.availability}</dd>
                <dt>Areas of interest</dt><dd>{item.interests}</dd>
                {item.experience && <><dt>Previous experience</dt><dd>{item.experience}</dd></>}
                <dt>Reason for volunteering</dt><dd>{item.reason}</dd>
                {item.additionalInformation && <><dt>Additional information</dt><dd>{item.additionalInformation}</dd></>}
                <dt>Policies agreed</dt><dd><time dateTime={item.policyAgreedAt}>{formatCentral(item.policyAgreedAt)}</time></dd>
                {item.rejectionReason && <><dt>Rejection reason</dt><dd>{item.rejectionReason}</dd></>}
                {item.revocationReason && <><dt>Revocation reason</dt><dd>{item.revocationReason}</dd></>}
            </dl>
        </details>
        <div className="volunteer-actions">
            {item.status === 'Pending' && <>
                <button type="button" disabled={busy} onClick={() =>
                    confirm(item, 'approve', 'Approve', null, `Approve ${item.applicantName} to volunteer?`)}>Approve</button>
                <button type="button" disabled={busy} onClick={() =>
                    confirm(item, 'reject', 'Reject', 'Rejection reason', `Reject the application from ${item.applicantName}?`)}>Reject</button>
            </>}
            {item.status === 'Approved' && <button type="button" disabled={busy} onClick={() => confirm(item,
                'revoke', 'Revoke Enrollment', 'Revocation reason',
                `Revoke enrollment for ${item.applicantName} and cancel their future assignments?`)}>Revoke Enrollment</button>}
        </div>
    </article>;
}

function OpportunityCard({ item, busy, confirm, onEdit }) {
    return <article className="volunteer-card">
        <div className="volunteer-card-heading"><h3>{item.title}</h3><StatusBadge status={item.status} /></div>
        <ShiftTime shift={item} />
        <p>{item.location} · {item._count.assignments} of {item.capacity} places reserved</p>
        <p>{item.description}</p>
        <CancellationReason item={item} />
        <div className="volunteer-actions">
            {item.status !== 'Cancelled' && <button type="button" disabled={busy} onClick={onEdit}>Edit Opportunity</button>}
            {item.status === 'Draft' && <button type="button" disabled={busy} onClick={() =>
                confirm(item, 'publish', 'Publish', null, `Publish ${item.title}?`)}>Publish</button>}
            {item.status === 'Published' && <button type="button" disabled={busy} onClick={() => confirm(item,
                'close', 'Close Opportunity', null, `Close ${item.title} to new assignments?`)}>Close Opportunity</button>}
            {item.status !== 'Cancelled' && <button type="button" disabled={busy} onClick={() => confirm(item,
                'cancel', 'Cancel Opportunity', 'Cancellation reason',
                `Cancel ${item.title} and its future assignments?`)}>Cancel Opportunity</button>}
        </div>
    </article>;
}

function OpportunityEditor({ item, save, busy, onEditingDone }) {
    const initial = {
        title: item?.title ?? '', location: item?.location ?? '', description: item?.description ?? '',
        duties: item?.duties ?? '', startsAtLocal: centralInput(item?.startsAt), endsAtLocal: centralInput(item?.endsAt),
        capacity: item?.capacity ?? '', specialInstructions: item?.specialInstructions ?? null
    };
    function submit(event) {
        event.preventDefault();
        const form = event.currentTarget;
        const values = Object.fromEntries(new FormData(form));
        values.capacity = Number(values.capacity);
        values.specialInstructions = values.specialInstructions.trim() || null;
        const changes = item ? Object.fromEntries(Object.entries(values).filter(([field, value]) => initial[field] !== value)) : values;
        save.run(async () => {
            if (Object.keys(changes).length) await accountApi.saveVolunteerOpportunity(changes, item?.id);
            form.reset();
            onEditingDone();
        });
    }
    return <form className="volunteer-card volunteer-form" onSubmit={submit} aria-busy={save.pending}>
        <h3>{item ? `Edit ${item.title}` : 'Create Opportunity'}</h3>
        <fieldset disabled={busy}>
            <label>Title<input name="title" defaultValue={initial.title} required maxLength={120} /></label>
            <label>Location<input name="location" defaultValue={initial.location} required maxLength={200} /></label>
            <label>Description<textarea name="description" defaultValue={initial.description} required maxLength={4000} /></label>
            <label>Duties<textarea name="duties" defaultValue={initial.duties} required maxLength={4000} /></label>
            <div className="volunteer-columns">
                <label>Shift start (Central Time)<input type="datetime-local" name="startsAtLocal"
                    defaultValue={initial.startsAtLocal} step={initial.startsAtLocal.length > 16 ? '0.001' : '60'} required /></label>
                <label>Shift end (Central Time)<input type="datetime-local" name="endsAtLocal"
                    defaultValue={initial.endsAtLocal} step={initial.endsAtLocal.length > 16 ? '0.001' : '60'} required /></label>
            </div>
            <p>For overnight shifts, enter the following date for the end.</p>
            <label>Capacity<input type="number" name="capacity" defaultValue={initial.capacity} min={1} max={2147483647} required /></label>
            <label>Special instructions <span>(optional)</span>
                <textarea name="specialInstructions" defaultValue={initial.specialInstructions ?? ''} maxLength={4000} /></label>
            <div className="volunteer-actions">
                <button type="submit">{item ? 'Save Opportunity' : 'Create Draft'}</button>
                {item && <button type="button" onClick={onEditingDone}>Discard Changes</button>}
            </div>
        </fieldset>
    </form>;
}

const readOptions = (path, cancelled) => readAllPages(path, cancelled, accountApi.readVolunteerData);

function AssignmentForm({ save, busy, onAssigned }) {
    const approved = useAnimalData(`${paths.Applications}?eligible=true`, readOptions);
    const published = useAnimalData(`${paths.Opportunities}?status=Published&upcoming=true`, readOptions);
    const shifts = published.data?.filter((item) => item._count.assignments < item.capacity) ?? [];
    function submit(event) {
        event.preventDefault();
        const form = event.currentTarget;
        const values = new FormData(form);
        save.run(async () => {
            await accountApi.volunteerAction(paths.Assignments, {
                userId: Number(values.get('userId')), opportunityId: Number(values.get('opportunityId'))
            });
            form.reset();
            published.reload();
            onAssigned();
        });
    }
    return <form className="volunteer-card volunteer-form" onSubmit={submit} aria-busy={save.pending}>
        <h3>Assign a Volunteer</h3>
        {[approved, published].map((query, index) => query.error && <p role="alert" key={index}>
            {query.error} <button type="button" onClick={query.reload}>Retry {index === 0 ? 'volunteers' : 'opportunities'}</button>
        </p>)}
        {(approved.loading || published.loading) && <p role="status">Loading assignment options…</p>}
        <fieldset disabled={busy || approved.loading || published.loading || Boolean(approved.error || published.error)}>
            <label>Approved volunteer<select name="userId" required defaultValue="">
                <option value="">{approved.data?.length ? 'Choose volunteer' : 'No eligible volunteers'}</option>
                {approved.data?.map((item) => <option key={item.userId} value={item.userId}>
                    {item.applicantName} ({item.applicantEmail})
                </option>)}
            </select></label>
            <label>Published shift<select name="opportunityId" required defaultValue="">
                <option value="">{shifts.length ? 'Choose shift' : 'No shifts with available places'}</option>
                {shifts.map((item) => <option key={item.id} value={item.id}>{item.title} · {formatCentral(item.startsAt)}</option>)}
            </select></label>
            <button type="submit" disabled={!approved.data?.length || !shifts.length}>Schedule Assignment</button>
        </fieldset>
    </form>;
}

function AssignmentCard({ item, busy, confirm, now }) {
    const canComplete = Date.parse(item.opportunity.endsAt) <= now;
    return <article className="volunteer-card">
        <div className="volunteer-card-heading"><h3>{item.opportunity.title}</h3><StatusBadge status={item.status} /></div>
        <p>{item.application.applicantName} · {item.opportunity.location}</p>
        <ShiftTime shift={item.opportunity} />
        <CancellationReason item={item} />
        {item.status === 'Scheduled' && <div className="volunteer-actions">
            {canComplete && <button type="button" disabled={busy} onClick={() => confirm(item,
                'complete', 'Complete Assignment', null, `Mark the ${item.opportunity.title} assignment as completed?`)}>Complete Assignment</button>}
            <button type="button" disabled={busy} onClick={() => confirm(item,
                'cancel', 'Cancel Assignment', 'Cancellation reason',
                `Cancel the ${item.opportunity.title} assignment for ${item.application.applicantName}?`)}>Cancel Assignment</button>
        </div>}
    </article>;
}
