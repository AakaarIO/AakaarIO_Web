import { AuthScreen } from "@/features/auth/components/auth-screen";

// Accounts come from AakaarIO (Premium includes the CRM); there is no
// separate CRM sign-up.
export default function RegisterPage() {
  return <AuthScreen mode="register" />;
}
