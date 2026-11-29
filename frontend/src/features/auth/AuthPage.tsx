import { useState, type FormEvent } from "react";
import { ArrowRight, Eye, EyeOff, GitBranch } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { auth } from "../../lib/api-client";
import { errorMessage } from "../../lib/errors";
import { destination, useAuth } from "./useAuth";

export function AuthPage({ register = false }: { register?: boolean }) {
  const location = useLocation();
  const navigate = useNavigate();
  const session = useAuth();
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const from = destination(location.state);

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

  return <section className="auth-panel">
    <GitBranch className="text-brand-fg" size={30} aria-hidden="true" />
    <h1>{register ? "Create your account" : "Sign in to DevTrace"}</h1>
    <p className="muted">{register ? "Create a workspace identity to collaborate on projects." : "Access your projects and team workspace."}</p>
    {location.state?.registered && !register && <p role="status">Account created. Sign in to continue.</p>}
    <form onSubmit={submit} className="form-stack">
      {register && <label>Display name<Input name="display_name" required maxLength={100} autoComplete="name" /></label>}
      <label>Email<Input name="email" type="email" required maxLength={254} autoComplete="email" /></label>
      <label>Password<span className="relative block">
        <Input className="pr-12" name="password" type={visible ? "text" : "password"} required minLength={register ? 12 : 1}
          maxLength={128} autoComplete={register ? "new-password" : "current-password"} />
        <button type="button" className="eye" aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={17}/> : <Eye size={17}/>}</button>
      </span></label>
      {register && <><p className="muted text-sm">Use 12 to 128 characters.</p><label>Confirm password<Input name="confirm"
        type={visible ? "text" : "password"} required maxLength={128} autoComplete="new-password" /></label></>}
      {(error || session.error) && <p role="alert">{error || session.error}</p>}
      <Button type="submit" disabled={busy || (!register && !navigator.locks)}>{busy ? "Please wait…" : register ? "Create account" : "Sign in"} <ArrowRight size={16}/></Button>
    </form>
    <Link className="text-link" to={register ? "/login" : "/register"} state={{ from }}>
      {register ? "Already registered? Sign in" : "Create an account"}</Link>
  </section>;
}
