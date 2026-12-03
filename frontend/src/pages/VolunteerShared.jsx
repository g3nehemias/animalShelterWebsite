import { useState } from 'react';
import { accountApi } from '../accountApi.js';
import { useAnimalData } from '../animalData.js';
import { formatCentral } from '../volunteerDates.js';
import AnimalPagination from './AnimalPagination.jsx';
import ActionConfirmation from './ActionConfirmation.jsx';
import './Volunteer.css';

export function VolunteerList({ path, children, empty, label }) {
    const [page, setPage] = useState(1);
    const { data, loading, error, reload } = useAnimalData(
        `${path}${path.includes('?') ? '&' : '?'}page=${page}`, accountApi.readVolunteerData);
    return <>
        {loading && <p role="status">Loading {label.toLowerCase()}…</p>}
        {error && <p role="alert">{error} <button type="button" onClick={reload}>Retry</button></p>}
        {data && !data.items.length && <p>{empty}</p>}
        {children({ data, items: data?.items ?? [], loading, error, reload, page, setPage })}
        <AnimalPagination data={data} loading={loading} onPage={setPage} label={`${label} pages`} />
    </>;
}

export function ShiftTime({ shift }) {
    return <p><time dateTime={shift.startsAt}>{formatCentral(shift.startsAt)}</time>
        {' – '}<time dateTime={shift.endsAt}>{formatCentral(shift.endsAt)}</time></p>;
}

export function VolunteerConfirmation({ selection, save, onDismiss }) {
    function confirm(reason) {
        save.run(async () => {
            await accountApi.volunteerAction(selection.path, selection.reason ? { reason } : undefined);
            selection.onChanged();
            onDismiss();
        });
    }

    return <ActionConfirmation selection={selection} pending={save.pending} error={save.error}
        onDismiss={onDismiss} onConfirm={confirm} dismissLabel="Back" />;
}

export function CancellationReason({ item }) {
    return item.cancellationReason && <p><strong>Cancellation reason</strong> {item.cancellationReason}</p>;
}
