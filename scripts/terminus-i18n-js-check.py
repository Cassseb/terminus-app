#!/usr/bin/env python3
"""Terminus: applies i18n/pt-BR/*.json to the shipped mods the way
scripts/terminus_build.rs does (whole strings, longest first) and checks that
every translated file is still valid JavaScript (`node --check`).

  python scripts/terminus-i18n-js-check.py [out-dir]

Needs node on PATH. Writes the translated files to out-dir (a temporary folder
by default) and exits 1 if any fails to parse.
"""
import json, pathlib, subprocess, sys, tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent


def dictionary():
    out = {}
    for path in sorted((ROOT / "i18n/pt-BR").glob("*.json")):
        if path.name == "src.json":
            continue
        for source, entries in json.loads(path.read_text(encoding="utf-8")).items():
            out.setdefault(source, []).extend((k, v) for k, v in entries.items() if not k.startswith("_") and isinstance(v, str))
    for entries in out.values():
        entries.sort(key=lambda kv: -len(kv[0]))
    return out


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    out_dir = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(tempfile.mkdtemp(prefix="terminus-i18n-"))
    out_dir.mkdir(parents=True, exist_ok=True)
    failed = 0
    for source, entries in dictionary().items():
        text = (ROOT / source).read_text(encoding="utf-8").replace("\r\n", "\n")
        for key, value in entries:
            for q in ['"', "'", "`"]:
                text = text.replace(f"{q}{key}{q}", f"{q}{value}{q}")
        target = out_dir / (source.replace("/", "__") + ".mjs")
        target.write_text(text, encoding="utf-8")
        check = subprocess.run(["node", "--check", str(target)], capture_output=True, text=True, encoding="utf-8")
        if check.returncode != 0:
            failed += 1
            print(f"QUEBRADO {source}:\n{check.stderr.strip()}\n")
    print(f"{len(dictionary())} arquivos traduzidos em {out_dir}: " + ("todos válidos" if not failed else f"{failed} quebrado(s)"))
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
