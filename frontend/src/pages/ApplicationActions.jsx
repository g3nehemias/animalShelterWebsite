import { useState } from 'react';
import { accountApi } from '../accountApi.js';
import { useAction } from '../useAction.js';
import ActionConfirmation from './ActionConfirmation.jsx';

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
    const actions = reviewActions[application.applicationStatus] ?? [];
    const available = staff ? actions : actions.filter((name) => name === 'cancel');
    const selected = actionsByName[action];

    function dismiss() {
        setAction(null);
        save.setError('');
    }

    function confirm(reason) {
        save.run(async () => {
            await accountApi.changeApplication(staff ? '/staff/applications' : '/me/applications', application.id,
                action, selected.reason ? { reason } : undefined);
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
            <ActionConfirmation selection={selected && {
                ...selected, message: `${application.animal.name} · Application #${application.id}. ${selected.message}`
            }} pending={save.pending} error={save.error} onDismiss={dismiss} onConfirm={confirm} />
        </div>
    );
}
