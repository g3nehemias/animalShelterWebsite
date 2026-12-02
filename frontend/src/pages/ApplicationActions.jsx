import { useEffect, useId, useRef, useState } from 'react';
import { accountApi } from '../accountApi.js';
import { useAction } from '../useAction.js';
import './ApplicationActions.css';

const reviewActions = {
    Pending: ['approve', 'reject', 'cancel'],
    Approved: ['complete', 'cancel']
};

const actionsByName = {
    approve: { label: 'Approve', message: 'Approving this application reserves the animal.' },
    reject: { label: 'Reject', message: 'Rejecting this application closes it.', reason: 'Rejection reason' },
    cancel: { label: 'Cancel Application', message: 'Cancelling closes this application and releases any reservation it holds.', reason: 'Cancellation reason' },
    complete: { label: 'Complete Adoption', message: 'Completing this application marks the animal as adopted and closes competing applications.' }
};

export default function ApplicationActions({ application, staff = false, onChanged }) {
    const save = useAction();
    const [action, setAction] = useState(null);
    const dialog = useRef(null);
    const title = useId();
    const description = useId();
    const actions = reviewActions[application.applicationStatus] ?? [];
    const available = staff ? actions : actions.filter((name) => name === 'cancel');
    const selected = actionsByName[action];

    useEffect(() => {
        if (selected && dialog.current && !dialog.current.open) dialog.current.showModal();
    }, [selected]);

    function dismiss() {
        dialog.current?.close();
        setAction(null);
        save.setError('');
    }

    function submit(event) {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        save.run(async () => {
            await accountApi.changeApplication(staff ? '/staff/applications' : '/me/applications', application.id,
                action, selected.reason ? { reason: fields.get('reason') } : undefined);
            dismiss();
            onChanged();
        });
    }

    if (!available.length) return null;
    return (
        <div className="application-review-actions">
            {available.map((name) => (
                <button type="button" key={name} disabled={save.pending} onClick={() => setAction(name)}>
                    {actionsByName[name].label}
                </button>
            ))}
            <dialog ref={dialog} className="application-confirmation" aria-labelledby={title} aria-describedby={description}
                onCancel={(event) => {
                    event.preventDefault();
                    if (!save.pending) dismiss();
                }}>
                {selected && (
                    <form onSubmit={submit} aria-busy={save.pending}>
                        <h2 id={title}>{selected.label}</h2>
                        <p id={description}>{application.animal.name} · Application #{application.id}. {selected.message}</p>
                        {selected.reason && <label>{selected.reason}
                            <textarea name="reason" required maxLength={500} rows={3} readOnly={save.pending} />
                        </label>}
                        {save.error && <p role="alert">{save.error}</p>}
                        {save.pending && <p role="status">Saving…</p>}
                        <div className="application-confirmation-actions">
                            <button className="application-confirmation-cancel" disabled={save.pending} type="button" onClick={dismiss}>Cancel</button>
                            <button disabled={save.pending} type="submit">Confirm {selected.label}</button>
                        </div>
                    </form>
                )}
            </dialog>
        </div>
    );
}
