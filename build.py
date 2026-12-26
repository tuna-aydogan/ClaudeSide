"""Packs src/ into zen-claude.xpi."""
import os, zipfile

with zipfile.ZipFile("zen-claude.xpi", "w", zipfile.ZIP_DEFLATED) as z:
    for folder, _, files in os.walk("src"):
        for name in sorted(files):
            path = os.path.join(folder, name)
            z.write(path, os.path.relpath(path, "src").replace("\\", "/"))
