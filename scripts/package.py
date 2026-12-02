#!/usr/bin/env python3
"""Create a store-compatible ZIP containing the extension runtime files."""
import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EXTENSION = ROOT / "extension"
FILES = (
    "manifest.json", "background.js", "collector.html", "style.css", "collector.mjs",
    "data.mjs", "page-actions.mjs", "regions.mjs", "icons/icon-16.png", "icons/icon-32.png",
    "icons/icon-48.png", "icons/icon-128.png",
)


def main():
    manifest = json.loads((EXTENSION / "manifest.json").read_text())
    sources = [EXTENSION / name for name in FILES]
    if any(source.is_symlink() or not source.is_file() for source in sources):
        raise ValueError("The extension contains missing or linked runtime files")
    destination = ROOT / "dist" / f"boss-jobs-exporter-{manifest['version']}.zip"
    destination.parent.mkdir(exist_ok=True)
    temporary = destination.with_suffix(".zip.tmp")
    try:
        with zipfile.ZipFile(temporary, "w", zipfile.ZIP_DEFLATED) as archive:
            for source in sources:
                archive.write(source, source.relative_to(EXTENSION))
        with zipfile.ZipFile(temporary) as archive:
            if archive.testzip() is not None:
                raise ValueError("ZIP integrity check failed")
        temporary.replace(destination)
    finally:
        temporary.unlink(missing_ok=True)
    print(destination)


if __name__ == "__main__":
    main()
