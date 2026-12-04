import { useId, useState } from 'react';
import { accountApi } from '../accountApi.js';
import { calendarDate } from '../adoptionDates.js';
import { animalQuery, readAllPages, useAnimalData, useAnimalReferences } from '../animalData.js';
import { clinicalFields, clinicalPayload, clinicalValidation, medicalRecordsPath, recordTypes, shelterDate } from '../medicalData.js';
import { useAction } from '../useAction.js';
import AnimalPagination from './AnimalPagination.jsx';
import './AdminMedicalRecords.css';

const emptyFilters = { q: '', recordType: '', veterinarianId: '', from: '', to: '' };

function RecordTypes() {
    return recordTypes.map((type) => <option key={type}>{type}</option>);
}

function MedicalRecordForm({ animal, onSaved, save }) {
    const fieldId = useId();
    const [form, setForm] = useState({ animalId: '', veterinarianId: '', recordType: 'Checkup', examinationDate: '', nextDueDate: '' });
    const [validation, setValidation] = useState('');
    const today = shelterDate();
    const animals = useAnimalReferences(!animal);
    const vets = useAnimalData('/staff/medical-records/veterinarians', readAllPages);
    const selectedVet = !vets.loading && !vets.error && vets.data?.some(({ id }) => String(id) === form.veterinarianId);
    const canSave = selectedVet && (animal ? !animal.archivedAt : animals.canSelectAnimal(form.animalId));

    function change(event) {
        const { name, value } = event.target;
        setForm((previous) => ({ ...previous, [name]: value }));
        setValidation('');
        save.setError('');
    }

    function submit(event) {
        event.preventDefault();
        if (!canSave) return;
        const payload = clinicalPayload(form);
        const issue = clinicalValidation(payload, shelterDate());
        setValidation(issue);
        if (issue) return;
        save.run(async () => {
            try {
                await accountApi.createMedicalRecord(animal?.id ?? Number(form.animalId), payload);
            } catch (error) {
                if (error.code === 'VETERINARIAN_INELIGIBLE') {
                    setForm((previous) => ({ ...previous, veterinarianId: '' }));
                    vets.reload();
                }
                if (error.code === 'ANIMAL_ARCHIVED' && !animal) animals.reload();
                throw error;
            }
            onSaved();
        });
    }

    return (
        <form className="medical-form" onSubmit={submit}>
            <h3>Add Medical Record</h3>
            {animals.loading && <p role="status">Loading animal references…</p>}
            {animals.error && <p role="alert">{animals.error} <button type="button" onClick={animals.reload}>Retry animals</button></p>}
            {!animal && !animals.loading && !animals.error && !animals.activeAnimals.length && <p>No active animals are available.</p>}
            {vets.loading && <p role="status">Loading eligible veterinarians…</p>}
            {vets.error && <p role="alert">{vets.error} <button type="button" onClick={vets.reload}>Retry veterinarians</button></p>}
            {!vets.loading && !vets.error && vets.data?.length === 0 && <p role="status">
                No eligible veterinarians are available. An Administrator can qualify an active employee in User Management.
            </p>}
            <fieldset disabled={save.pending}>
                {!animal && <div className="medical-field">
                    <label htmlFor={fieldId + '-animal'}>Animal</label>
                    <select id={fieldId + '-animal'} name="animalId" value={form.animalId} onChange={change}
                        disabled={animals.loading || Boolean(animals.error)} required>
                        <option value="">Select an animal</option>
                        {animals.activeAnimals.map(({ id, name, species }) => <option key={id} value={id}>{name} - {species}</option>)}
                    </select>
                </div>}
                <div className="medical-field">
                    <label htmlFor={fieldId + '-vet'}>Veterinarian</label>
                    <select id={fieldId + '-vet'} name="veterinarianId" value={form.veterinarianId} onChange={change}
                        disabled={vets.loading || Boolean(vets.error) || !vets.data?.length} required>
                        <option value="">Select a veterinarian</option>
                        {vets.data?.map(({ id, fullName }) => <option key={id} value={id}>{fullName} (#{id})</option>)}
                    </select>
                </div>
                <label>Examination date (Central Time)
                    <input type="date" name="examinationDate" value={form.examinationDate} onChange={change}
                        min="0001-01-01" max={today} required />
                </label>
                <label>Next due date
                    <input type="date" name="nextDueDate" value={form.nextDueDate} onChange={change}
                        min={form.examinationDate || '0001-01-01'} max="9999-12-31" />
                </label>
                <div className="medical-field">
                    <label htmlFor={fieldId + '-type'}>Record type</label>
                    <select id={fieldId + '-type'} name="recordType" value={form.recordType} onChange={change}><RecordTypes /></select>
                </div>
                {Object.entries(clinicalFields).map(([field, label]) => (
                    <div className="medical-field medical-text-field" key={field}>
                        <label htmlFor={fieldId + field}>{label}</label>
                        <textarea id={fieldId + field} name={field} value={form[field] ?? ''} onChange={change} maxLength={2000} />
                    </div>
                ))}
            </fieldset>
            {(validation || save.error) && <p role="alert">{validation || save.error}</p>}
            <button type="submit" disabled={!canSave || save.pending}>{save.pending ? 'Saving…' : 'Save Medical Record'}</button>
        </form>
    );
}

function RecordCard({ record, scoped }) {
    const fields = {
        'Examination date': calendarDate(record.examinationDate),
        Veterinarian: record.veterinarian && `${record.veterinarian.user.fullName} (#${record.veterinarian.id})`,
        'Next due date': calendarDate(record.nextDueDate),
        ...Object.fromEntries(Object.entries(clinicalFields).map(([field, label]) => [label, record[field]]))
    };
    return (
        <article className="medical-record-card">
            <h3>{scoped ? record.recordType : record.animal.name}</h3>
            {!scoped && <span className="medical-record-type">{record.recordType}</span>}
            {record.animal.archivedAt && <p>Archived animal</p>}
            {Object.entries(fields).map(([label, value]) => <p key={label}><strong>{label}:</strong> {value || 'Not recorded'}</p>)}
        </article>
    );
}

export default function MedicalRecordsPanel({ animal, canCreate }) {
    const typeFilterId = useId();
    const [draft, setDraft] = useState(emptyFilters);
    const [query, setQuery] = useState({ page: 1 });
    const [showForm, setShowForm] = useState(false);
    const [message, setMessage] = useState('');
    const save = useAction();
    const records = useAnimalData(animalQuery(medicalRecordsPath(animal?.id), query));
    const data = records.loading ? null : records.data;

    function change(event) {
        const { name, value } = event.target;
        setDraft((previous) => ({ ...previous, [name]: value }));
    }

    function applyFilters(event) {
        event.preventDefault();
        setQuery({ ...draft, page: 1 });
    }

    return (
        <div className="medical-content">
            {canCreate && !animal?.archivedAt && <button className="medical-add-button" type="button" disabled={save.pending}
                aria-expanded={showForm} onClick={() => { setShowForm(!showForm); setMessage(''); save.setError(''); }}>
                {showForm ? 'Close Record Form' : animal ? '+ Add Record' : 'Add Medical Record'}
            </button>}
            {canCreate && !animal?.archivedAt && showForm && <MedicalRecordForm animal={animal} save={save} onSaved={() => {
                setShowForm(false);
                setMessage('Medical record saved.');
                records.reload();
            }} />}
            {message && <p role="status">{message}</p>}
            <form className="medical-tools" aria-label="Medical record filters" onSubmit={applyFilters}>
                {!animal && <label>Search by animal name
                    <input type="search" name="q" maxLength={100} value={draft.q} onChange={change} />
                </label>}
                <div className="medical-field">
                    <label htmlFor={typeFilterId}>Record type filter</label>
                    <select id={typeFilterId} name="recordType" value={draft.recordType} onChange={change}>
                        <option value="">All Record Types</option><RecordTypes />
                    </select>
                </div>
                <label>Veterinarian ID
                    <input type="number" name="veterinarianId" min={1} max={2147483647}
                        value={draft.veterinarianId} onChange={change} />
                </label>
                <label>Examined from
                    <input type="date" name="from" min="0001-01-01" max={draft.to || '9999-12-31'} value={draft.from} onChange={change} />
                </label>
                <label>Examined through
                    <input type="date" name="to" min={draft.from || '0001-01-01'} max="9999-12-31" value={draft.to} onChange={change} />
                </label>
                <button className="medical-add-button" type="submit">Apply filters</button>
                <button className="medical-add-button" type="button" onClick={() => {
                    setDraft(emptyFilters);
                    setQuery({ page: 1 });
                }}>Clear filters</button>
            </form>
            {records.loading && <p role="status">Loading medical records…</p>}
            {records.error && <p role="alert">{records.error} <button onClick={records.reload}>Retry</button></p>}
            {data?.items.length === 0 && <p className="medical-empty">
                {Object.keys(query).some((field) => field !== 'page' && query[field]?.trim())
                    ? 'No medical records match these filters.'
                    : animal ? 'No medical records have been added for this animal.' : 'No medical records have been added.'}
            </p>}
            <div className="medical-records-list">
                {data?.items.map((record) => <RecordCard key={record.id} record={record} scoped={Boolean(animal)} />)}
            </div>
            <AnimalPagination data={data} loading={records.loading} label="Medical record pages"
                onPage={(page) => setQuery((previous) => ({ ...previous, page }))} />
        </div>
    );
}
