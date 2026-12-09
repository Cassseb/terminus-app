#!/usr/bin/env python3
"""Terminus: checks a pt-BR dictionary (i18n/pt-BR/*.json) against the source.

  python scripts/terminus-i18n-check.py i18n/pt-BR/frame.json [--faltam]

For each source file in the dictionary: every key must be a whole string of
that file ("key", 'key' or `key`), keep the same ${...} as the source, and not
break its quotes. With --faltam, also lists the file's strings that look like
text for people and are neither translated nor in _pulados. Exit 1 on errors.
"""
import json, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
QUOTES = ['"', "'", "`"]
PLACEHOLDER = re.compile(r"\$\{(?:[^{}]|\{[^{}]*\})*\}")


def literals(src):
    """(quote, content) of each string literal, roughly: enough for a report."""
    out = []
    for q in QUOTES:
        if q == "`":
            pat = re.compile(r"`((?:[^`\\]|\\.)*)`", re.S)
        else:
            pat = re.compile(re.escape(q) + r"((?:[^" + re.escape(q) + r"\\\n]|\\.)*)" + re.escape(q))
        out += [(q, m.group(1)) for m in pat.finditer(src)]
    return out


def looks_like_text(s):
    plain = PLACEHOLDER.sub("", s)
    return bool(re.search(r"[A-Za-z]{2,}", plain)) and (" " in plain.strip() or re.match(r"^[A-Z][a-z]", plain)) \
        and not re.match(r"^[a-z0-9_.:\-/]+$", plain) and "/" not in plain[:3]


def unescaped(value, q):
    i = 0
    while i < len(value):
        c = value[i]
        if c == "\\":
            i += 2
            continue
        if c == q:
            return True
        if q != "`" and c == "\n":
            return True
        i += 1
    return False


def main():
    # Accents and symbols print on any console (python -I ignores PYTHONIOENCODING).
    sys.stdout.reconfigure(encoding="utf-8")
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    faltam = "--faltam" in sys.argv
    errors = 0
    for path in args:
        catalog = json.loads(pathlib.Path(path).read_text(encoding="utf-8"))
        for rel, entries in catalog.items():
            src_path = ROOT / rel
            if not src_path.is_file():
                print(f"ERRO {rel}: o arquivo não existe"); errors += 1; continue
            src = src_path.read_text(encoding="utf-8").replace("\r\n", "\n")
            done = 0
            for key, value in entries.items():
                if key.startswith("_"):
                    continue
                qs = [q for q in QUOTES if f"{q}{key}{q}" in src]
                if not qs:
                    print(f"ERRO {rel}: não achei a string inteira {key!r}"); errors += 1; continue
                if not isinstance(value, str) or not value.strip():
                    print(f"ERRO {rel}: tradução vazia para {key!r}"); errors += 1; continue
                if sorted(PLACEHOLDER.findall(key)) != sorted(PLACEHOLDER.findall(value)):
                    print(f"ERRO {rel}: os ${{...}} mudaram em {key!r} -> {value!r}"); errors += 1
                for q in qs:
                    if unescaped(value, q):
                        print(f"ERRO {rel}: a tradução quebra as aspas {q} em {value!r}"); errors += 1
                done += 1
            if faltam:
                known = set(entries) | set(entries.get("_pulados", {}))
                missing = sorted({s for _, s in literals(src) if looks_like_text(s) and s not in known})
                print(f"{rel}: {done} traduzidas, {len(missing)} sem tradução")
                for s in missing:
                    print(f"   falta: {s!r}")
    print("ok" if not errors else f"{errors} erro(s)")
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()
