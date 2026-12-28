"""Synthetic PDF extraction and authenticated upload regressions."""
import io

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, SimpleTestCase, TestCase
from pypdf import PdfWriter
from pypdf.generic import ArrayObject, DecodedStreamObject, DictionaryObject, NameObject, NumberObject, TextStringObject

from materials.services.timetable_pdf import MAX_PDF_BYTES, TimetablePdfError, extract_timetable_pdf
from .helpers import _make_jwt, create_user


def synthetic_pdf(pages=None, bordered=True, rectangles=False):
    """Create a small Unicode PDF using only the production pypdf dependency."""
    if pages is None:
        pages = [[
            ['[课程号]课程名', '总学时', '学分', '任课教师', '上课时间、地点'],
            ['[ECO12004]示例课程', '48', '3.0', '教师甲[经管]', '1-8,10-16周 二[3-4节] 七304(80)'],
            ['', '', '', '教师乙【政管】', '1-16周 五[5-7节] 七304(80)'],
        ]]
    writer = PdfWriter()
    cmap = DecodedStreamObject()
    cmap.set_data(b'''/CIDInit /ProcSet findresource begin 12 dict begin begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Identity def /CMapType 2 def
1 begincodespacerange <0000> <FFFF> endcodespacerange
1 beginbfrange <0000> <FFFF> <0000> endbfrange
endcmap CMapName currentdict /CMap defineresource pop end end''')
    descendant = DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/CIDFontType2'), NameObject('/BaseFont'): NameObject('/Synthetic'), NameObject('/CIDSystemInfo'): DictionaryObject({NameObject('/Registry'): TextStringObject('Adobe'), NameObject('/Ordering'): TextStringObject('Identity'), NameObject('/Supplement'): NumberObject(0)})})
    font = DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type0'), NameObject('/BaseFont'): NameObject('/Synthetic'), NameObject('/Encoding'): NameObject('/Identity-H'), NameObject('/DescendantFonts'): ArrayObject([writer._add_object(descendant)]), NameObject('/ToUnicode'): writer._add_object(cmap)})
    font_ref = writer._add_object(font)
    xs = [20, 200, 270, 320, 450, 790]
    for rows in pages:
        page = writer.add_blank_page(width=820, height=600)
        page[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): DictionaryObject({NameObject('/F1'): font_ref})})
        commands = []
        def text(x, y, value):
            encoded = value.encode('utf-16-be').hex().upper()
            commands.append(f'BT /F1 10 Tf 1 0 0 1 {x} {y} Tm <{encoded}> Tj ET')
        text(20, 575, '北京师范大学学生选课课程表')
        text(20, 558, '（2026-2027学年第二学期）')
        text(20, 541, '学号：209911900001 姓名：示例同学 所在班级：金融学2025')
        if bordered:
            for x in xs:
                commands.append(f'q 1 0 0 1 10 0 cm {x-10} {500-len(rows)*40} 1 {len(rows)*40} re f Q' if rectangles else f'{x} {500-len(rows)*40} m {x} 500 l S')
            for i in range(len(rows)+1):
                y = 500-i*40
                commands.append(f'20 {y} 770 1 re f' if rectangles else f'20 {y} m 790 {y} l S')
        for r, row in enumerate(rows):
            for c, value in enumerate(row):
                if value:
                    parts = value if isinstance(value, tuple) else (value,)
                    for line, part in enumerate(parts):
                        text(xs[c]+4, 480-r*40-line*12, part)
                        if r == 0:
                            text(xs[c]+4.5, 480-r*40-line*12, part)
        stream = DecodedStreamObject()
        stream.set_data(('\n'.join(commands)).encode())
        page[NameObject('/Contents')] = writer._add_object(stream)
    result = io.BytesIO()
    writer.write(result)
    return result.getvalue()


class TimetablePdfTest(SimpleTestCase):
    def test_vector_grid_and_bold(self):
        result = extract_timetable_pdf(synthetic_pdf())
        self.assertIn('209911900001', result['metaText'])
        self.assertEqual(result['tables'][0][0][0], '[课程号]课程名')
        self.assertEqual(result['tables'][0][1][0], '[ECO12004]示例课程')
        self.assertEqual(result['tables'][0][2][3], '教师乙【政管】')

    def test_transformed_rectangles_wrapped_cells_and_merged_bold(self):
        rows = [['课程名 课程名', '学时', '学分', '教师', '上课时间、地点'],
                [('[ECO12004]示例', '课程'), '48', '3', '教师甲', ('1-16周 二[3-4节]', '七304(80)')]]
        result = extract_timetable_pdf(synthetic_pdf([rows], rectangles=True))
        self.assertEqual(result['tables'][0][0][0], '课程名')
        self.assertEqual(result['tables'][0][1][0], '[ECO12004]示例课程')
        self.assertEqual(result['tables'][0][1][4], '1-16周 二[3-4节]七304(80)')

    def test_multipage_and_borderless(self):
        rows = [['课程名', '学时', '学分', '教师', '上课时间、地点'], ['示例课程', '48', '3', '教师甲', '1周 一[1] 示例']]
        self.assertEqual(len(extract_timetable_pdf(synthetic_pdf([rows, rows]))['tables']), 2)
        result = extract_timetable_pdf(synthetic_pdf([rows], bordered=False))
        self.assertIn('课程名', str(result['tables']))
        self.assertIn('示例同学', result['metaText'])

    def test_invalid_and_limits(self):
        for raw in (b'', b'not pdf', b'%PDF- broken', b'%PDF-' + b'x' * MAX_PDF_BYTES):
            with self.subTest(raw_length=len(raw)), self.assertRaises(TimetablePdfError):
                extract_timetable_pdf(raw)
        writer = PdfWriter()
        for _ in range(21): writer.add_blank_page(width=100, height=100)
        out = io.BytesIO(); writer.write(out)
        with self.assertRaisesRegex(TimetablePdfError, '20'):
            extract_timetable_pdf(out.getvalue())
        writer = PdfWriter(); writer.add_blank_page(width=100, height=100); writer.encrypt('password')
        out = io.BytesIO(); writer.write(out)
        with self.assertRaisesRegex(TimetablePdfError, '加密'):
            extract_timetable_pdf(out.getvalue())


class TimetablePdfApiTest(TestCase):
    def setUp(self):
        self.user = create_user('209911900001')
        self.client = Client(enforce_csrf_checks=True, HTTP_AUTHORIZATION='Bearer ' + _make_jwt(self.user.id))
        self.url = '/api/user/timetable/parse-pdf/'

    def test_jwt_multipart_raw_and_method(self):
        raw = synthetic_pdf()
        response = self.client.post(self.url, {'file': SimpleUploadedFile('sample.pdf', raw, content_type='application/pdf')})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['data']['tables'][0][1][0], '[ECO12004]示例课程')
        self.assertEqual(self.client.post(self.url, raw, content_type='application/pdf').status_code, 200)
        self.assertEqual(self.client.get(self.url).status_code, 405)
        self.assertEqual(self.client.post(self.url, b'bad', content_type='application/pdf').status_code, 400)
        self.assertEqual(self.client.post(self.url, b'%PDF-' + b'x'*MAX_PDF_BYTES, content_type='application/pdf').status_code, 400)
        self.assertEqual(self.client.post(self.url, {'file': SimpleUploadedFile('large.pdf', b'x'*(MAX_PDF_BYTES+1))}).status_code, 400)

    def test_auth(self):
        self.assertIn(Client().post(self.url, b'%PDF-', content_type='application/pdf').status_code, (401, 403))
