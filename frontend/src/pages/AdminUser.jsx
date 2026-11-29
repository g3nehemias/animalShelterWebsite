import { useEffect, useState } from 'react';
import { accountApi } from '../accountApi.js';
import { internalRoles } from '../access.js';
import { phonePattern } from '../accountFields.js';
import { useAction } from '../useAction.js';
import './AdminUsers.css';

const emptyForm = {
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    position: '',
    role: 'Staff',
    isVeterinarian: false,
    accountStatus: 'PendingActivation',
    employmentStatus: 'Active'
};

const statusLabels = { Active: 'Active', Inactive: 'Inactive', PendingActivation: 'Pending activation' };
const sessionFields = ['role', 'accountStatus', 'employmentStatus', 'isVeterinarian'];
const formFields = [
    ['firstName', 'First Name', 49],
    ['lastName', 'Last Name', 49],
    ['email', 'Email', 255, 'email'],
    ['phone', 'Phone', 20, 'tel'],
    ['position', 'Position', 100]
];

function editFields(user) {
    const { firstName, lastName, email, phone, role, accountStatus, staff } = user;
    const { position, isVeterinarian, employmentStatus } = staff;
    return { firstName, lastName, email, phone, role, accountStatus, position, isVeterinarian, employmentStatus };
}

function AdminUsers({ onNavigate, onLogout, currentUser, onSelfUpdated }) {
    const [search, setSearch] = useState('');
    const [roleFilter, setRoleFilter] = useState('All');
    const [form, setForm] = useState(null);
    const [editingUser, setEditingUser] = useState(null);
    const [page, setPage] = useState(1);
    const [reload, setReload] = useState(0);
    const [listing, setListing] = useState(null);
    const [listError, setListError] = useState('');
    const [message, setMessage] = useState('');
    const { run, pending, error, setError } = useAction();

    useEffect(() => {
        let cancelled = false;
        accountApi.listInternalUsers(page).then((data) => {
            if (!cancelled) setListing(data);
        }).catch((failure) => {
            if (!cancelled) setListError(failure.message);
        });
        return () => { cancelled = true; };
    }, [page, reload]);

    const users = listing?.items ?? [];
    const loading = !listing && !listError;
    const pageCount = listing ? Math.max(1, Math.ceil(listing.total / listing.limit)) : 1;
    const filteredUsers = users.filter((user) => {
        const query = search.trim().toLowerCase();
        return (roleFilter === 'All' || user.role === roleFilter)
            && (user.fullName.toLowerCase().includes(query) || user.email.toLowerCase().includes(query));
    });

    function loadPage(nextPage) {
        setListing(null);
        setListError('');
        setPage(nextPage);
        setReload((previous) => previous + 1);
    }

    function handleInputChange(event) {
        const { name, value, type, checked } = event.target;
        setForm((previous) => ({ ...previous, [name]: type === 'checkbox' ? checked : value }));
    }

    function handleAddClick() {
        setError('');
        setMessage('');
        setEditingUser(null);
        setForm(emptyForm);
    }

    function handleEditClick(id) {
        setMessage('');
        run(async () => {
            const { user } = await accountApi.getInternalUser(id);
            setEditingUser(user);
            setForm(editFields(user));
        });
    }

    function handleSubmit(event) {
        event.preventDefault();
        setMessage('');
        run(async () => {
            if (editingUser) {
                const before = editFields(editingUser);
                const changes = Object.fromEntries(
                    Object.entries(form)
                        .filter(([key]) => key !== 'email')
                        .map(([key, value]) => [key, typeof value === 'string' ? value.trim() : value])
                        .filter(([key, value]) => value !== before[key])
                );
                if (Object.keys(changes).length) {
                    const { user } = await accountApi.updateInternalUser(editingUser.id, changes);
                    if (user.id === currentUser.id) {
                        const after = editFields(user);
                        onSelfUpdated(user, sessionFields.some((key) => before[key] !== after[key]));
                    }
                    setMessage('Account updated.');
                    loadPage(page);
                } else {
                    setMessage('No changes to save.');
                }
            } else {
                const { firstName, lastName, email, phone, position, role, isVeterinarian } = form;
                const { delivery } = await accountApi.createInternalUser({
                    firstName: firstName.trim(), lastName: lastName.trim(), email: email.trim(),
                    phone: phone.trim(), position: position.trim(), role, isVeterinarian
                });
                setMessage(delivery === 'sent'
                    ? 'Account created and activation email sent.'
                    : 'Account created. Activation email delivery failed. You can resend it from the account.');
                const lastPage = listing ? Math.ceil((listing.total + 1) / listing.limit) : page;
                loadPage(lastPage);
            }
            setForm(null);
            setEditingUser(null);
        });
    }

    function handleResend(id) {
        setMessage('');
        run(async () => {
            const { delivery } = await accountApi.resendActivation(id);
            setMessage(delivery === 'sent' ? 'Activation email sent.' : 'Activation email delivery failed. Try again after mail service is restored.');
        });
    }

    return (
        <div className="admin-page">
            <aside className="admin-sidebar">
                <div className="admin-brand">
                    <h2>Animal Shelter</h2>
                    <p>Administration</p>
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

                    <button
                        className="admin-menu-item"
                        onClick={() => onNavigate('admin-applications')}
                    >
                        Applications
                    </button>

                    <button
                        className="admin-menu-item"
                        onClick={() => onNavigate('admin-medical-records')}
                    >
                        Medical Records
                    </button>

                    <button
                        className="admin-menu-item"
                        onClick={() => onNavigate('admin-appointments')}
                    >
                        Appointments
                    </button>

                    <button
                        className="admin-menu-item"
                        onClick={() => onNavigate('admin-inventory')}
                    >
                        Inventory
                    </button>

                    <button
                        className="admin-menu-item"
                        onClick={() => onNavigate('admin-staff-schedule')}
                    >
                        Staff Schedule
                    </button>

                    <button
                        className="admin-menu-item active"
                    >
                        User Management
                    </button>
                </nav>

                <button className="admin-logout" onClick={onLogout}>
                    Log Out
                </button>
            </aside>

            <main className="admin-main">
                <header className="admin-header">
                    <div>
                        <h1>User Management</h1>
                        <p>Welcome, {currentUser.firstName}. Manage shelter accounts and permissions.</p>
                    </div>
                    <span className="admin-role">{currentUser.role}</span>
                    <button className="users-add-button" disabled={pending || !!form} onClick={handleAddClick}>+ Add User</button>
                </header>

                {listing && (
                    <section className="users-stats">
                        <div className="users-stat-card"><h3>Total Users</h3><p>{listing.total}</p></div>
                        <div className="users-stat-card"><h3>Active on This Page</h3><p>{users.filter((user) => user.accountStatus === 'Active').length}</p></div>
                        <div className="users-stat-card"><h3>Managers on This Page</h3><p>{users.filter((user) => user.role === 'Manager').length}</p></div>
                    </section>
                )}

                {message && <p role="status">{message}</p>}
                {error && <p role="alert">{error}</p>}
                {pending && !form && <p role="status">Working…</p>}

                {form && (
                    <form className="users-form" onSubmit={handleSubmit}>
                        <h2>{editingUser ? 'Edit User' : 'Add New User'}</h2>
                        {formFields.map(([name, label, maxLength, type = 'text']) => {
                            const validatePhone = name === 'phone' && form.phone !== editingUser?.phone;
                            return (
                                <div className="users-field" key={name}>
                                    <label htmlFor={name}>{label}</label>
                                    <input id={name} name={name} type={type} value={form[name] ?? ''}
                                        readOnly={name === 'email' && !!editingUser} disabled={pending}
                                        onChange={handleInputChange} required={name !== 'phone' || validatePhone} maxLength={maxLength}
                                        pattern={validatePhone ? phonePattern : undefined} />
                                </div>
                            );
                        })}

                        <div className="users-field">
                            <label htmlFor="role">Role</label>
                            <select id="role" name="role" value={form.role} onChange={handleInputChange} disabled={pending}>
                                {internalRoles.map((role) => <option key={role}>{role}</option>)}
                            </select>
                        </div>

                        <label className="users-checkbox">
                            <input name="isVeterinarian" type="checkbox" checked={form.isVeterinarian} onChange={handleInputChange} disabled={pending} />
                            Veterinarian
                        </label>

                        {editingUser && (
                            <>
                                <div className="users-field">
                                    <label htmlFor="accountStatus">Account Status</label>
                                    <select id="accountStatus" name="accountStatus" value={form.accountStatus} onChange={handleInputChange} disabled={pending}>
                                        {Object.entries(statusLabels).map(([value, label]) => (
                                            <option key={value} value={value}
                                                disabled={value === 'Active' && editingUser.accountStatus === 'PendingActivation'}>{label}</option>
                                        ))}
                                    </select>
                                </div>

                                <div className="users-field">
                                    <label htmlFor="employmentStatus">Employment Status</label>
                                    <select id="employmentStatus" name="employmentStatus" value={form.employmentStatus} onChange={handleInputChange} disabled={pending}>
                                        <option>Active</option>
                                        <option>Inactive</option>
                                    </select>
                                </div>
                            </>
                        )}

                        <div className="users-form-actions">
                            <button type="submit" disabled={pending}>{pending ? 'Saving…' : editingUser ? 'Save Changes' : 'Add User'}</button>
                            <button type="button" disabled={pending} onClick={() => {
                                setForm(null);
                                setEditingUser(null);
                                setError('');
                            }}>Cancel</button>
                        </div>
                    </form>
                )}

                <section className="users-content">
                    <div className="users-tools">
                        <input type="search" aria-label="Search this page by name or email" placeholder="Search this page by name or email…" value={search} onChange={(event) => setSearch(event.target.value)} />
                        <select aria-label="Filter this page by role" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}>
                            <option value="All">All Roles</option>
                            {internalRoles.map((role) => <option key={role}>{role}</option>)}
                        </select>
                    </div>

                    {loading && <p role="status">Loading users…</p>}
                    {listError && <p role="alert">{listError}</p>}
                    <div className="users-list">
                        {listing && filteredUsers.length === 0 && <p className="users-empty">No users found on this page.</p>}
                        {filteredUsers.map((user) => (
                            <div className="user-card" key={user.id}>
                                <div className="user-info">
                                    <h3>{user.fullName}</h3>
                                    <p><strong>Email:</strong> {user.email}</p>
                                    <p><strong>Phone:</strong> {user.phone || 'Not provided'}</p>
                                    <p><strong>Role:</strong> {user.role}</p>
                                    <p><strong>Position:</strong> {user.staff.position}</p>
                                    <p><strong>Employment:</strong> {user.staff.employmentStatus}{user.staff.isVeterinarian && ' · Veterinarian'}</p>
                                    <span className={`user-status ${user.accountStatus === 'Active' ? 'user-active' : 'user-inactive'}`}>
                                        {statusLabels[user.accountStatus]}
                                    </span>
                                </div>
                                <div className="users-actions">
                                    <button disabled={pending || !!form} onClick={() => handleEditClick(user.id)}>Edit</button>
                                    {user.accountStatus === 'PendingActivation' && user.staff.employmentStatus === 'Active' && (
                                        <button disabled={pending || !!form} onClick={() => handleResend(user.id)}>Resend Activation</button>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>

                    <div className="users-pagination users-actions" aria-label="User list pagination">
                        <button disabled={page <= 1 || pending || !!form} onClick={() => loadPage(page - 1)}>Previous</button>
                        <span>Page {page}{listing && ` of ${pageCount}`}</span>
                        <button disabled={!listing || page >= pageCount || pending || !!form} onClick={() => loadPage(page + 1)}>Next</button>
                        <button disabled={loading || pending || !!form} onClick={() => loadPage(page)}>{listError ? 'Retry' : 'Refresh'}</button>
                    </div>
                </section>
            </main>
        </div>
    );
}

export default AdminUsers;
