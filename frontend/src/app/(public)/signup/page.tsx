import { AuthForm } from "@/components/AuthForm";

export const metadata = { title: "Create staff account" };

export default function SignupPage() {
  return <AuthForm mode="signup" />;
}
