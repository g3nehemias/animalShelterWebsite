import { useState } from 'react';
import { accountApi } from '../accountApi.js';
import { appointmentInstant, appointmentLocalFields, formatAppointmentDate } from '../adoptionDates.js';
import { readAllPages, useAnimalData, useAnimalReferences } from '../animalData.js';
import { useAction } from '../useAction.js';
import StatusBadge from './StatusBadge.jsx';
import './AdminAppointments.css';

const path = '/staff/adoption-appointments';
const types = ['Meet and Greet', 'Adoption Interview', 'Adoption Pickup'];
const statuses = ['Draft', 'Scheduled', 'Completed', 'Cancelled'];
const actionLabels = {
    reschedule: 'Reschedule', complete: 'Complete Appointment', cancel: 'Cancel Appointment', note: 'Edit Notes'
};

function Feedback({ request, label }) {
    return <>
        {request.loading && <p role="status">Loading {label}…</p>}
        {request.error && <p role="alert">{request.error} <button type="button" onClick={request.reload}>Retry</button></p>}
    </>;
}

function EmployeeField({ employees, staffId }) {
    const assigned = employees.data?.items.some(({ id }) => id === staffId);
    return <label>Assigned employee
        <select key={Boolean(employees.data)} name="staffId" defaultValue={assigned ? staffId : ''} required disabled={!employees.data}>
            <option value="">{staffId && employees.data && !assigned ? 'Select an active employee' : 'Select employee'}</option>
            {employees.data?.items.map(({ id, user }) => (
                <option key={id} value={id}>{user.firstName} {user.lastName}</option>
            ))}
        </select>
    </label>;
}

function scheduleFields(fields, original) {
    return {
        staffId: Number(fields.get('staffId')),
        appointmentDate: appointmentInstant(fields.get('date'), fields.get('time'), original)
    };
}

function ScheduleForm({ animal, onSaved, onClose }) {
    const references = useAnimalReferences(!animal);
    const [animalId, setAnimalId] = useState(animal?.id ?? '');
    const applications = useAnimalData(animalId ? `/staff/applications?animalId=${animalId}` : null, readAllPages);
    const employees = useAnimalData(`${path}/employees`);
    const save = useAction();
    const available = (applications.data ?? []).filter((application) => {
        const status = application.animal.adoptionStatus;
        return !application.animal.archivedAt && ((application.applicationStatus === 'Pending' && status === 'Available')
            || (application.applicationStatus === 'Approved' && status === 'Reserved'));
    });

    function submit(event) {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        save.run(async () => {
            await accountApi.scheduleAdoptionAppointment({
                animalId: Number(animalId), applicationId: Number(fields.get('applicationId')),
                ...scheduleFields(fields), appointmentType: fields.get('type'), notes: fields.get('notes').trim() || null
            });
            onSaved();
        });
    }

    return <form className="appointment-form" onSubmit={submit} aria-busy={save.pending}>
        <h2>Schedule Adoption Appointment</h2>
        {!animal && <>
            <Feedback request={references} label="animals" />
            <label>Animal
                <select value={animalId} onChange={(event) => setAnimalId(event.target.value)}
                    disabled={references.loading || Boolean(references.error)} required>
                    <option value="">Select animal</option>
                    {references.activeAnimals.filter(({ adoptionStatus }) => !adoptionStatus || ['Available', 'Reserved'].includes(adoptionStatus))
                        .map(({ id, name, species }) => <option key={id} value={id}>{name} - {species}</option>)}
                </select>
            </label>
        </>}
        <Feedback request={applications} label="applications" />
        <label>Application
            <select key={animalId} name="applicationId" disabled={!available.length || applications.loading} required>
                <option value="">Select application</option>
                {available.map((application) => <option key={application.id} value={application.id}>
                    #{application.id} · {application.applicantFirstName} {application.applicantLastName}
                </option>)}
            </select>
        </label>
        {applications.data && !available.length && <p>No applications are eligible for scheduling for this animal.</p>}
        <Feedback request={employees} label="employees" />
        <EmployeeField employees={employees} />
        <label>Appointment type
            <select name="type">{types.map((type) => <option key={type}>{type}</option>)}</select>
        </label>
        <label>Date <input name="date" type="date" required /></label>
        <label>Time <input name="time" type="time" required /></label>
        <label>Notes <textarea name="notes" maxLength={2000} /></label>
        {save.error && <p role="alert">{save.error}</p>}
        <div className="appointment-form-buttons">
            <button className="appointment-secondary-button" type="button" disabled={save.pending} onClick={onClose}>Close Scheduling Form</button>
            <button type="submit" disabled={save.pending || !available.length || !employees.data}>
                {save.pending ? 'Saving…' : 'Save Appointment'}
            </button>
        </div>
    </form>;
}

function AppointmentCard({ appointment, action, actionsVisible, onEdit, onClose, onChanged }) {
    const employees = useAnimalData(action === 'reschedule' ? `${path}/employees` : null);
    const save = useAction();
    const { id, animal, application, appointmentType, appointmentDate, appointmentStatus, notes, outcome } = appointment;
    const scheduled = appointmentStatus === 'Scheduled';
    const editable = scheduled || appointmentStatus === 'Draft';
    const local = appointmentLocalFields(appointmentDate);

    function submit(event) {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        save.run(async () => {
            const body = { action };
            if (action === 'reschedule') Object.assign(body, scheduleFields(fields, appointmentDate));
            if (action === 'note') body.notes = fields.get('notes').trim() || null;
            if (action === 'cancel') body.reason = fields.get('reason');
            if (action === 'complete') body.outcome = fields.get('outcome');
            await accountApi.editAdoptionAppointment(id, body);
            onClose();
            onChanged();
        });
    }

    const controls = [
        ['reschedule', editable && !animal.archivedAt],
        ['complete', scheduled],
        ['cancel', editable],
        ['note', true]
    ];

    return <article className="appointment-card">
        <div className="appointment-info">
            <h3>{animal.name}</h3>
            <p><strong>Applicant:</strong> {application.applicantFirstName} {application.applicantLastName}</p>
            <p><strong>Application:</strong> #{appointment.applicationId}</p>
            <p><strong>Type:</strong> {appointmentType}</p>
            <p><strong>Date and time:</strong> {appointmentDate
                ? <time dateTime={appointmentDate}>{formatAppointmentDate(appointmentDate)}</time> : 'Unscheduled'}</p>
            {appointment.staff && <p><strong>Assigned employee:</strong> {appointment.staff.user.firstName} {appointment.staff.user.lastName}</p>}
            {notes && <p><strong>Notes:</strong> {notes}</p>}
            {outcome && <p><strong>{appointmentStatus === 'Cancelled' ? 'Cancellation reason' : 'Outcome'}:</strong> {outcome}</p>}
            <StatusBadge status={appointmentStatus} />
        </div>
        {(action || actionsVisible) && <div className="appointment-actions">
            {actionsVisible && controls.filter(([, visible]) => visible).map(([value]) => (
                <button type="button" key={value} disabled={save.pending} onClick={() => {
                    save.setError('');
                    onEdit(value);
                }}>{actionLabels[value]}</button>
            ))}
            {action && <form key={action} className="appointment-edit-form" onSubmit={submit} aria-busy={save.pending}>
                <h4>{actionLabels[action]}</h4>
                {action === 'reschedule' && <>
                    <Feedback request={employees} label="employees" />
                    <EmployeeField employees={employees} staffId={appointment.staffId} />
                    <div className="appointment-date-fields">
                        <label>Date <input name="date" type="date" defaultValue={local.date} required /></label>
                        <label>Time <input name="time" type="time" defaultValue={local.time} required /></label>
                    </div>
                </>}
                {action === 'note' && <label>Notes <textarea name="notes" defaultValue={notes ?? ''} maxLength={2000} /></label>}
                {action === 'cancel' && <label>Cancellation reason <textarea name="reason" required maxLength={500} /></label>}
                {action === 'complete' && <label>Outcome <textarea name="outcome" required maxLength={2000} /></label>}
                {save.error && <p role="alert">{save.error}</p>}
                <div className="appointment-form-buttons">
                    <button className="appointment-secondary-button" disabled={save.pending} type="button" onClick={onClose}>Cancel</button>
                    <button disabled={save.pending || (action === 'reschedule' && !employees.data)} type="submit">
                        {save.pending ? 'Saving…' : 'Save Changes'}
                    </button>
                </div>
            </form>}
        </div>}
    </article>;
}

export default function AdoptionAppointmentsPanel({ animal, onChanged }) {
    const [search, setSearch] = useState('');
    const [status, setStatus] = useState('');
    const [showForm, setShowForm] = useState(false);
    const [editor, setEditor] = useState(null);
    const formOpen = showForm || Boolean(editor);
    const params = new URLSearchParams();
    if (animal) params.set('animalId', animal.id);
    if (status) params.set('status', status);
    const appointments = useAnimalData(params.size ? `${path}?${params}` : path, readAllPages);
    const filtered = appointments.data?.filter(({ animal, application }) => (
        `${animal.name} ${application.applicantFirstName} ${application.applicantLastName}`.toLowerCase().includes(search.trim().toLowerCase())
    ));

    function refresh() {
        appointments.reload();
        onChanged?.();
    }

    return <section className="appointment-content">
        {!animal?.archivedAt && !formOpen && <button className="appointment-add-button" onClick={() => setShowForm(true)}>
            {animal ? '+ Add Appointment' : '+ Schedule Appointment'}
        </button>}
        {showForm && !animal?.archivedAt && <ScheduleForm animal={animal} onClose={() => setShowForm(false)} onSaved={() => {
            setShowForm(false);
            refresh();
        }} />}
        <div className="appointment-tools">
            <input type="search" aria-label="Search appointments" placeholder="Search by animal or applicant" value={search} disabled={formOpen}
                onChange={(event) => setSearch(event.target.value)} />
            <select aria-label="Appointment status" value={status} disabled={formOpen} onChange={(event) => setStatus(event.target.value)}>
                <option value="">All Statuses</option>
                {statuses.map((value) => <option key={value}>{value}</option>)}
            </select>
        </div>
        <Feedback request={appointments} label="appointments" />
        <div className="appointment-list">
            {filtered?.length === 0 && <p className="appointment-empty">No appointments found.</p>}
            {filtered?.map((appointment) => <AppointmentCard key={appointment.id} appointment={appointment}
                action={editor?.id === appointment.id ? editor.action : null} actionsVisible={!formOpen}
                onEdit={(action) => setEditor({ id: appointment.id, action })} onClose={() => setEditor(null)} onChanged={refresh} />)}
        </div>
    </section>;
}
