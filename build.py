"""Package extension/ as dist/inspirehep-finder-<version>.xpi.

Usage:
    python build.py                 build
    python build.py --tag v0.1.4    build, and fail unless the manifest version is 0.1.4

The .xpi is a zip of everything in extension/. Release Firefox installs it only once it
is signed by Mozilla: see README.md.
"""

import argparse
import json
import os
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / "extension"
DIST = ROOT / "dist"
SKIP_NAMES = {".DS_Store", "Thumbs.db", "desktop.ini"}


def check_manifest(manifest, packed):
    """Fail early if the manifest points at a file that is not in the package."""
    referenced = list(manifest["background"]["scripts"])
    referenced.append(manifest["action"]["default_popup"])
    referenced.append(manifest["action"]["default_icon"])
    referenced.extend(manifest.get("icons", {}).values())
    missing = sorted({f for f in referenced if f not in packed})
    if missing:
        sys.exit(f"manifest.json references files that are not packaged: {missing}")


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--tag", help="release tag (vX.Y.Z) that must match the manifest version")
    args = parser.parse_args()

    manifest = json.loads((SOURCE / "manifest.json").read_text(encoding="utf-8"))
    version = manifest["version"]
    if args.tag and args.tag.lstrip("v") != version:
        sys.exit(f"Tag {args.tag} does not match manifest version {version}; bump extension/manifest.json.")

    files = sorted(p for p in SOURCE.rglob("*") if p.is_file() and p.name not in SKIP_NAMES)
    # Zip entries must use forward slashes, or Firefox reports the add-on as corrupt.
    names = {p: p.relative_to(SOURCE).as_posix() for p in files}
    check_manifest(manifest, set(names.values()))

    out = DIST / f"inspirehep-finder-{version}.xpi"
    DIST.mkdir(exist_ok=True)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for path in files:
            z.write(path, names[path])

    print(f"Built {out.relative_to(ROOT).as_posix()} ({len(files)} files, {out.stat().st_size:,} bytes)")
    if os.environ.get("GITHUB_OUTPUT"):  # let a GitHub Actions workflow find the file
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as f:
            f.write(f"xpi={out.relative_to(ROOT).as_posix()}\nversion={version}\n")


if __name__ == "__main__":
    main()
