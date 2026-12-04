import { summaryFields, summaryValue } from '../medicalData.js';
import './AdminMedicalRecords.css';

export default function HealthSummary({ summary }) {
    return (
        <dl className="health-summary">
            {Object.entries(summaryFields).map(([field, label]) => (
                <div key={field}>
                    <dt>{label}</dt>
                    <dd>{summaryValue(field, summary[field])}</dd>
                </div>
            ))}
        </dl>
    );
}
