import { useId, useState } from 'react';
import { accountApi } from '../accountApi.js';
import { useAnimalData } from '../animalData.js';
import { summaryFields, summaryPatch, summaryStatuses } from '../medicalData.js';
import { useAction } from '../useAction.js';
import HealthSummary from './HealthSummary.jsx';

export default function AdminHealthSummary({ animal }) {
    const fieldId = useId();
    const current = useAnimalData(`/staff/animals/${animal.id}/health-summary`);
    const [draft, setDraft] = useState(null);
    const [message, setMessage] = useState('');
    const [conflict, setConflict] = useState(false);
    const save = useAction();
    const summary = current.loading || current.error ? null : current.data?.summary;
    const patch = draft && summary && summaryPatch(draft.values, draft.base);

    function edit() {
        setMessage('');
        setConflict(false);
        save.setError('');
        setDraft({ base: current.data, values: { ...summary } });
    }

    function change(event) {
        const { name, value } = event.target;
        save.setError('');
        setDraft((previous) => ({ ...previous, values: { ...previous.values, [name]: value } }));
    }

    function submit(event) {
        event.preventDefault();
        if (!patch || animal.archivedAt) return;
        save.run(async () => {
            try {
                await accountApi.updateHealthSummary(animal.id, patch);
            } catch (error) {
                if (error.code !== 'HEALTH_SUMMARY_STALE') throw error;
                setConflict(true);
                setDraft(null);
                current.reload();
                return;
            }
            setDraft(null);
            setMessage('Public health summary saved.');
            current.reload();
        });
    }

    return (
        <section className="profile-content-card">
            <div className="profile-section-heading">
                <div>
                    <h2>Public Health Summary</h2>
                    <p>These fields appear on the public profile when the animal is visible.</p>
                </div>
                {summary && !draft && !animal.archivedAt && <button type="button" onClick={edit}>Edit Health Summary</button>}
            </div>
            {animal.archivedAt && <p>Archived animals have read-only health summaries.</p>}
            {message && <p role="status">{message}</p>}
            {conflict && <p role="alert">The summary changed while you were editing. Your changes were discarded.
                Review the latest summary before editing again.</p>}
            {current.loading && <p role="status">Loading health summary…</p>}
            {current.error && <p role="alert">{current.error} <button type="button" onClick={current.reload}>Retry</button></p>}
            {summary && !draft && <HealthSummary summary={summary} />}
            {summary && draft && !animal.archivedAt && <form className="medical-form" onSubmit={submit}>
                <fieldset disabled={save.pending}>
                    {Object.entries(summaryFields).map(([field, label]) => {
                        const statuses = Object.hasOwn(summaryStatuses, field) ? summaryStatuses[field] : null;
                        return <div className={statuses ? 'medical-field' : 'medical-field medical-text-field'} key={field}>
                            <label htmlFor={fieldId + field}>{label}</label>
                            {statuses
                                ? <select id={fieldId + field} name={field} value={draft.values[field]} onChange={change}>
                                    {Object.entries(statuses).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                                </select>
                                : <textarea id={fieldId + field} name={field} value={draft.values[field] ?? ''} onChange={change} maxLength={2000} />}
                        </div>;
                    })}
                </fieldset>
                {save.error && <p role="alert">{save.error}</p>}
                <div className="medical-form-actions">
                    <button type="button" disabled={save.pending} onClick={() => setDraft(null)}>Cancel</button>
                    <button type="submit" disabled={!patch || save.pending}>{save.pending ? 'Saving…' : 'Save Health Summary'}</button>
                </div>
            </form>}
        </section>
    );
}
