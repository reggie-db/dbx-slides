"""Read-only inventory of supplied design archives and current native slide manifests.

No deck text, customer claims, version history, tokens or embedded asset bytes are emitted.
Run with Python's standard library; see the component research plan for source scope.
"""

import argparse
from collections import Counter, defaultdict
import hashlib
from io import BytesIO
import json
from pathlib import Path
import re
import xml.etree.ElementTree as ET
from zipfile import ZipFile


def digest(data):
    return hashlib.sha256(data).hexdigest()


def packed(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":")).encode()


def deck_archive(data, kind):
    with ZipFile(BytesIO(data)) as archive:
        if kind == ".odp":
            content = ET.fromstring(archive.read("content.xml"))
            pages = content.findall(
                ".//{urn:oasis:names:tc:opendocument:xmlns:drawing:1.0}page"
            )
            return {"slides": len(pages)}
        names = [
            name
            for name in archive.namelist()
            if re.fullmatch(r"ppt/slides/slide\d+\.xml", name)
        ]
        return {"slides": len(names)}


def inventory(design, scratch):
    official = []
    for path in sorted(design.rglob("*")):
        if not path.is_file() or path.name == ".DS_Store":
            continue
        data = path.read_bytes()
        row = {
            "path": str(path.relative_to(design)),
            "bytes": len(data),
            "sha256": digest(data),
            "format": path.suffix,
        }
        if path.suffix in (".odp", ".pptx"):
            row.update(deck_archive(data, path.suffix))
        elif path.suffix == ".zip":
            members = []
            with ZipFile(BytesIO(data)) as archive:
                for name in sorted(archive.namelist()):
                    if name.endswith("/"):
                        continue
                    content = archive.read(name)
                    suffix = Path(name).suffix
                    member = {
                        "path": name,
                        "bytes": len(content),
                        "sha256": digest(content),
                        "format": suffix,
                    }
                    if suffix in (".odp", ".pptx"):
                        member.update(deck_archive(content, suffix))
                    members.append(member)
            row["members"] = members
        official.append(row)

    current = []
    content_groups = defaultdict(list)
    structure_groups = defaultdict(list)
    for manifest in sorted(scratch.rglob("deck.json")):
        if any(part in ("versions", "node_modules", ".git") for part in manifest.parts):
            continue
        deck = json.loads(manifest.read_text())
        slide_rows = []
        for section in deck["sections"]:
            for slide_id in section["slideIds"]:
                path = manifest.parent / "slides" / f"{slide_id}.json"
                if not path.exists():
                    slide_rows.append({"id": slide_id, "missing": True})
                    continue
                slide = json.loads(path.read_text())
                # Ignore identity/notes when finding content copies; preserve actual content.
                canonical = {
                    k: v
                    for k, v in slide.items()
                    if k not in ("id", "notes", "schemaMinor", "ext")
                }
                blocks = [
                    b for values in slide.get("slots", {}).values() for b in values
                ]
                blocks += slide.get("objects", [])
                topology = {
                    "kind": slide["kind"],
                    "layout": slide.get("layout"),
                    "blocks": [
                        {"type": b["type"], "pos": b.get("pos")}
                        for b in blocks
                    ],
                }
                content_key = digest(packed(canonical))
                structure_key = digest(packed(topology))
                ref = f"{manifest.parent.relative_to(scratch)}/{slide_id}"
                content_groups[content_key].append(ref)
                structure_groups[structure_key].append(ref)
                slide_rows.append(
                    {
                        "id": slide_id,
                        "sha256": digest(path.read_bytes()),
                        "contentFingerprint": content_key,
                        "structureFingerprint": structure_key,
                        "blockTypes": dict(Counter(b["type"] for b in blocks)),
                    }
                )
        current.append(
            {
                "path": str(manifest.relative_to(scratch)),
                "id": deck["id"],
                "theme": deck["theme"],
                "sha256": digest(manifest.read_bytes()),
                "slides": slide_rows,
            }
        )
    return {
        "scope": {
            "design": str(design),
            "scratchDecks": str(scratch),
            "excludes": ["version history", "dependency fixtures", "private deck text"],
        },
        "designFiles": official,
        "scratchDecks": current,
        "duplicates": {
            "identicalContent": [v for v in content_groups.values() if len(v) > 1],
            "sameNativeGeometry": [v for v in structure_groups.values() if len(v) > 1],
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--design", type=Path, required=True)
    parser.add_argument("--scratch-decks", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    for path in (args.design, args.scratch_decks):
        if not path.is_dir():
            parser.error(f"Not a directory: {path}")
    result = inventory(args.design.resolve(), args.scratch_decks.resolve())
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result, indent=2) + "\n")
    print(
        f"{len(result['designFiles'])} design files; "
        f"{len(result['scratchDecks'])} current scratch decks; "
        f"{len(result['duplicates']['identicalContent'])} repeated-content groups"
    )


if __name__ == "__main__":
    main()
