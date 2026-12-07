import { AuthForm } from "@/components/AuthForm";

export const metadata = { title: "Staff sign in" };

export default function LoginPage() {
  return <AuthForm mode="login" />;
}
