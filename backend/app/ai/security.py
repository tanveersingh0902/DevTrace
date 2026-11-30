"""Defense in depth for untrusted questions, source text and generated prose."""
import re

_SECRET = re.compile(
    r"-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----"
    r"|\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{16,}|AKIA[A-Z0-9]{16})\b"
    r"|\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+"
    r"|(?i:(?:password|passwd|secret|api[_-]?key|access[_-]?token|authorization)\s*[:=]\s*)"
    r"(?:[\"'][^\"'\r\n]*[\"']|[^\s,;]+)"
    r"|https?://[^\s/@:]+:[^\s/@]+@[^\s]+"
)
_CONTROL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]")


def redact(text: str) -> str:
    return _SECRET.sub("[REDACTED]", _CONTROL.sub("", text))


def sensitive_path(path: str) -> bool:
    return any(re.search(r"(?i)(^\.env|credential|secret|private[_-]?key|\.(pem|key|p12|pfx)$)",
                         part) for part in path.split("/"))
