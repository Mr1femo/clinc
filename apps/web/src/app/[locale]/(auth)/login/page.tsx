"use client";

import { FormEvent, useState } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/features/auth/auth-provider";
import { Button, Card, Field, Input } from "@/components/ui/ui";
import { Stethoscope } from "lucide-react";

export default function LoginPage() {
  const t = useTranslations();
  const { login } = useAuth();
  const [email, setEmail] = useState("dr.ahmed@alnoor.local");
  const [password, setPassword] = useState("Password123!");
  const [error, setError] = useState("");

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await login(email, password);
    } catch {
      setError(t("auth.error"));
    }
  }

  return (
    <div className="grid min-h-screen place-items-center bg-canvas p-6">
      <Card className="w-full max-w-md space-y-5 rounded-3xl p-8 shadow-soft">
        <div className="flex items-center gap-3">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-brand-500 text-white">
            <Stethoscope size={22} />
          </span>
          <div>
            <h1 className="text-lg font-semibold">{t("app.name")}</h1>
            <p className="text-sm text-muted">{t("app.subtitle")}</p>
          </div>
        </div>
        <form className="space-y-3" onSubmit={onSubmit}>
          <Field label={t("auth.email")}>
            <Input value={email} onChange={(e) => setEmail(e.target.value)} type="email" required />
          </Field>
          <Field label={t("auth.password")}>
            <Input value={password} onChange={(e) => setPassword(e.target.value)} type="password" required />
          </Field>
          {error ? <p className="text-sm text-rose-600">{error}</p> : null}
          <Button type="submit" className="w-full">
            {t("auth.submit")}
          </Button>
        </form>
        <p className="text-xs leading-5 text-muted">
          dr.ahmed@alnoor.local · lab@alnoor.local · pharmacy@alnoor.local · nurse@alnoor.local · reception@alnoor.local
          <br />
          Password123!
        </p>
      </Card>
    </div>
  );
}
