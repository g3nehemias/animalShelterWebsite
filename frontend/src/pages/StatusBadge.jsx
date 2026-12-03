import './StatusBadge.css';

const tones = {
    Available: 'green', Approved: 'green', Adopted: 'green', Scheduled: 'green', Completed: 'green', Published: 'green',
    Pending: 'amber', Reserved: 'amber',
    Rejected: 'red', Cancelled: 'red', Revoked: 'red'
};

export default function StatusBadge({ status, label = status }) {
    return <span className="status-badge" data-tone={tones[status] ?? 'neutral'}>{label}</span>;
}
