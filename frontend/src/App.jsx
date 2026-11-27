import { useState } from 'react';
import './App.css';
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

const ROLE_PERMISSIONS = {
  'Admin': [
    'dashboard',
    'animals',
    'applications',
    'medical-records',
    'appointments',
    'inventory',
    'staff-schedule',
    'users'
  ],

  'Shelter Manager': [
    'dashboard',
    'animals',
    'applications',
    'medical-records',
    'appointments',
    'inventory',
    'staff-schedule'
  ],

  'Staff': [
    'dashboard',
    'animals',
    'applications',
    'medical-records',
    'appointments',
    'inventory'
  ],

  'Veterinarian': [
    'dashboard',
    'animals',
    'applications',
    'medical-records',
    'edit-medical-records',
    'appointments',
    'inventory'
  ]
};

const PAGE_PERMISSIONS = {
    'admin-dashboard': 'dashboard',
    'admin-animals': 'animals',
    'admin-animal-profile': 'animals',
    'admin-applications': 'applications',
    'admin-medical-records': 'medical-records',
    'admin-appointments': 'appointments',
    'admin-inventory': 'inventory',
    'admin-users': 'users',
    'admin-staff-schedule': 'staff-schedule'
};

function App() {
  const [currentUser, setCurrentUser] = useState(null);
  const [medicalRecords, setMedicalRecords] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [isRegistering, setIsRegistering] = useState(false);
  const [currentPage, setCurrentPage] = useState('login');
  const [selectedAnimal, setSelectedAnimal] = useState(null);
  const [selectedAdminAnimal, setSelectedAdminAnimal] = useState(null);
  const [applications, setApplications] = useState([
    {
        id: 101,
        animalName: 'Buddy',
        animalId: 1,
        date: '11/02/2026',
        status: 'Accepted'
    },
    {
        id: 102,
        animalName: 'Luna',
        animalId: 2,
        date: '11/08/2026',
        status: 'Pending'
    },
    {
        id: 103,
        animalName: 'Max',
        animalId: 3,
        date: '10/25/2026',
        status: 'Rejected'
    }
  ]);
  const [animals, setAnimals] = useState([
    {
        id: 1,
        name: 'Buddy',
        species: 'Dog',
        breed: 'Golden Retriever',
        age: '2 years',
        gender: 'Male',
        size: 'Large',
        image: 'https://images.unsplash.com/photo-1633722715463-d30f4f325e24?w=600',
        status: 'Available',
        archived: false
    },
    {
        id: 2,
        name: 'Luna',
        species: 'Cat',
        breed: 'Domestic Shorthair',
        age: '1 year',
        gender: 'Female',
        size: 'Small',
        image: 'https://images.unsplash.com/photo-1573865526739-10659fec78a5?w=600',
        status: 'Available',
        archived: false
    },
    {
        id: 3,
        name: 'Max',
        species: 'Dog',
        breed: 'German Shepherd',
        age: '3 years',
        gender: 'Male',
        size: 'Large',
        image: 'https://images.unsplash.com/photo-1589941013453-ec89f33b5e95?w=600',
        status: 'Available',
        archived: false
    },
    {
        id: 4,
        name: 'Bella',
        species: 'Dog',
        breed: 'Beagle',
        age: '8 months',
        gender: 'Female',
        size: 'Medium',
        image: 'https://images.unsplash.com/photo-1505628346881-b72b27e84530?w=600',
        status: 'Available',
        archived: false
    },
    {
        id: 5,
        name: 'Oliver',
        species: 'Cat',
        breed: 'Tabby',
        age: '2 years',
        gender: 'Male',
        size: 'Small',
        image: 'https://images.unsplash.com/photo-1514888286974-6c03e2ca1dba?w=600',
        status: 'Available',
        archived: false
    },
    {
        id: 6,
        name: 'Charlie',
        species: 'Dog',
        breed: 'Labrador Retriever',
        age: '4 years',
        gender: 'Male',
        size: 'Large',
        image: 'https://images.unsplash.com/photo-1552053831-71594a27632d?w=600',
        status: 'Available',
        archived: false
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
  const [users, setUsers] = useState([
    {
        id: 1,
        firstName: 'Admin',
        lastName: 'User',
        email: 'admin@gmail.com',
        phone: '',
        role: 'Admin',
        status: 'Active'
    },
    {
        id: 2,
        firstName: 'John',
        lastName: 'Smith',
        email: 'john@example.com',
        phone: '417-555-0101',
        role: 'Staff',
        status: 'Active'
    },
    {
        id: 3,
        firstName: 'Sarah',
        lastName: 'Johnson',
        email: 'sarah@example.com',
        phone: '417-555-0102',
        role: 'Adopter',
        status: 'Active'
    },
    {
      id: 4,
      firstName: 'James',
      lastName: 'Wilson',
      email: 'vet@example.com',
      phone: '417-555-0103',
      role: 'Veterinarian',
      status: 'Active'
    },
    {
      id: 5,
      firstName: 'Jane',
      lastName: 'Doe',
      email: 'jane@example.com',
      phone: '417-555-0104',
      role: 'Shelter Manager',
      status: 'Active'
    }
  ]);
  const [adoptionHistory, setAdoptionHistory] = useState([]);
  const [schedules, setSchedules] = useState([]);

  function hasPermission(permission) {
    if (!currentUser) return false;

    return ROLE_PERMISSIONS[currentUser.role]?.includes(permission) || false;
  }

  function handleLogin(event) {
    event.preventDefault();

    if (!email || !password) {
      setMessage('Please enter your email and password.');
      return;
    }

    const user = users.find(
        (item) =>
            item.email.toLowerCase() === email.toLowerCase() &&
            item.status === 'Active'
    );

    if (user) {
        setCurrentUser(user);
        setCurrentPage(
            user.role === 'Adopter' ? 'home' : 'admin-dashboard'
        );
        setMessage('');
        return;
    }

    if (email === 'admin@gmail.com' && password === 'admin1') {
        const manager = users.find(
            (item) => item.email === 'admin@gmail.com'
        );

        setCurrentUser({
            ...manager,
            role: 'Shelter Manager'
        });

        setCurrentPage('admin-dashboard');
        setMessage('');
        return;
    }

    setMessage('Invalid email or password.');
  }

  function handleAddUser(user) {
    if (!hasPermission('users')) return;

    setUsers((previousUsers) => [user, ...previousUsers]);
  }

  function handleUpdateUser(userId, updatedUser) {
    if (!hasPermission('users')) return;

    setUsers((previousUsers) =>
      previousUsers.map((user) =>
        user.id === userId
          ? { ...user, ...updatedUser }
          : user
      )
    );
  }

  function handleDeleteUser(userId) {
    if (!hasPermission('users')) return;

    setUsers((previousUsers) =>
      previousUsers.filter((user) => user.id !== userId)
    );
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

  function handleSaveAnimal(animal) {
  if (!hasPermission('animals')) return;

    setAnimals((previousAnimals) => {
      const existingAnimal = previousAnimals.some(
          (item) => item.id === animal.id
      );

      if (existingAnimal) {
          return previousAnimals.map((item) =>
              item.id === animal.id ? animal : item
          );
      }

      return [animal, ...previousAnimals];
    });
  }

  function handleArchiveAnimal(animalId) {
    if (!hasPermission('animals')) return;

    setAnimals((previousAnimals) =>
        previousAnimals.map((animal) =>
            animal.id === animalId
                ? { ...animal, archived: !animal.archived }
                : animal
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
    setCurrentUser(null);
    setEmail('');
    setPassword('');
    setMessage('');
    setCurrentPage('login');
  }

  const requiredPermission = PAGE_PERMISSIONS[currentPage];

  if (requiredPermission && !hasPermission(requiredPermission)) {
    if (currentUser?.role === 'Adopter') {
      return (
        <Home
          onNavigate={(page, data) => {
            if (page === 'animal-details') {
              setSelectedAnimal(data);
              setCurrentPage('animal-details');
            } else {
              setCurrentPage(page);
            }
          }}
          onBrowseAnimals={() => setCurrentPage('animals')}
        />
      );
    }

    if (currentUser) {
      return (
        <AdminDashboard
          onNavigate={setCurrentPage}
          onLogout={handleLogout}
          currentUser={currentUser}
          hasPermission={hasPermission}
        />
      );
    }
  }

  if (currentPage === 'home') {
    return (
        <Home
            onNavigate={(page, data) => {
                if (page === 'animal-details') {
                    setSelectedAnimal(data);
                    setCurrentPage('animal-details');
                } else {
                    setCurrentPage(page);
                }
            }}
            onBrowseAnimals={() => setCurrentPage('animals')}
        />
    );
  }

  if (currentPage === 'animals') {
      return (
          <Animals
              animals={animals}
              onNavigate={(page, data) => {
                  if (page === 'animal-details') {
                      setSelectedAnimal(data);
                      setCurrentPage('animal-details');
                  } else {
                      setCurrentPage(page);
                  }
              }}
          />
      );
  }

  if (currentPage === 'animal-details') {
      return (
          <AnimalDetails
              animal={selectedAnimal}
              onNavigate={(page) => setCurrentPage(page)}
          />
      );
  }

  if (currentPage === 'application') {
      return (
          <AdoptionApplication
              animal={selectedAnimal}
              onNavigate={(page) => setCurrentPage(page)}
              onSubmitApplication={(application) => {
                  setApplications((previousApplications) => [
                      application,
                      ...previousApplications
                  ]);
                  setCurrentPage('applications');
              }}
          />
      );
  }

  if (currentPage === 'applications') {
      return (
          <MyApplications
              applications={applications}
              onNavigate={(page) => setCurrentPage(page)}
          />
      );
  }

  if (currentPage === 'account') {
      return (
          <Account
              onNavigate={(page) => setCurrentPage(page)}
          />
      );
  }

  if (currentPage === 'admin-dashboard') {
    return (
      <AdminDashboard
        onNavigate={setCurrentPage}
        onLogout={handleLogout}
        currentUser={currentUser}
        hasPermission={hasPermission}
      />
    );
  }

  if (currentPage === 'admin-animals') {
    return (
        <AdminAnimals
            animals={animals}
            onNavigate={(page, data) => {
              if (page === 'admin-animal-profile') {
                setSelectedAdminAnimal(data);
                setCurrentPage(page);
              } else {
                setCurrentPage(page);
              }
            }}
            onSaveAnimal={handleSaveAnimal}
            onArchiveAnimal={handleArchiveAnimal}
            onLogout={handleLogout}
            currentUser={currentUser}
            hasPermission={hasPermission}
        />
    );
  }

  if (currentPage === 'admin-animal-profile') {
    const animal = animals.find(
      (item) => item.id === selectedAdminAnimal?.id
    );

    if (!animal) {
      return <p>Animal not found.</p>;
    }

    return (
      <AdminAnimalProfile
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
          onNavigate={(page) => setCurrentPage(page)}
          onSaveAnimal={handleSaveAnimal}
          onArchiveAnimal={handleArchiveAnimal}
          onAddMedicalRecord={handleAddMedicalRecord}
          onAddAppointment={handleAddAppointment}
      />
    );
  }

  if (currentPage === 'admin-applications') {
    return (
      <AdminApplications
        applications={applications}
        onNavigate={(page) => setCurrentPage(page)}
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
        animals={animals}
        medicalRecords={medicalRecords}
        onNavigate={(page) => setCurrentPage(page)}
        onAddRecord={handleAddMedicalRecord}
        onLogout={handleLogout}
        currentUser={currentUser}
        hasPermission={hasPermission}
      />
    );
  }

  if (isRegistering) {
    return <Register onBackToLogin={() => setIsRegistering(false)}/>;
  }

  if (currentPage === 'admin-appointments') {
    return (
      <AdminAppointments
        animals={animals}
        appointments={appointments}
        onNavigate={(page) => setCurrentPage(page)}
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
        onNavigate={(page) => setCurrentPage(page)}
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
            users={users}
            onNavigate={(page) => setCurrentPage(page)}
            onAddUser={handleAddUser}
            onUpdateUser={handleUpdateUser}
            onDeleteUser={handleDeleteUser}
            onLogout={handleLogout}
            currentUser={currentUser}
            hasPermission={hasPermission}
        />
    );
  }

  if (currentPage === 'admin-staff-schedule') {
    return (
      <AdminStaffSchedule
          users={users}
          schedules={schedules}
          onNavigate={(page) => setCurrentPage(page)}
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
    <main className="login-page">
      <section className="login-card">
        <div className="brand">
          <div className="brand-icon"></div>
          <h1>Animal Shelter</h1>
          <p>Every animal deserves a loving home.</p>
        </div>

        <div className="login-heading">
          <h2>Welcome Back!</h2>
          <p>Sign in to continue to your account</p>
        </div>

        <form onSubmit={handleLogin}>
          <div className="form-group">
            <label htmlFor="email">Email Address</label>
            <input
              id="email"
              type="email"
              placeholder="Enter your email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>

          <div className="form-group">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type={showPassword ? 'text' : 'password'}
              placeholder="Enter your password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>

          <div className="login-options">
            <label className="remember-option">
              <input type="checkbox" />
              Remember me
            </label>

            <a href="#forgot-password">Forgot password?</a>
          </div>

          <button type="submit" className="login-button">
            Sign In
          </button>

          <button
            type="button"
            className="show-password-button"
            onClick={() => setShowPassword(!showPassword)}
          >
            {showPassword ? 'Hide password' : 'Show password'}
          </button>

          {message && <p className="login-message">{message}</p>}
        </form>

        <div className="signup-link">
          Don't have an account? {' '}
          <button type="button" className="text-button" onClick={() => setIsRegistering(true)}>
            Create One
          </button>
        </div>
      </section>
    </main>
  );
}

export default App;