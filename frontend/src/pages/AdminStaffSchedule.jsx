
import { useState } from 'react';
import './AdminStaffSchedule.css';

const emptyForm = {
    staffId: '',
    date: '',
    startTime: '',
    endTime: '',
    status: 'Scheduled',
    notes: ''
};

function AdminStaffSchedule({
    users,
    schedules,
    onNavigate,
    onAddShift,
    onUpdateShift,
    onDeleteShift,
    onLogout,
    currentUser,
    hasPermission
}) {
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('All');
    const [showForm, setShowForm] = useState(false);
    const [editingShift, setEditingShift] = useState(null);
    const [formData, setFormData] = useState(emptyForm);

    const canManageSchedule = hasPermission('staff-schedule');

    const activeStaff = users.filter(
        (user) =>
            user.status === 'Active' &&
            ['Staff', 'Veterinarian', 'Shelter Manager'].includes(user.role)
    );

    const filteredSchedules = schedules.filter((shift) => {
        const matchesSearch =
            shift.staffName.toLowerCase().includes(search.toLowerCase()) ||
            shift.role.toLowerCase().includes(search.toLowerCase());

        const matchesStatus =
            statusFilter === 'All' || shift.status === statusFilter;

        return matchesSearch && matchesStatus;
    });

    const totalShifts = schedules.length;
    const scheduledShifts = schedules.filter(
        (shift) => shift.status === 'Scheduled'
    ).length;
    const completedShifts = schedules.filter(
        (shift) => shift.status === 'Completed'
    ).length;

    if (!canManageSchedule) {
        return null;
    }

    function handleInputChange(event) {
        const { name, value } = event.target;

        setFormData((previousData) => ({
            ...previousData,
            [name]: value
        }));
    }

    function handleOpenAddForm() {
        setEditingShift(null);
        setFormData(emptyForm);
        setShowForm(true);
    }

    function handleEditShift(shift) {
        setEditingShift(shift);
        setFormData({
            staffId: String(shift.staffId),
            date: shift.date,
            startTime: shift.startTime,
            endTime: shift.endTime,
            status: shift.status,
            notes: shift.notes || ''
        });
        setShowForm(true);
    }

    function handleSubmit(event) {
        event.preventDefault();

        if (!canManageSchedule) return;

        if (!formData.staffId || !formData.date ||
            !formData.startTime || !formData.endTime) {
            return;
        }

        if (formData.endTime <= formData.startTime) {
            alert('The end time must be later than the start time.');
            return;
        }

        const selectedStaff = activeStaff.find(
            (user) => String(user.id) === formData.staffId
        );

        if (!selectedStaff) return;

        const shiftData = {
            ...formData,
            staffId: selectedStaff.id,
            staffName: `${selectedStaff.firstName} ${selectedStaff.lastName}`,
            role: selectedStaff.role
        };

        if (editingShift) {
            onUpdateShift(editingShift.id, shiftData);
        } else {
            onAddShift({
                ...shiftData,
                id: Date.now()
            });
        }

        setFormData(emptyForm);
        setEditingShift(null);
        setShowForm(false);
    }

    function handleDeleteShift(shiftId) {
        if (!canManageSchedule) return;

        const confirmed = window.confirm(
            'Are you sure you want to delete this shift?'
        );

        if (confirmed) {
            onDeleteShift(shiftId);
        }
    }

    function formatDate(date) {
        if (!date) return '';

        return new Date(`${date}T00:00:00`).toLocaleDateString(
            'en-US',
            {
                month: 'short',
                day: 'numeric',
                year: 'numeric'
            }
        );
    }

    function formatTime(time) {
        if (!time) return '';

        const [hours, minutes] = time.split(':');
        const date = new Date();
        date.setHours(Number(hours), Number(minutes));

        return date.toLocaleTimeString('en-US', {
            hour: 'numeric',
            minute: '2-digit'
        });
    }

    return (
        <div className="admin-page">
            <aside className="admin-sidebar">
                <div className="admin-brand">
                    <h2>Animal Shelter</h2>
                    <p>Management System</p>
                </div>

                <nav className="admin-menu">
                    <button
                        className="admin-menu-item"
                        onClick={() => onNavigate('admin-dashboard')}
                    >
                        Dashboard
                    </button>

                    <button
                        className="admin-menu-item"
                        onClick={() => onNavigate('admin-animals')}
                    >
                        Animal Management
                    </button>

                    {hasPermission('applications') && (
                        <button
                            className="admin-menu-item"
                            onClick={() => onNavigate('admin-applications')}
                        >
                            Applications
                        </button>
                    )}

                    {hasPermission('medical-records') && (
                        <button
                            className="admin-menu-item"
                            onClick={() => onNavigate('admin-medical-records')}
                        >
                            Medical Records
                        </button>
                    )}

                    {hasPermission('appointments') && (
                        <button
                            className="admin-menu-item"
                            onClick={() => onNavigate('admin-appointments')}
                        >
                            Appointments
                        </button>
                    )}

                    {hasPermission('inventory') && (
                        <button
                            className="admin-menu-item"
                            onClick={() => onNavigate('admin-inventory')}
                        >
                            Inventory
                        </button>
                    )}

                    {hasPermission('staff-schedule') && (
                        <button className="admin-menu-item active">
                            Staff Schedule
                        </button>
                    )}

                    {hasPermission('users') && (
                        <button
                            className="admin-menu-item"
                            onClick={() => onNavigate('admin-users')}
                        >
                            User Management
                        </button>
                    )}
                </nav>

                <button className="admin-logout" onClick={onLogout}>
                    Log Out
                </button>
            </aside>

            <main className="schedule-main">
                <header className="schedule-header">
                    <div>
                        <h1>Staff Schedule</h1>
                        <p>Organize and manage employee work shifts.</p>
                    </div>
                    
                    <span className="admin-role">{currentUser?.role}</span>

                        <button
                            className="schedule-add-button"
                            onClick={handleOpenAddForm}
                        >
                            + Add Shift
                        </button>
                </header>

                <section className="schedule-stats">
                    <div className="schedule-stat-card">
                        <span>Total Shifts</span>
                        <h2>{totalShifts}</h2>
                    </div>

                    <div className="schedule-stat-card">
                        <span>Scheduled Shifts</span>
                        <h2>{scheduledShifts}</h2>
                    </div>

                    <div className="schedule-stat-card">
                        <span>Completed Shifts</span>
                        <h2>{completedShifts}</h2>
                    </div>
                </section>

                {showForm && (
                    <section className="schedule-form-card">
                        <div className="schedule-form-heading">
                            <h2>
                                {editingShift ? 'Edit Shift' : 'Add New Shift'}
                            </h2>

                            <button
                                type="button"
                                onClick={() => setShowForm(false)}
                            >
                                ✕
                            </button>
                        </div>

                        <form onSubmit={handleSubmit}>
                            <div className="schedule-form-grid">
                                <div className="schedule-form-group">
                                    <label htmlFor="staffId">Staff Member</label>
                                    <select
                                        id="staffId"
                                        name="staffId"
                                        value={formData.staffId}
                                        onChange={handleInputChange}
                                        required
                                    >
                                        <option value="">Select staff member</option>

                                        {activeStaff.map((user) => (
                                            <option key={user.id} value={user.id}>
                                                {user.firstName} {user.lastName} ({user.role})
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div className="schedule-form-group">
                                    <label htmlFor="date">Shift Date</label>
                                    <input
                                        id="date"
                                        type="date"
                                        name="date"
                                        value={formData.date}
                                        onChange={handleInputChange}
                                        required
                                    />
                                </div>

                                <div className="schedule-form-group">
                                    <label htmlFor="startTime">Start Time</label>
                                    <input
                                        id="startTime"
                                        type="time"
                                        name="startTime"
                                        value={formData.startTime}
                                        onChange={handleInputChange}
                                        required
                                    />
                                </div>

                                <div className="schedule-form-group">
                                    <label htmlFor="endTime">End Time</label>
                                    <input
                                        id="endTime"
                                        type="time"
                                        name="endTime"
                                        value={formData.endTime}
                                        onChange={handleInputChange}
                                        required
                                    />
                                </div>

                                <div className="schedule-form-group">
                                    <label htmlFor="status">Shift Status</label>
                                    <select
                                        id="status"
                                        name="status"
                                        value={formData.status}
                                        onChange={handleInputChange}
                                    >
                                        <option value="Scheduled">Scheduled</option>
                                        <option value="Completed">Completed</option>
                                        <option value="Cancelled">Cancelled</option>
                                    </select>
                                </div>

                                <div className="schedule-form-group">
                                    <label htmlFor="notes">Notes</label>
                                    <input
                                        id="notes"
                                        type="text"
                                        name="notes"
                                        placeholder="Optional shift notes"
                                        value={formData.notes}
                                        onChange={handleInputChange}
                                    />
                                </div>
                            </div>

                            <div className="schedule-form-actions">
                                <button
                                    type="button"
                                    className="schedule-cancel-button"
                                    onClick={() => setShowForm(false)}
                                >
                                    Cancel
                                </button>

                                <button type="submit" className="schedule-save-button">
                                    {editingShift ? 'Save Changes' : 'Add Shift'}
                                </button>
                            </div>
                        </form>
                    </section>
                )}

                <section className="schedule-table-card">
                    <div className="schedule-table-heading">
                        <div>
                            <h2>Shift Schedule</h2>
                            <p>View and manage assigned staff shifts.</p>
                        </div>

                        <div className="schedule-filters">
                            <input
                                type="text"
                                placeholder="Search staff..."
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                            />

                            <select
                                value={statusFilter}
                                onChange={(event) => setStatusFilter(event.target.value)}
                            >
                                <option value="All">All Statuses</option>
                                <option value="Scheduled">Scheduled</option>
                                <option value="Completed">Completed</option>
                                <option value="Cancelled">Cancelled</option>
                            </select>
                        </div>
                    </div>

                    <div className="schedule-table-wrapper">
                        <table className="schedule-table">
                            <thead>
                                <tr>
                                    <th>Staff Member</th>
                                    <th>Role</th>
                                    <th>Date</th>
                                    <th>Hours</th>
                                    <th>Status</th>
                                    <th>Notes</th>
                                    <th>Actions</th>
                                </tr>
                            </thead>

                            <tbody>
                                {filteredSchedules.length > 0 ? (
                                    filteredSchedules.map((shift) => (
                                        <tr key={shift.id}>
                                            <td>{shift.staffName}</td>
                                            <td>{shift.role}</td>
                                            <td>{formatDate(shift.date)}</td>
                                            <td>
                                                {formatTime(shift.startTime)} - {formatTime(shift.endTime)}
                                            </td>
                                            <td>
                                                <span className={`schedule-status ${shift.status.toLowerCase()}`}>
                                                    {shift.status}
                                                </span>
                                            </td>
                                            <td>{shift.notes || '—'}</td>
                                            <td>
                                                <div className="schedule-actions">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleEditShift(shift)}
                                                    >
                                                        Edit
                                                    </button>

                                                    <button
                                                        type="button"
                                                        onClick={() => handleDeleteShift(shift.id)}
                                                    >
                                                        Delete
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))
                                ) : (
                                    <tr>
                                        <td colSpan="7" className="schedule-empty">
                                            No shifts found.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </section>
            </main>
        </div>
    );
}

export default AdminStaffSchedule;
