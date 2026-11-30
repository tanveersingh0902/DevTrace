import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, CircleAlert, CircleCheck, Eye, EyeOff, LoaderCircle } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { auth } from "../../lib/api-client";
import { errorMessage } from "../../lib/errors";
import { AuthLayout } from "./AuthLayout";
import { destination, useAuth } from "./useAuth";

const fieldLabel = "grid gap-1.5 text-body-strong text-fg";

export function AuthPage({ register = false }: { register?: boolean }) {
  const location = useLocation();
  const navigate = useNavigate();
  const session = useAuth();
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const from = destination(location.state);
  useEffect(() => { document.title = (register ? "Create your account" : "Sign in") + " · DevTrace"; }, [register]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email")).trim();
    const password = String(form.get("password"));
    const display_name = String(form.get("display_name") ?? "").trim();
    if (register && password !== form.get("confirm")) return setError("Passwords must match.");
    // Control characters are rejected deliberately in display names.
    // eslint-disable-next-line no-control-regex
    if (register && (!display_name || /[\x00-\x1f\x7f]/.test(display_name))) return setError("Enter a valid display name.");
    setBusy(true);
    setError("");
    try {
      if (register) {
        await auth.register({ display_name, email, password });
        navigate("/login", { replace: true, state: { registered: true, from } });
      } else {
        await auth.login({ email, password });
        navigate(from, { replace: true });
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally { setBusy(false); }
  }

  const message = error || session.error;
  return <AuthLayout>
    <section aria-labelledby="auth-title" className="space-y-6">
      <div className="space-y-2">
        <p className="font-mono text-overline uppercase text-brand-fg">{register ? "Get started" : "Welcome back"}</p>
        <h1 id="auth-title" data-slot="page-title" tabIndex={-1} className="text-h1 text-fg outline-none">
          {register ? "Create your account" : "Sign in to DevTrace"}</h1>
        <p className="text-body text-fg-muted">{register ? "Create a workspace identity to collaborate on projects." : "Access your projects and team workspace."}</p>
      </div>
      {location.state?.registered && !register && <p role="status" className="flex items-center gap-2 rounded-md border border-success/30 bg-success-soft px-3 py-2 text-body text-success">
        <CircleCheck className="size-4 shrink-0" aria-hidden/>Account created. Sign in to continue.</p>}
      <form onSubmit={submit} className="grid gap-4" noValidate={false}>
        {register && <label className={fieldLabel}>Display name<Input name="display_name" required maxLength={100} autoComplete="name" className="h-10"/></label>}
        <label className={fieldLabel}>Email<Input name="email" type="email" required maxLength={254} autoComplete="email" className="h-10"
          aria-invalid={!!message || undefined}/></label>
        <label className={fieldLabel}>Password<span className="relative block">
          <Input className="h-10 pr-11" name="password" type={visible ? "text" : "password"} required minLength={register ? 12 : 1}
            maxLength={128} autoComplete={register ? "new-password" : "current-password"} aria-describedby={register ? "password-help" : undefined}
            aria-invalid={!!message || undefined}/>
          <button type="button" className="absolute inset-y-0 right-0 grid w-10 place-items-center rounded-r-md text-fg-muted transition-colors duration-fast hover:text-fg"
            aria-label={visible ? "Hide password" : "Show password"} aria-pressed={visible} onClick={() => setVisible(!visible)}>
            {visible ? <EyeOff size={17} aria-hidden/> : <Eye size={17} aria-hidden/>}</button>
        </span></label>
        {register && <><p id="password-help" className="-mt-2 text-small text-fg-subtle">Use 12 to 128 characters.</p>
          <label className={fieldLabel}>Confirm password<Input name="confirm" type={visible ? "text" : "password"} required maxLength={128}
            autoComplete="new-password" className="h-10"/></label></>}
        {message && <p role="alert" className="flex items-start gap-2 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-body text-danger">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden/><span>{message}</span></p>}
        <Button type="submit" size="lg" className="mt-1 w-full" disabled={busy || (!register && !navigator.locks)}>
          {busy ? <><LoaderCircle className="animate-spin" aria-hidden/>Please wait…</> : <>{register ? "Create account" : "Sign in"}
            <ArrowRight size={16} aria-hidden/></>}</Button>
      </form>
      <p className="text-center text-body text-fg-muted">
        <Link className="text-link font-medium" to={register ? "/login" : "/register"} state={{ from }}>
          {register ? "Already registered? Sign in" : "Create an account"}</Link></p>
    </section>
  </AuthLayout>;
}
