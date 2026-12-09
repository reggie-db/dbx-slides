"""Deterministic inventory checks using temporary source fixtures only."""

from io import BytesIO
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from zipfile import ZipFile

SPEC = importlib.util.spec_from_file_location(
    "inventory_sales_design", Path(__file__).with_name("inventory-sales-design.py")
)
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class InventoryTests(unittest.TestCase):
    def test_counts_archives_and_duplicates_without_publishing_private_text(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            design = root / "design"
            decks = root / "decks"
            design.mkdir()
            slides = decks / "example" / "slides"
            slides.mkdir(parents=True)
            archive_bytes = BytesIO()
            with ZipFile(archive_bytes, "w") as archive:
                archive.writestr("ppt/slides/slide1.xml", "<slide/>")
                archive.writestr("ppt/slides/slide2.xml", "<slide/>")
                archive.writestr("ppt/notesSlides/notesSlide1.xml", "<notes/>")
            with ZipFile(design / "source.zip", "w") as archive:
                archive.writestr("original.pptx", archive_bytes.getvalue())
            (design / ".DS_Store").write_text("ignored")
            deck = {
                "id": "example",
                "theme": "simple",
                "sections": [{"slideIds": ["first", "second", "missing"]}],
            }
            (slides.parent / "deck.json").write_text(json.dumps(deck))
            for slide_id in ("first", "second"):
                slide = {
                    "id": slide_id,
                    "kind": "content",
                    "notes": "PRIVATE NOTES " + slide_id,
                    "slots": {
                        "main": [{"id": "text", "type": "text", "text": "PRIVATE CLAIM"}]
                    },
                }
                (slides / f"{slide_id}.json").write_text(json.dumps(slide))
            versions = decks / "versions" / "old"
            versions.mkdir(parents=True)
            (versions / "deck.json").write_text("not a current manifest")
            result = MODULE.inventory(design, decks)
            self.assertEqual(len(result["designFiles"]), 1)
            self.assertEqual(result["designFiles"][0]["members"][0]["slides"], 2)
            self.assertEqual(len(result["scratchDecks"]), 1)
            self.assertTrue(result["scratchDecks"][0]["slides"][2]["missing"])
            self.assertEqual(
                result["duplicates"]["identicalContent"],
                [["example/first", "example/second"]],
            )
            serialized = json.dumps(result)
            self.assertNotIn("PRIVATE CLAIM", serialized)
            self.assertNotIn("PRIVATE NOTES", serialized)
            self.assertNotIn(".DS_Store", serialized)

    def test_odp_slide_count_uses_drawing_pages_only(self):
        content = b'''<office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
          xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0">
          <draw:page/><draw:page/><draw:frame/></office:document>'''
        data = BytesIO()
        with ZipFile(data, "w") as archive:
            archive.writestr("content.xml", content)
        self.assertEqual(MODULE.deck_archive(data.getvalue(), ".odp"), {"slides": 2})


if __name__ == "__main__":
    unittest.main()
