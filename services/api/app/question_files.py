"""Bounded extraction for teacher supplied question-generation examples."""

import base64
import csv
import io
from pathlib import PurePath
from zipfile import BadZipFile, ZipFile

from docx import Document
from openpyxl import load_workbook
from pypdf import PdfReader


MAX_UPLOAD_BYTES = 10 * 1024 * 1024
MAX_EXTRACTED_CHARS = 12_000


class QuestionExampleFileError(ValueError):
    pass


def _check_office_archive(raw: bytes) -> None:
    if not raw.startswith(b"PK"):
        raise QuestionExampleFileError("File content does not match its Office document extension")
    try:
        with ZipFile(io.BytesIO(raw)) as archive:
            infos = archive.infolist()
            if len(infos) > 1000 or sum(item.file_size for item in infos) > 40 * 1024 * 1024:
                raise QuestionExampleFileError("Office document expands beyond the allowed processing limit")
            if any("vbaproject.bin" in item.filename.casefold() for item in infos):
                raise QuestionExampleFileError("Macro-enabled Office documents are not supported")
    except BadZipFile as exc:
        raise QuestionExampleFileError("The Office document archive is invalid") from exc


def process_question_example(filename: str, raw: bytes) -> tuple[str | None, str | None]:
    """Return (extracted text, image data URL); never persist raw uploaded bytes."""
    extension = PurePath(filename).suffix.lower()
    if len(raw) > MAX_UPLOAD_BYTES:
        raise QuestionExampleFileError("Example files must be 10 MB or smaller")
    if not raw:
        raise QuestionExampleFileError("The selected file is empty")
    if extension in {".jpg", ".jpeg", ".png"}:
        if extension == ".png" and not raw.startswith(b"\x89PNG\r\n\x1a\n"):
            raise QuestionExampleFileError("File content does not match its PNG extension")
        if extension in {".jpg", ".jpeg"} and not raw.startswith(b"\xff\xd8\xff"):
            raise QuestionExampleFileError("File content does not match its JPEG extension")
        mime = "image/png" if extension == ".png" else "image/jpeg"
        return None, f"data:{mime};base64,{base64.b64encode(raw).decode('ascii')}"

    try:
        if extension == ".pdf":
            if not raw.startswith(b"%PDF-"):
                raise QuestionExampleFileError("File content does not match its PDF extension")
            reader = PdfReader(io.BytesIO(raw), strict=True)
            if reader.is_encrypted:
                raise QuestionExampleFileError("Encrypted PDF files are not supported")
            if len(reader.pages) > 30:
                raise QuestionExampleFileError("PDF examples are limited to 30 pages")
            text = "\n".join(page.extract_text() or "" for page in reader.pages)
        elif extension == ".docx":
            _check_office_archive(raw)
            document = Document(io.BytesIO(raw))
            text = "\n".join([p.text for p in document.paragraphs] + [cell.text for table in document.tables for row in table.rows for cell in row.cells])
        elif extension == ".xlsx":
            _check_office_archive(raw)
            workbook = load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
            if len(workbook.worksheets) > 20:
                raise QuestionExampleFileError("Excel examples are limited to 20 sheets")
            parts: list[str] = []
            for sheet in workbook.worksheets:
                parts.append(f"Sheet: {sheet.title}")
                for row_number, row in enumerate(sheet.iter_rows(values_only=True), start=1):
                    if row_number > 500:
                        break
                    parts.append(", ".join(str(value) for value in row if value is not None))
            text = "\n".join(parts)
        elif extension == ".csv":
            decoded = raw.decode("utf-8-sig")
            rows = list(csv.reader(io.StringIO(decoded)))
            if len(rows) > 500:
                raise QuestionExampleFileError("CSV examples are limited to 500 rows")
            text = "\n".join(", ".join(row) for row in rows)
        else:
            raise QuestionExampleFileError("Supported examples are PDF, JPEG, PNG, DOCX, XLSX, and CSV")
    except QuestionExampleFileError:
        raise
    except Exception as exc:
        raise QuestionExampleFileError("The example file could not be read") from exc

    if not text.strip():
        raise QuestionExampleFileError("No readable text was found in the example file")
    return text[:MAX_EXTRACTED_CHARS], None
