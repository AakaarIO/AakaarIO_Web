"""Word documents for agreements: checking an upload really is one, and making
the signed copy — the original with one page of signatures added at the end.
Every other part of the file is carried over byte for byte."""

from __future__ import annotations

import io
import re
import struct
import zipfile
from dataclasses import dataclass
from datetime import datetime
from xml.sax.saxutils import escape, unescape

MAX_BYTES = 10 * 1024 * 1024
MAX_UNPACKED = 150 * 1024 * 1024
MAX_PARTS = 3000
MAX_IMAGE = 120_000
PNG = b"\x89PNG\r\n\x1a\n"
BODY, RELS, TYPES = "word/document.xml", "word/_rels/document.xml.rels", "[Content_Types].xml"


class NotADocument(ValueError):
    """Why an upload was turned away, in words for the person."""


def check(data: bytes) -> None:
    """Only a plain Word document (.docx): no macros, nothing oversized."""
    if len(data) > MAX_BYTES:
        raise NotADocument(f"Agreements can be up to {MAX_BYTES // 1024 // 1024} MB")
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            parts = z.infolist()
            names = {p.filename for p in parts}
            if BODY not in names or TYPES not in names:
                raise NotADocument("That isn't a Word document (.docx)")
            if len(parts) > MAX_PARTS or sum(p.file_size for p in parts) > MAX_UNPACKED:
                raise NotADocument("That document is too large to open safely")
            if any(n.lower().endswith("vbaproject.bin") for n in names) or b"macroEnabled" in z.read(TYPES):
                raise NotADocument("Documents with macros can't be used. Save it as a plain .docx")
            if b"<w:body" not in z.read(BODY):
                raise NotADocument("That isn't a Word document (.docx)")
    except (zipfile.BadZipFile, KeyError, OSError) as exc:
        raise NotADocument("That isn't a Word document (.docx)") from exc


def png_size(image: bytes) -> tuple[int, int]:
    """Width and height of a PNG, or raises if it isn't one."""
    if len(image) < 33 or len(image) > MAX_IMAGE or not image.startswith(PNG) or image[12:16] != b"IHDR":
        raise NotADocument("That signature couldn't be read. Please draw it again")
    width, height = struct.unpack(">II", image[16:24])
    if not (20 <= width <= 2000 and 10 <= height <= 1000) or b"IEND" not in image[-16:]:
        raise NotADocument("That signature couldn't be read. Please draw it again")
    return width, height


@dataclass(frozen=True)
class Signed:
    name: str
    at: datetime
    typed: str | None
    image: bytes | None
    #: Their name as the document writes it: the signature goes beside it.
    mention: str | None = None


_EDGE = re.compile(r"<w:p(?=[ >/])[^>]*?(/?)>|</w:p>")
_TEXT = re.compile(r"<w:t(?=[ >])[^>]*>([^<]*)</w:t>|<w:tab/>|<w:br/>")


def _spans(body: str) -> list[tuple[int, int, str]]:
    """Every paragraph of a document part, in order: where it ends (just before
    its closing tag), and its text."""
    found: list[tuple[int, int, str]] = []
    open_at: list[int] = []
    for m in _EDGE.finditer(body):
        if m.group(0) == "</w:p>":
            if open_at:
                start = open_at.pop()
                words = "".join(unescape(t.group(1)) if t.group(1) is not None else " " for t in _TEXT.finditer(body, start, m.start()))
                found.append((start, m.start(), " ".join(words.split())))
        elif not m.group(1):  # not an empty <w:p/>
            open_at.append(m.start())
    return sorted(found)


def paragraphs(data: bytes) -> list[str]:
    """The document's text, a paragraph or table cell line at a time."""
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        return [text for _, _, text in _spans(z.read(BODY).decode("utf-8", "replace")) if text]


def _beside(rel: str | None, n: int, s: Signed) -> str:
    """What goes in beside a name: the drawn signature, or the typed one in italics."""
    if rel and s.image:
        width, height = png_size(s.image)
        cx = min(1_300_000, width * 9525)
        drawing = _picture(rel, 500 + n, width, height).replace("<w:p><w:r>", "<w:r>").replace("</w:r></w:p>", "</w:r>")
        drawing = re.sub(r'cx="\d+" cy="\d+"', f'cx="{cx}" cy="{int(cx * height / width)}"', drawing)
        return '<w:r><w:t xml:space="preserve">  </w:t></w:r>' + drawing
    text = escape(s.typed or s.name)
    return f'<w:r><w:rPr><w:i/><w:color w:val="1F3A8A"/><w:sz w:val="28"/></w:rPr><w:t xml:space="preserve">   {text}</w:t></w:r>'


def _p(text: str, *, bold: bool = False, italic: bool = False, size: int = 22, color: str = "") -> str:
    props = ("<w:b/>" if bold else "") + ("<w:i/>" if italic else "") + f'<w:sz w:val="{size}"/>'
    props += f'<w:color w:val="{color}"/>' if color else ""
    return f'<w:p><w:r><w:rPr>{props}</w:rPr><w:t xml:space="preserve">{escape(text)}</w:t></w:r></w:p>'


def _picture(rel: str, n: int, width: int, height: int) -> str:
    cx = min(2_200_000, width * 9525)  # at most about 6 cm wide
    cy = int(cx * height / width)
    return (
        "<w:p><w:r><w:drawing>"
        '<wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0">'
        f'<wp:extent cx="{cx}" cy="{cy}"/><wp:docPr id="{9000 + n}" name="Signature {n}"/>'
        '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
        '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
        '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">'
        f'<pic:nvPicPr><pic:cNvPr id="{9000 + n}" name="signature{n}.png"/><pic:cNvPicPr/></pic:nvPicPr>'
        f'<pic:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="{rel}"/>'
        "<a:stretch><a:fillRect/></a:stretch></pic:blipFill>"
        f'<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm>'
        '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>'
        "</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>"
    )


def signed_copy(original: bytes, title: str, sha256: str, signers: list[Signed], waiting: list[str]) -> bytes:
    """The original document with a page of signatures after its last page."""
    with zipfile.ZipFile(io.BytesIO(original)) as src:
        names = src.namelist()
        body = src.read(BODY).decode("utf-8")
        rels = src.read(RELS).decode("utf-8") if RELS in names else ""
        types = src.read(TYPES).decode("utf-8")
        page = ['<w:p><w:r><w:br w:type="page"/></w:r></w:p>', _p("Signatures", bold=True, size=32), _p(title, size=22, color="555555")]
        media: dict[str, bytes] = {}
        # Beside each person's name where the document writes it (the last place it does).
        spans, inside = _spans(body), []
        for n, s in enumerate(signers, 1):
            want = " ".join((s.mention or "").split()).casefold()
            at = next((end for _, end, text in reversed(spans) if want and want in text.casefold()), None)
            if at is None:
                continue
            rel = None
            if s.image and rels:
                rel, path = f"rIdOrionBeside{n}", f"media/orion_beside_{n}.png"
                media[f"word/{path}"] = s.image
                rels = rels.replace(
                    "</Relationships>",
                    f'<Relationship Id="{rel}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="{path}"/></Relationships>',
                )
            inside.append((at, _beside(rel, n, s)))
        for at, xml in sorted(inside, reverse=True):  # from the end, so earlier places don't move
            body = body[:at] + xml + body[at:]
        for n, s in enumerate(signers, 1):
            page.append(_p(""))
            if s.image and rels:
                width, height = png_size(s.image)
                rel, path = f"rIdOrionSig{n}", f"media/orion_signature_{n}.png"
                media[f"word/{path}"] = s.image
                rels = rels.replace(
                    "</Relationships>",
                    f'<Relationship Id="{rel}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="{path}"/></Relationships>',
                )
                page.append(_picture(rel, n, width, height))
            else:
                page.append(_p(s.typed or s.name, italic=True, size=36))
            page.append(_p(s.name, bold=True))
            page.append(_p(f"Signed in ORION on {s.at:%d %B %Y at %H:%M} UTC", size=18, color="555555"))
        if waiting:
            page += [_p(""), _p("Not signed: " + ", ".join(waiting), size=18, color="555555")]
        page += [_p(""), _p(f"SHA-256 of the document as it was signed: {sha256}", size=14, color="777777")]
        # Before the body's own section settings, so the page keeps the document's size and margins.
        cut = body.rfind("<w:sectPr", body.rfind("<w:body"))
        last_p = max(body.rfind("</w:p>"), body.rfind("</w:tbl>"))
        if cut == -1 or cut < last_p:
            cut = body.rfind("</w:body>")
        body = body[:cut] + "".join(page) + body[cut:]
        if media and not re.search(r'Extension="png"', types, re.I):
            types = types.replace("</Types>", '<Default Extension="png" ContentType="image/png"/></Types>')
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as dst:
            for item in src.infolist():
                changed = {BODY: body, RELS: rels, TYPES: types}.get(item.filename)
                dst.writestr(item, changed.encode("utf-8") if changed is not None else src.read(item.filename))
            for path, raw in media.items():
                dst.writestr(path, raw)
    return out.getvalue()


__all__ = ["MAX_BYTES", "MAX_IMAGE", "NotADocument", "Signed", "check", "paragraphs", "png_size", "signed_copy"]
