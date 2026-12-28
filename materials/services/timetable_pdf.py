"""Extract timetable text and vector grids from an in-memory PDF."""
import io
import re

from pypdf import PdfReader
from pypdf.generic import ContentStream

MAX_PDF_BYTES = 5 * 1024 * 1024
MAX_PDF_PAGES = 20


class TimetablePdfError(ValueError):
    pass


def _point(x, y, m):
    return (x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5])


def _multiply(a, b):
    return (a[0]*b[0]+a[1]*b[2], a[0]*b[1]+a[1]*b[3],
            a[2]*b[0]+a[3]*b[2], a[2]*b[1]+a[3]*b[3],
            a[4]*b[0]+a[5]*b[2]+b[4], a[4]*b[1]+a[5]*b[3]+b[5])


def _cluster(values, reverse=False):
    groups = []
    for value in sorted(values):
        if groups and value - groups[-1][-1] <= 2:
            groups[-1].append(value)
        else:
            groups.append([value])
    return sorted((sum(g)/len(g) for g in groups), reverse=reverse)


def _borders(page):
    xs, ys, stack = [], [], []
    matrix = (1, 0, 0, 1, 0, 0)
    current = None
    segments = []

    def segment(p, q):
        dx, dy = abs(p[0]-q[0]), abs(p[1]-q[1])
        if dx <= 1.5 and dy >= 8:
            xs.append((p[0]+q[0])/2)
        if dy <= 1.5 and dx >= 15:
            ys.append((p[1]+q[1])/2)

    contents = page.get_contents()
    if contents is None:
        return [], []
    for args, op in ContentStream(contents, page.pdf).operations:
        if op == b'q':
            stack.append(matrix)
        elif op == b'Q':
            if stack:
                matrix = stack.pop()
        elif op == b'cm':
            matrix = _multiply(tuple(map(float, args)), matrix)
        elif op == b're':
            x, y, w, h = map(float, args)
            corners = [_point(x, y, matrix), _point(x+w, y+h, matrix)]
            dx, dy = abs(corners[1][0]-corners[0][0]), abs(corners[1][1]-corners[0][1])
            if dx <= 2.5 and dy >= 8:
                xs.append(sum(p[0] for p in corners)/2)
            if dy <= 2.5 and dx >= 15:
                ys.append(sum(p[1] for p in corners)/2)
        elif op == b'm':
            current = _point(float(args[0]), float(args[1]), matrix)
        elif op == b'l' and current is not None:
            nxt = _point(float(args[0]), float(args[1]), matrix)
            segments.append((current, nxt))
            current = nxt
        elif op in (b'S', b's', b'B', b'B*', b'b', b'b*'):
            for p, q in segments:
                segment(p, q)
            segments = []
        elif op in (b'n', b'f', b'F', b'f*'):
            segments = []
    return _cluster(xs), _cluster(ys, True)


def _tokens(page):
    tokens = []
    last_show = None

    def operand(op, args, cm, tm):
        nonlocal last_show
        if op in (b'Tj', b'TJ', b"'", b'"'):
            last_show = (tuple(cm), tuple(tm))

    def visitor(text, cm, tm, font, size):
        raw = text.replace('\r', '').replace('\n', '')
        # pypdf may report the reset text matrix for a fragment after a large
        # horizontal move; its text-show operator still has the correct matrix.
        if tm[4] == 0 and tm[5] == 0 and last_show and (last_show[1][4] or last_show[1][5]):
            cm, tm = last_show
            raw = raw.lstrip()
        value = raw.strip()
        if not value:
            return
        doubled = re.fullmatch(r'(.+?)\s+\1', value)
        if doubled and re.search(r'[\u3400-\u9fff]', doubled.group(1)):
            raw = value = doubled.group(1)
        x, y = _point(float(tm[4]), float(tm[5]), cm)
        if any(t['value'] == value and abs(t['x']-x) <= 2.5 and abs(t['y']-y) <= 2.5 for t in tokens[-100:]):
            return
        # A conservative width estimate is used only to distinguish large column gaps.
        width = sum(1 if ord(ch) > 255 else 0.5 for ch in raw) * abs(float(size)) * (abs(float(cm[0])) or 1)
        tokens.append({'x': x, 'y': y, 'text': raw, 'value': value, 'width': width})

    page.extract_text(visitor_text=visitor, visitor_operand_before=operand)
    return tokens


def _lines(tokens, tolerance):
    lines = []
    for token in sorted(tokens, key=lambda t: -t['y']):
        line = next((line for line in lines if abs(line[0]['y']-token['y']) <= tolerance), None)
        if line is None:
            lines.append([token])
        else:
            line.append(token)
    return [sorted(line, key=lambda t: t['x']) for line in lines]


def _join_line(line, gap=18):
    out, previous = '', None
    for token in line:
        text = token['text']
        if previous and token['x'] - (previous['x'] + previous['width']) >= gap and out and not out[-1].isspace() and not text[0].isspace():
            out += ' '
        out += text
        previous = token
    return out.strip()


def _cell(tokens):
    result = ''
    for line in _lines(tokens, 3):
        text = _join_line(line)
        if result and text and result[-1].isascii() and result[-1].isalnum() and text[0].isascii() and text[0].isalnum():
            result += ' '
        result += text
    return result


def _page(page):
    xs, ys = _borders(page)
    tokens = _tokens(page)
    if len(xs) < 3 or len(ys) < 3:
        rows = []
        for line in _lines(tokens, 4):
            chunks, chunk = [], []
            for t in line:
                if chunk and t['x'] - (chunk[-1]['x'] + chunk[-1]['width']) >= 18:
                    chunks.append(_join_line(chunk)); chunk = []
                chunk.append(t)
            if chunk:
                chunks.append(_join_line(chunk))
            rows.append(chunks)
        return ' '.join(_join_line(line) for line in _lines(tokens, 4)), rows
    cells = [[[] for _ in range(len(xs)-1)] for _ in range(len(ys)-1)]
    meta = []
    for t in tokens:
        x, y = t['x'], t['y']
        if y > ys[0]+2 or y < ys[-1]-1.5 or x < xs[0]-1.5 or x > xs[-1]+1.5:
            meta.append(t)
            continue
        row = next((i for i in range(len(ys)-1) if ys[i]+1.5 >= y >= ys[i+1]-1.5), None)
        col = next((i for i in range(len(xs)-1) if xs[i]-1.5 <= x <= xs[i+1]+1.5), None)
        if row is None or col is None:
            meta.append(t)
        else:
            cells[row][col].append(t)
    return ' '.join(_join_line(line) for line in _lines(meta, 4)), [[_cell(cell) for cell in row] for row in cells]


def extract_timetable_pdf(pdf_bytes: bytes) -> dict:
    if not pdf_bytes:
        raise TimetablePdfError('PDF 文件为空')
    if len(pdf_bytes) > MAX_PDF_BYTES:
        raise TimetablePdfError('PDF 文件超过 5 MB 限制')
    if b'%PDF-' not in pdf_bytes[:16]:
        raise TimetablePdfError('文件不是有效的 PDF')
    try:
        reader = PdfReader(io.BytesIO(pdf_bytes), strict=True)
        if reader.is_encrypted:
            raise TimetablePdfError('不支持加密的 PDF 文件')
        if len(reader.pages) > MAX_PDF_PAGES:
            raise TimetablePdfError('PDF 页数超过 20 页限制')
        if not reader.pages:
            raise TimetablePdfError('PDF 文件没有页面')
        pages = [_page(page) for page in reader.pages]
        return {'metaText': ' '.join(meta for meta, _ in pages if meta), 'tables': [table for _, table in pages]}
    except TimetablePdfError:
        raise
    except Exception as exc:
        raise TimetablePdfError('PDF 文件损坏或无法解析') from exc
