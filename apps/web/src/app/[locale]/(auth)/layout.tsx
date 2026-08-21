import { AuthProvider } from "@/features/auth/auth-provider";

export default function AuthGroupLayout({ children }: { children: React.ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>;
}
