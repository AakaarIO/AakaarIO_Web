import { redirect } from 'next/navigation';

// Password reset and change live in Settings → Password (app/settings/PasswordCard.jsx).
export default function ForgotPassword() {
  redirect('/settings#password');
}
