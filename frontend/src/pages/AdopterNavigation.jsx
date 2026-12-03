export default function AdopterNavigation({ user, onNavigate, currentPage, dashboard = false }) {
    const links = dashboard ? [['admin-dashboard', 'Dashboard']] : [
        ['home', 'Home'],
        ['animals', 'Browse Animals'],
        ['volunteer', 'Volunteer'],
        ...(user?.role === 'Adopter' ? [['applications', 'My Applications'], ['favorites', 'Favorites'],
            ['volunteer-schedule', 'My Volunteer Schedule']] : [])
    ];
    links.push(user ? ['account', 'Account'] : ['login', 'Sign In']);

    return (
        <nav className="navbar" aria-label={dashboard ? 'Account navigation' : 'Shelter navigation'}>
            <div className="navbar-brand">Animal Shelter Management System</div>
            <div className="navbar-links">
                {links.map(([page, label]) => (
                    <button key={page} type="button"
                        aria-current={page === currentPage || (page === 'volunteer' && currentPage === 'volunteer-application') ? 'page' : undefined}
                        onClick={() => onNavigate(page)}>{label}</button>
                ))}
            </div>
        </nav>
    );
}
