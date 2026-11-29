import { useState } from 'react';
import { accountApi } from '../accountApi.js';
import { validateNewPassword } from '../accountFields.js';
import { useAction } from '../useAction.js';

export function AuthCard({ title, description, children }) {
  return (
    <main className="login-page">
      <section className="login-card">
        <div className="brand">
          <div className="brand-icon" />
          <h1>Animal Shelter</h1>
          <p>Every animal deserves a loving home.</p>
        </div>
        <div className="login-heading">
          <h2>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        {children}
      </section>
    </main>
  );
}

export default function PasswordAccess({ page, token, onNavigate, onPasswordReset }) {
  const { run, pending, error } = useAction();
  const [success, setSuccess] = useState('');
  const requesting = page === 'forgot-password';
  const activating = page === 'activate-account';
  const title = requesting ? 'Forgot Password?' : activating ? 'Activate Your Account' : 'Reset Your Password';
  const hasToken = typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token);

  function handleSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    run(async () => {
      if (requesting) {
        await accountApi.requestReset(fields.get('email').trim());
        setSuccess('If an eligible account exists, you’ll receive a password reset email.');
        return;
      }
      const password = fields.get('password');
      validateNewPassword(password, fields.get('confirmation'));
      if (activating) {
        await accountApi.activate({ token, password });
        setSuccess('Your account is active. You can now sign in.');
      } else {
        await accountApi.resetPassword({ token, password });
        onPasswordReset();
        setSuccess('Your password was reset. Sign in with your new password.');
      }
      form.reset();
    });
  }

  return (
    <AuthCard title={title} description={requesting ? 'Enter the email address associated with your account.' : undefined}>
      {success ? <p className="login-message" role="status">{success}</p> : (requesting || hasToken) && (
        <form onSubmit={handleSubmit}>
          {requesting ? (
            <div className="form-group">
              <label htmlFor="recoveryEmail">Email Address</label>
              <input id="recoveryEmail" name="email" type="email" autoComplete="email" maxLength={255} required />
            </div>
          ) : (
            <>
              <div className="form-group">
                <label htmlFor="newPassword">New Password</label>
                <input id="newPassword" name="password" type="password" autoComplete="new-password" maxLength={256} required />
                <small>Use 12 to 128 characters.</small>
              </div>
              <div className="form-group">
                <label htmlFor="confirmNewPassword">Confirm Password</label>
                <input id="confirmNewPassword" name="confirmation" type="password" autoComplete="new-password" maxLength={256} required />
              </div>
            </>
          )}
          <button type="submit" className="login-button" disabled={pending}>
            {pending ? 'Submitting…' : requesting ? 'Send Reset Link' : 'Set Password'}
          </button>
        </form>
      )}
      {!success && !requesting && !hasToken && <p className="login-message" role="alert">This link is missing a valid token.</p>}
      {error && <p className="login-message" role="alert">{error}</p>}
      {!requesting && !success && (
        <div className="signup-link">
          {activating ? 'If the link has expired, ask your Administrator for a new activation email.' : (
            <button type="button" className="text-button" disabled={pending} onClick={() => onNavigate('forgot-password')}>Request a new reset link</button>
          )}
        </div>
      )}
      <div className="signup-link">
        <button type="button" className="text-button" disabled={pending} onClick={() => onNavigate('login')}>Back to Sign In</button>
      </div>
    </AuthCard>
  );
}
