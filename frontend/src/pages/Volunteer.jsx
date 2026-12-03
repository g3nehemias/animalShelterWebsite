import { useState } from 'react';
import { accountApi } from '../accountApi.js';
import { useAction } from '../useAction.js';
import { useShiftClock } from '../useShiftClock.js';
import { formatCentral } from '../volunteerDates.js';
import AdopterNavigation from './AdopterNavigation.jsx';
import StatusBadge from './StatusBadge.jsx';
import { CancellationReason, ShiftTime, VolunteerConfirmation, VolunteerList } from './VolunteerShared.jsx';

const applicationPath = '/me/volunteer-applications';
const schedulePath = '/me/volunteer-assignments';

export default function Volunteer({ page, user, onNavigate }) {
    return <div className="volunteer-page">
        <AdopterNavigation user={user} currentPage={page} onNavigate={onNavigate} />
        <main className="volunteer-content">
            {page === 'volunteer' && <PublicOpportunities user={user} onNavigate={onNavigate} />}
            {page === 'volunteer-application' && <ApplicationHistory user={user} />}
            {page === 'volunteer-schedule' && <VolunteerSchedule />}
        </main>
    </div>;
}

function PublicOpportunities({ user, onNavigate }) {
    return <>
        <header className="volunteer-header">
            <h1>Volunteer</h1>
            <p>Explore upcoming shifts with space available. The shelter assigns approved volunteers to shifts.</p>
            {(!user || user.role === 'Adopter') && <button type="button" onClick={() => onNavigate('volunteer-application')}>
                {user ? 'Volunteer Application' : 'Sign In to Apply'}
            </button>}
        </header>
        <h2>Upcoming Opportunities</h2>
        <VolunteerList path="/volunteer-opportunities" empty="There are no open shifts right now." label="Opportunities">
            {({ items }) => <div className="volunteer-grid">{items.map((shift) => <article className="volunteer-card" key={shift.id}>
                <h3>{shift.title}</h3>
                <ShiftTime shift={shift} />
                <p><strong>Location</strong> {shift.location}</p>
                <p>{shift.description}</p>
                <p><strong>Duties</strong> {shift.duties}</p>
                {shift.specialInstructions && <p><strong>Special instructions</strong> {shift.specialInstructions}</p>}
                <p><strong>{shift.remainingCapacity}</strong> {shift.remainingCapacity === 1 ? 'place' : 'places'} available</p>
            </article>)}</div>}
        </VolunteerList>
    </>;
}

function ApplicationHistory({ user }) {
    const save = useAction();
    const [selection, setSelection] = useState(null);
    const [notice, setNotice] = useState('');
    function choose(action) {
        save.setError('');
        setSelection(action);
    }
    return <>
        <header className="volunteer-header"><h1>Volunteer Application</h1></header>
        {notice && <p role="status">{notice}</p>}
        <VolunteerList path={applicationPath} empty="You have no volunteer applications yet." label="Application history">
            {({ data, items, loading, error, reload, page }) => <>
                {!loading && !error && data?.eligibility.reapplyAt && <div className="volunteer-card">
                    <p role="status">You can reapply 30 days after your most recent revocation, on or after{' '}
                        <time dateTime={data.eligibility.reapplyAt}>{formatCentral(data.eligibility.reapplyAt)}</time>.
                    </p>
                    <button type="button" onClick={reload}>Refresh Eligibility</button>
                </div>}
                {page === 1 && !loading && !error && data?.eligibility.canApply &&
                    <ApplicationForm user={user} save={save} noticeError={!selection} onEligibilityChanged={reload} onSubmitted={() => {
                        setNotice('Volunteer application submitted.');
                        reload();
                    }} />}
                <h2>Application History</h2>
                <div className="volunteer-grid">{items.map((item) => <article className="volunteer-card" key={item.id}>
                    <div className="volunteer-card-heading"><h3>Application #{item.id}</h3><StatusBadge status={item.status} /></div>
                    <p>Submitted <time dateTime={item.submittedAt}>{formatCentral(item.submittedAt)}</time></p>
                    {item.rejectionReason && <p><strong>Rejection reason</strong> {item.rejectionReason}</p>}
                    {item.revocationReason && <p><strong>Revocation reason</strong> {item.revocationReason}</p>}
                    {item.status === 'Pending' && <button type="button" disabled={loading || save.pending} onClick={() => choose({
                        label: 'Withdraw Application', message: 'You can submit a new application after withdrawing.',
                        path: `${applicationPath}/${item.id}/withdraw`,
                        onChanged: () => { setNotice('Volunteer application withdrawn.'); reload(); }
                    })}>Withdraw Application</button>}
                </article>)}</div>
            </>}
        </VolunteerList>
        <VolunteerConfirmation selection={selection} save={save} onDismiss={() => choose(null)} />
    </>;
}

function ApplicationForm({ user, save, noticeError, onEligibilityChanged, onSubmitted }) {
    function submit(event) {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const values = Object.fromEntries(fields);
        for (const field of ['experience', 'additionalInformation']) {
            if (!values[field].trim()) delete values[field];
        }
        values.policyAgreed = fields.has('policyAgreed');
        save.run(async () => {
            try {
                await accountApi.volunteerAction(applicationPath, values);
            } catch (error) {
                if (error.code === 'VOLUNTEER_REAPPLICATION_WAIT') onEligibilityChanged();
                throw error;
            }
            onSubmitted();
        });
    }
    return <form className="volunteer-card volunteer-form" onSubmit={submit} aria-busy={save.pending}>
        <h2>Apply to Volunteer</h2>
        <fieldset disabled={save.pending}>
            <label>Full name<input readOnly value={user.fullName ?? `${user.firstName} ${user.lastName}`} /></label>
            <label>Email<input readOnly value={user.email} /></label>
            <label>Phone number<input type="tel" name="phone" defaultValue={user.phone ?? ''} required minLength={7} maxLength={20} /></label>
            <label>Availability<textarea name="availability" required maxLength={2000} /></label>
            <label>Areas of interest<textarea name="interests" required maxLength={2000} /></label>
            <label>Previous experience <span>(optional)</span><textarea name="experience" maxLength={2000} /></label>
            <label>Reason for volunteering<textarea name="reason" required maxLength={2000} /></label>
            <label>Additional information <span>(optional)</span><textarea name="additionalInformation" maxLength={2000} /></label>
            <label className="volunteer-checkbox"><input type="checkbox" name="policyAgreed" required />
                I agree to follow shelter volunteer policies and staff instructions.
            </label>
            <button type="submit">Submit Volunteer Application</button>
        </fieldset>
        {noticeError && save.error && <p role="alert">{save.error}</p>}
        {save.pending && <p role="status">Submitting…</p>}
    </form>;
}

function VolunteerSchedule() {
    const save = useAction();
    const now = useShiftClock();
    const [selection, setSelection] = useState(null);
    const [filter, setFilter] = useState('');
    const path = filter ? `${schedulePath}?status=${filter}` : schedulePath;
    function choose(action) {
        save.setError('');
        setSelection(action);
    }
    return <>
        <header className="volunteer-header"><h1>My Volunteer Schedule</h1><p>Shift times are shown in Central Time.</p></header>
        <label className="volunteer-filter">Assignment status
            <select value={filter} onChange={(event) => setFilter(event.target.value)} disabled={save.pending}>
                <option value="">All assignments</option>
                {['Scheduled', 'Completed', 'Cancelled'].map((status) => <option key={status}>{status}</option>)}
            </select>
        </label>
        <VolunteerList key={path} path={path} empty="No volunteer assignments found." label="Schedule">
            {({ items, loading, reload }) => <div className="volunteer-grid">{items.map((item) => <article className="volunteer-card" key={item.id}>
                <div className="volunteer-card-heading"><h2>{item.opportunity.title}</h2><StatusBadge status={item.status} /></div>
                <ShiftTime shift={item.opportunity} />
                <p><strong>Location</strong> {item.opportunity.location}</p>
                {item.opportunity.specialInstructions && <p><strong>Special instructions</strong> {item.opportunity.specialInstructions}</p>}
                <CancellationReason item={item} />
                {item.status === 'Scheduled' && Date.parse(item.opportunity.startsAt) > now &&
                    <button type="button" disabled={loading || save.pending} onClick={() => choose({
                        label: 'Cancel Assignment', message: item.opportunity.title, reason: 'Cancellation reason',
                        path: `${schedulePath}/${item.id}/cancel`, onChanged: reload
                    })}>Cancel Assignment</button>}
            </article>)}</div>}
        </VolunteerList>
        <VolunteerConfirmation selection={selection} save={save} onDismiss={() => choose(null)} />
    </>;
}
