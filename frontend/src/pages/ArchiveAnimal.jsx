import { useState } from 'react';
import { accountApi } from '../accountApi.js';
import { useAction } from '../useAction.js';

export default function ArchiveAnimal({ animal, onChanged, className, includeAnimal = false }) {
    const [confirming, setConfirming] = useState(false);
    const action = useAction();
    const archived = Boolean(animal.archivedAt);
    const label = archived ? 'Restore' : 'Archive';

    function submit(event) {
        event.preventDefault();
        const reason = new FormData(event.currentTarget).get('reason')?.trim();
        action.run(async () => {
            if (archived) await accountApi.restoreAnimal(animal.id);
            else await accountApi.archiveAnimal(animal.id, reason);
            setConfirming(false);
            onChanged();
        });
    }

    return confirming ? (
        <form className="animal-archive-confirmation" onSubmit={submit}>
            <p>{label} {animal.name}?</p>
            {!archived && <label>Archive reason <input name="reason" maxLength={500} required autoFocus /></label>}
            {action.error && <p role="alert">{action.error}</p>}
            <button type="button" disabled={action.pending} onClick={() => {
                action.setError('');
                setConfirming(false);
            }}>Cancel</button>
            <button disabled={action.pending} type="submit">{action.pending ? 'Saving…' : `Confirm ${label}`}</button>
        </form>
    ) : (
        <button className={className} type="button" onClick={() => setConfirming(true)}>{label}{includeAnimal ? ' Animal' : ''}</button>
    );
}
