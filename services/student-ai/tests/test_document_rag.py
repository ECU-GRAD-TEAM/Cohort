import unittest
from unittest.mock import patch

from pypdf import PdfWriter

from app.shared.document_ingestion import extract_pages, split_text


class DocumentChunkingTests(unittest.TestCase):
    def test_split_text_preserves_page_metadata(self):
        chunks = split_text("A " * 1800, 7, max_chars=100, overlap=10)
        self.assertGreater(len(chunks), 1)
        self.assertTrue(all(chunk["metadata"] == {"page": 7} for chunk in chunks))
        self.assertTrue(all(chunk["content"] for chunk in chunks))

    def test_empty_text_produces_no_chunks(self):
        self.assertEqual(split_text(" \n ", 1), [])

    def test_unsupported_file_is_rejected(self):
        with self.assertRaises(ValueError):
            extract_pages("notes.txt", b"plain text")

    def test_scanned_pdf_page_is_ocr_transcribed(self):
        writer = PdfWriter()
        writer.add_blank_page(width=300, height=300)
        output = __import__("io").BytesIO()
        writer.write(output)
        payload = output.getvalue()
        with patch("app.ingest_documents._ocr_pdf_page", return_value="Scanned policy text") as ocr:
            pages = extract_pages("scanned.pdf", payload, ocr_client=object())
        self.assertEqual(pages, [(1, "Scanned policy text")])
        ocr.assert_called_once()

    def test_scanned_pdf_ocr_failure_stops_ingestion(self):
        writer = PdfWriter()
        writer.add_blank_page(width=300, height=300)
        output = __import__("io").BytesIO()
        writer.write(output)
        payload = output.getvalue()
        with patch("app.ingest_documents._ocr_pdf_page", side_effect=RuntimeError("provider unavailable")):
            with self.assertRaisesRegex(RuntimeError, "OCR failed for PDF page 1"):
                extract_pages("scanned.pdf", payload, ocr_client=object())


if __name__ == "__main__":
    unittest.main()
