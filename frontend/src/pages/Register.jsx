import { accountApi } from '../accountApi.js';
import { phonePattern, validateNewPassword } from '../accountFields.js';
import { useAction } from '../useAction.js';

function Register({ onBackToLogin, onRegistered }) {
    const { run, pending, error } = useAction();

    function handleRegister(event) {
        event.preventDefault();
        const form = event.currentTarget;
        const { firstName, lastName, email, phone, password, confirmPassword } = Object.fromEntries(new FormData(form));
        run(async () => {
            validateNewPassword(password, confirmPassword);
            await accountApi.register({
                firstName: firstName.trim(), lastName: lastName.trim(), email: email.trim(), phone: phone.trim(), password
            });
            form.reset();
            onRegistered();
        });
    }

    return (
        <main className="login-page">
            <section className="login-card">
                <div className="brand">
                    <div className="brand-icon"></div>
                    <h1>Animal Shelter</h1>
                    <p>Every animal deserves a loving home</p>
                </div>

                <div className="login-heading">
                    <h2>Create an Account</h2>
                    <p>Join us and find your new best friend</p>
                </div>

                <form onSubmit={handleRegister}>
                    <div className="form-group">
                        <label htmlFor="firstName">First Name</label>
                        <input
                            id="firstName" name="firstName" autoComplete="given-name" maxLength={49} required
                            type="text"
                            placeholder="Enter your first name"
                        />
                    </div>
                    <div className="form-group">
                        <label htmlFor="lastName">Last Name</label>
                        <input
                            id="lastName" name="lastName" autoComplete="family-name" maxLength={49} required
                            type="text"
                            placeholder="Enter your last name"
                        />
                    </div>

                    <div className="form-group">
                        <label htmlFor="registerEmail">Email Address</label>
                        <input
                            id="registerEmail" name="email" autoComplete="email" maxLength={255} required
                            type="email"
                            placeholder="Enter your email"
                        />
                    </div>


                    <div className="form-group">
                        <label htmlFor="registerPhone">Phone Number</label>
                        <input id="registerPhone" name="phone" type="tel" autoComplete="tel" maxLength={20} pattern={phonePattern} title="Include at least seven digits." required />
                    </div>

                    <div className="form-group">
                        <label htmlFor="registerPassword">Password</label>
                        <input
                            id="registerPassword" name="password" autoComplete="new-password" maxLength={256} required
                            type="password"
                            placeholder="12 to 128 characters"
                        />
                    </div>

                    <div className="form-group">
                        <label htmlFor="confirmPassword">Confirm Password</label>
                        <input
                        id="confirmPassword" name="confirmPassword" autoComplete="new-password" maxLength={256} required
                        type="password"
                        placeholder="Re-enter your password"
                        />
                    </div>

                    <button type="submit" className="login-button" disabled={pending}>
                        {pending ? 'Creating Account…' : 'Create Account'}
                    </button>

                    {error && <p className="login-message" role="alert">{error}</p>}
                </form>

                <div className="signup-link">
                    Already have an account?{' '}
                    <button type="button" className="text-button" onClick={onBackToLogin} disabled={pending}>
                        Sign In
                    </button>
                </div>
            </section>
        </main>
    );
}

export default Register;
