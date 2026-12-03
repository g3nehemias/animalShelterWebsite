import { useEffect, useId, useRef } from 'react';
import './ApplicationActions.css';

export default function ActionConfirmation({ selection, pending, error, onDismiss, onConfirm, dismissLabel = 'Cancel' }) {
    const dialog = useRef(null);
    const title = useId();
    const description = useId();
    const open = Boolean(selection);
    useEffect(() => {
        if (open && !dialog.current.open) dialog.current.showModal();
        if (!open && dialog.current.open) dialog.current.close();
    }, [open]);

    function submit(event) {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        onConfirm(selection.reason ? fields.get('reason') : undefined);
    }

    return <dialog ref={dialog} className="application-confirmation" aria-labelledby={title} aria-describedby={description}
        onCancel={(event) => {
            event.preventDefault();
            if (!pending) onDismiss();
        }}>
        {selection && <form onSubmit={submit} aria-busy={pending}>
            <h2 id={title}>{selection.label}</h2>
            <p id={description}>{selection.message}</p>
            {selection.reason && <label>{selection.reason}
                <textarea name="reason" required maxLength={500} rows={3} readOnly={pending} />
            </label>}
            {error && <p role="alert">{error}</p>}
            {pending && <p role="status">Saving…</p>}
            <div className="application-confirmation-actions">
                <button className="application-confirmation-cancel" disabled={pending} type="button" onClick={onDismiss}>{dismissLabel}</button>
                <button disabled={pending} type="submit">Confirm {selection.label}</button>
            </div>
        </form>}
    </dialog>;
}
