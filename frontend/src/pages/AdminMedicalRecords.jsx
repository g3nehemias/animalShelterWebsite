import MedicalRecordsPanel from './MedicalRecordsPanel.jsx';

function AdminMedicalRecords({ currentUser, hasPermission }) {
    return (
        <main className="admin-main">
            <header className="admin-header">
                <div>
                    <h1>Medical Records</h1>
                    <p>Track animal health, treatments, and vaccinations.</p>
                </div>
                <span className="admin-role">{currentUser?.role}</span>
            </header>
            <MedicalRecordsPanel canCreate={hasPermission('edit-medical-records')} />
        </main>
    );
}

export default AdminMedicalRecords;
