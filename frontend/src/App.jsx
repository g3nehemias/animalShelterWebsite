import { useState } from 'react';
import './App.css';
import { accountApi } from './accountApi.js';
import { hasPermission as userHasPermission, landingPage, resolvePage } from './access.js';
import { useAccountNavigation } from './accountNavigation.js';
import { useSession } from './useSession.js';
import { useAction } from './useAction.js';
import { useAnimalData } from './animalData.js';
import PasswordAccess, { AuthCard } from './pages/PasswordAccess.jsx';
import Register from './pages/Register';
import Home from './pages/Home';
import Animals from './pages/Animals';
import AnimalDetails from './pages/AnimalDetails';
import AdoptionApplication from './pages/AdoptionApplication';
import MyApplications from './pages/MyApplications';
import Account from './pages/Account';
import AdminDashboard from './pages/AdminDashboard';
import AdminAnimals from './pages/AdminAnimals';
import AdminApplications from './pages/AdminApplications';
import AdminMedicalRecords from './pages/AdminMedicalRecords';
import AdminAppointments from './pages/AdminAppointments';
import AdminInventory from './pages/AdminInventory';
import AdminUsers from './pages/AdminUser';
import AdminAnimalProfile from './pages/AdminAnimalProfile';
import AdminStaffSchedule from './pages/AdminStaffSchedule';

// The scheduling demo has its own fixture until its business API is integrated.
const scheduleUsers = [
  { id: 2, firstName: 'John', lastName: 'Smith', role: 'Staff', status: 'Active' },
  { id: 4, firstName: 'James', lastName: 'Wilson', role: 'Veterinarian', status: 'Active' },
  { id: 5, firstName: 'Jane', lastName: 'Doe', role: 'Shelter Manager', status: 'Active' }
];

function App({ initialRoute }) {
  const { route, navigate } = useAccountNavigation(initialRoute);
  const {
    user: currentUser, updateUser: setCurrentUser, restoring, restoreError, retryRestore,
    sessionMessage, setSessionMessage
  } = useSession();
  const login = useAction();
  const logout = useAction();
  const [medicalRecords, setMedicalRecords] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [showPassword, setShowPassword] = useState(false);
  const [applications, setApplications] = useState([
    {
        id: 101,
        animalName: 'Buddy',
        animalId: null,
        date: '11/02/2026',
        status: 'Accepted'
    },
    {
        id: 102,
        animalName: 'Luna',
        animalId: null,
        date: '11/08/2026',
        status: 'Pending'
    },
    {
        id: 103,
        animalName: 'Max',
        animalId: null,
        date: '10/25/2026',
        status: 'Rejected'
    }
  ]);
  const [inventory, setInventory] = useState([
    {
      id: 1,
      name: 'Dry Dog Food',
      category: 'Food',
      quantity: 25,
      unit: 'Bags',
      minimumStock: 10,
      description: 'Regular dry food for dogs.'
    },
    {
      id: 2,
      name: 'Cat Food',
      category: 'Food',
      quantity: 8,
      unit: 'Bags',
      minimumStock: 10,
      description: 'Dry food for cats.'
    },
    {
      id: 3,
      name: 'Medical Gloves',
      category: 'Medical',
      quantity: 50,
      unit: 'Boxes',
      minimumStock: 15,
      description: 'Disposable veterinary gloves.'
    },
    {
      id: 4,
      name: 'Disinfectant',
      category: 'Cleaning',
      quantity: 5,
      unit: 'Bottles',
      minimumStock: 10,
      description: 'Cleaning and disinfecting solution.'
    }
  ]);
  const [adoptionHistory, setAdoptionHistory] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const currentPage = resolvePage(route.page, currentUser);
  const isInternalProfile = currentPage === 'admin-animal-profile';
  const requestsProfile = isInternalProfile || ['animal-details', 'application'].includes(currentPage);
  const validAnimalId = Number.isInteger(route.animalId) && route.animalId > 0 && route.animalId <= 2147483647;
  const animalPath = requestsProfile && validAnimalId
    ? (isInternalProfile ? '/staff/animals/' : '/animals/') + route.animalId
    : null;
  const selected = useAnimalData(animalPath);
  const selectedAnimal = selected.data?.animal;

  function hasPermission(permission) {
    return userHasPermission(currentUser, permission);
  }

  function handleLogin(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    login.run(async () => {
      setSessionMessage('');
      const { user } = await accountApi.login({
        email: fields.get('email').trim(),
        password: fields.get('password')
      });
      form.reset();
      setShowPassword(false);
      setCurrentUser(user);
      navigate(route.page === 'application' && validAnimalId ? 'application' : landingPage(user));
    });
  }

  function handleAddShift(shift) {
    if (!hasPermission('staff-schedule')) return;

    setSchedules((previousSchedules) => [
      shift,
      ...previousSchedules
    ]);
  }

  function handleUpdateShift(shiftId, updatedShift) {
    if (!hasPermission('staff-schedule')) return;

    setSchedules((previousSchedules) =>
      previousSchedules.map((shift) =>
      shift.id === shiftId
          ? { ...shift, ...updatedShift }
          : shift
      )
    );
  }

  function handleDeleteShift(shiftId) {
    if (!hasPermission('staff-schedule')) return;

    setSchedules((previousSchedules) =>
      previousSchedules.filter((shift) => shift.id !== shiftId)
    );
  }

  function handleUpdateAppointment(appointmentId, newStatus) {
    if (!hasPermission('appointments')) return;

    setAppointments((previousAppointments) =>
      previousAppointments.map((appointment) =>
        appointment.id === appointmentId
          ? { ...appointment, status: newStatus }
          : appointment
      )
    );
  }

  function handleDeleteAppointment(appointmentId) {
    if (!hasPermission('appointments')) return;

    setAppointments((previousAppointments) =>
      previousAppointments.filter(
        (appointment) => appointment.id !== appointmentId
      )
    );
  }

  function handleAddItem(item) {
    if (!hasPermission('inventory')) return;

    setInventory((previousInventory) => [
      item,
      ...previousInventory
    ]);
  }

  function handleUpdateItem(itemId, updatedItem) {
    if (!hasPermission('inventory')) return;

    setInventory((previousInventory) =>
      previousInventory.map((item) =>
        item.id === itemId
          ? { ...item, ...updatedItem }
          : item
      )
    );
  }

  function handleDeleteItem(itemId) {
    if (!hasPermission('inventory')) return;

    setInventory((previousInventory) =>
      previousInventory.filter((item) => item.id !== itemId)
    );
  }

  function handleAddMedicalRecord(record) {
    if (!hasPermission('edit-medical-records')) return;

    setMedicalRecords((previousRecords) => [
      record,
      ...previousRecords
    ]);
  }

  function handleAddAppointment(appointment) {
    if (!hasPermission('appointments')) return;
    
    setAppointments((previousAppointments) => [
      appointment,
      ...previousAppointments
    ]);
  }

  function handleUpdateApplicationStatus(applicationId, newStatus) {
    if (!hasPermission('applications')) return;

    setApplications((previousApplications) =>
      previousApplications.map((application) =>
        application.id === applicationId
          ? { ...application, status: newStatus }
          : application
      )
    );
  }

  function handleAddAdoptionRecord(record) {
    if (!hasPermission('animals')) return;

    setAdoptionHistory((previousRecords) => [
        record,
        ...previousRecords
    ]);
  }

  function handleLogout() {
    logout.run(async () => {
      await accountApi.logout();
      setCurrentUser(null);
      setSessionMessage('');
      login.setError('');
      navigate('login');
    });
  }

  if (restoring) {
    return <AuthCard title="Checking your session"><p role="status">Loading…</p></AuthCard>;
  }

  let notice;
  if (logout.pending || logout.error) {
    notice = <p className="session-notice" role={logout.error ? 'alert' : 'status'}>{logout.error || 'Signing out…'}</p>;
  }

  return <>{notice}{renderPage()}</>;

  function renderPage() {
    if (currentPage === 'forbidden') {
      return (
        <AuthCard title="Access denied">
          <p role="alert">Your account does not have access to this page.</p>
          <button className="login-button" onClick={() => navigate(landingPage(currentUser))}>Go to {hasPermission('dashboard') ? 'Dashboard' : 'Home'}</button>
        </AuthCard>
      );
    }

    if (['forgot-password', 'reset-password', 'activate-account'].includes(currentPage)) {
      return (
        <PasswordAccess
          key={`${currentPage}:${route.confirmationVisit ?? 0}`}
          page={currentPage}
          token={route.token}
          onNavigate={navigate}
          onPasswordReset={() => {
            setCurrentUser(null);
            setSessionMessage('');
          }}
        />
      );
    }

    if (currentPage === 'home') {
      return (
          <Home
              onNavigate={navigate}
              user={currentUser}
              onBrowseAnimals={() => navigate('animals')}
          />
      );
    }

    if (currentPage === 'animals' || currentPage === 'favorites') {
      return <Animals key={currentPage} favorites={currentPage === 'favorites'} user={currentUser} onNavigate={navigate} />;
    }

    if (requestsProfile && !selectedAnimal) {
      const back = isInternalProfile ? 'admin-animals' : 'animals';
      return (
        <AuthCard title={selected.loading ? 'Loading animal' : selected.error ? 'Unable to open animal' : 'Select an animal'}>
          {selected.loading && <p role="status">Loading animal…</p>}
          {selected.error && <p role="alert">{selected.error} <button onClick={selected.reload}>Retry</button></p>}
          <button className="login-button" onClick={() => navigate(back)}>{isInternalProfile ? 'Animal Management' : 'Browse Animals'}</button>
        </AuthCard>
      );
    }

    if (currentPage === 'animal-details') {
        return (
            <AnimalDetails
                key={selectedAnimal.id}
                user={currentUser}
                animal={selectedAnimal}
                onNavigate={navigate}
            />
        );
    }

    if (currentPage === 'application') {
        if (selectedAnimal.adoptionStatus !== 'Available') {
          return <AuthCard title="Animal is no longer available">
            <button className="login-button" onClick={() => navigate('animal-details')}>Back to Animal Details</button>
          </AuthCard>;
        }
        return (
            <AdoptionApplication
                animal={selectedAnimal}
                onNavigate={navigate}
                onSubmitApplication={(application) => {
                    setApplications((previousApplications) => [
                        application,
                        ...previousApplications
                    ]);
                    navigate('applications');
                }}
            />
        );
    }

    if (currentPage === 'applications') {
        return (
            <MyApplications
                applications={applications}
                onNavigate={navigate}
            />
        );
    }

    if (currentPage === 'account') {
        return (
            <Account
                key={currentUser.id}
                user={currentUser}
                onProfileUpdated={setCurrentUser}
                onLogout={handleLogout}
                logoutPending={logout.pending}
                onNavigate={navigate}
            />
        );
    }

    if (currentPage === 'admin-dashboard') {
      return (
        <AdminDashboard
          onNavigate={navigate}
          onLogout={handleLogout}
          currentUser={currentUser}
          hasPermission={hasPermission}
        />
      );
    }

    if (currentPage === 'admin-animals') {
      return (
          <AdminAnimals
              onNavigate={navigate}
              onLogout={handleLogout}
              currentUser={currentUser}
              hasPermission={hasPermission}
          />
      );
    }

    if (currentPage === 'admin-animal-profile') {
      const animal = selectedAnimal;

      return (
        <AdminAnimalProfile
            key={animal.id}
            animal={animal}
            medicalRecords={medicalRecords.filter(
                (record) => Number(record.animalId) === animal.id
            )}
            appointments={appointments.filter(
                (appointment) => Number(appointment.animalId) === animal.id
            )}
            applications={applications.filter(
                (application) => Number(application.animalId) === animal.id
            )}
            adoptionHistory={adoptionHistory.filter(
              (record) => Number(record.animalId) === animal.id
            )}
            onAddAdoptionRecord={handleAddAdoptionRecord}
            onNavigate={navigate}
            onAnimalChanged={selected.reload}
            onAddMedicalRecord={handleAddMedicalRecord}
            onAddAppointment={handleAddAppointment}
        />
      );
    }

    if (currentPage === 'admin-applications') {
      return (
        <AdminApplications
          applications={applications}
          onNavigate={navigate}
          onUpdateStatus={handleUpdateApplicationStatus}
          onLogout={handleLogout}
          currentUser={currentUser}
          hasPermission={hasPermission}
        />
      );
    }

    if (currentPage === 'admin-medical-records') {
      return (
        <AdminMedicalRecords
          medicalRecords={medicalRecords}
          onNavigate={navigate}
          onAddRecord={handleAddMedicalRecord}
          onLogout={handleLogout}
          currentUser={currentUser}
          hasPermission={hasPermission}
        />
      );
    }

    if (currentPage === 'register') {
      return <Register onBackToLogin={() => navigate('login')} onRegistered={() => {
        login.setError('');
        setSessionMessage('Your account was created. Sign in to continue.');
        navigate('login');
      }} />;
    }

    if (currentPage === 'admin-appointments') {
      return (
        <AdminAppointments
          appointments={appointments}
          onNavigate={navigate}
          onAddAppointment={handleAddAppointment}
          onUpdateAppointment={handleUpdateAppointment}
          onDeleteAppointment={handleDeleteAppointment}
          onLogout={handleLogout}
          currentUser={currentUser}
          hasPermission={hasPermission}
        />
      );
    }

    if (currentPage === 'admin-inventory') {
      return (
        <AdminInventory
          inventory={inventory}
          onNavigate={navigate}
          onAddItem={handleAddItem}
          onUpdateItem={handleUpdateItem}
          onDeleteItem={handleDeleteItem}
          onLogout={handleLogout}
          currentUser={currentUser}
          hasPermission={hasPermission}
        />
      );
    }

    if (currentPage === 'admin-users') {
      return (
          <AdminUsers
              onNavigate={navigate}
              onSelfUpdated={(user, sessionRevoked) => {
                  setCurrentUser(sessionRevoked ? null : user);
                  if (sessionRevoked) {
                      accountApi.invalidateSession();
                      setSessionMessage('Account updated. Sign in again to continue.');
                      navigate('login');
                  }
              }}
              onLogout={handleLogout}
              currentUser={currentUser}
          />
      );
    }

    if (currentPage === 'admin-staff-schedule') {
      return (
        <AdminStaffSchedule
            users={scheduleUsers}
            schedules={schedules}
            onNavigate={navigate}
            onAddShift={handleAddShift}
            onUpdateShift={handleUpdateShift}
            onDeleteShift={handleDeleteShift}
            onLogout={handleLogout}
            currentUser={currentUser}
            hasPermission={hasPermission}
        />
      );
    }

    return (
      <AuthCard title="Welcome Back!" description="Sign in to continue to your account">
        {restoreError && !currentUser && !sessionMessage && (
          <div className="login-message">
            <p role="alert">{restoreError}</p>
            <button type="button" className="text-button" disabled={login.pending} onClick={retryRestore}>Retry session check</button>
          </div>
        )}
        {sessionMessage && <p className="login-message" role="status">{sessionMessage}</p>}
        <form onSubmit={handleLogin}>
          <div className="form-group">
            <label htmlFor="email">Email Address</label>
            <input id="email" name="email" type="email" autoComplete="username" placeholder="Enter your email" maxLength={255} required />
          </div>
          <div className="form-group">
            <label htmlFor="password">Password</label>
            <input id="password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="Enter your password" maxLength={256} required />
          </div>
          <div className="login-options">
            <button type="button" className="text-button" disabled={login.pending} onClick={() => navigate('forgot-password')}>Forgot password?</button>
          </div>
          <button type="submit" className="login-button" disabled={login.pending}>{login.pending ? 'Signing In…' : 'Sign In'}</button>
          <button type="button" className="show-password-button" onClick={() => setShowPassword(!showPassword)}>
            {showPassword ? 'Hide password' : 'Show password'}
          </button>
          {login.error && <p className="login-message" role="alert">{login.error}</p>}
        </form>
        <div className="signup-link">
          <button type="button" className="text-button" onClick={() => navigate('animals')}>Browse Animals</button>
        </div>
        {!currentUser && (
          <div className="signup-link">
            Don't have an account?{' '}
            <button type="button" className="text-button" disabled={login.pending} onClick={() => {
              login.setError('');
              setSessionMessage('');
              navigate('register');
            }}>Create One</button>
          </div>
        )}
      </AuthCard>
    );
  }
}

export default App;
