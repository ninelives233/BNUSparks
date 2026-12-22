"""Internal codes for graduate courses and safe adoption of a teaching code."""
import hashlib
import re
import unicodedata

from django.db import OperationalError, transaction
from django.db.models import F, Value
from django.db.models.functions import Replace, Upper

from ..models import Course
from .course_visibility import normalized_course_code

PREFIX = "BNUX"


def normalized_course_name(name):
    return "".join(unicodedata.normalize("NFKC", str(name)).split()).casefold()


def placeholder_code(college_id, name, education=None):
    """Keep legacy graduate codes stable while separating other levels."""
    normalized = normalized_course_name(name)
    level = str(education or "").strip()
    source = f"{college_id}\0{normalized}"
    if level and level not in ("硕士", "研究生"):
        source = f"{college_id}\0{level}\0{normalized}"
    digest = hashlib.sha256(source.encode()).hexdigest()[:32].upper()
    return PREFIX + digest


def is_placeholder(code):
    return bool(re.fullmatch(r"BNUX[0-9A-F]{32}", str(code or "").upper()))


def validate_teaching_code(supplied):
    """校验教务课程代码格式，非法时抛出 ValueError。"""
    supplied = str(supplied or "").strip().upper()
    if not supplied:
        return ""
    cleaned = supplied.replace("-", "")
    if (
        not cleaned
        or len(cleaned) > 50
        or len(supplied) > 50
        or not re.fullmatch(r"[A-Z0-9-]+", supplied)
        or cleaned.startswith(PREFIX)
    ):
        raise ValueError("请输入教务系统中的完整课程代码")
    return supplied


def adopt_course_code(course, supplied):
    """Replace an internal code without moving files or invalidating old links.

    The old code becomes an alias pointing at the same course. Existing material
    file_path values remain authoritative; future uploads use the new code.
    """
    supplied = validate_teaching_code(supplied)
    if not supplied:
        return course
    try:
        with transaction.atomic():
            # Acquire SQLite's write lock before the conflict check. Other writers
            # cannot interleave another code assignment inside this transaction.
            Course.objects.filter(pk=course.pk).update(code=F("code"))
            current = Course.objects.get(pk=course.pk)
            if current.code == supplied:
                return current
            if not is_placeholder(current.code):
                raise ValueError("课程代码已更新，请刷新后重试")
            if (
                Course.objects.annotate(
                    _norm_code=Upper(
                        Replace(
                            Replace(F("code"), Value("*"), Value("")),
                            Value("-"), Value(""),
                        )
                    )
                )
                .filter(_norm_code=normalized_course_code(supplied))
                .exclude(pk=current.pk)
                .exists()
            ):
                raise ValueError("该课程代码已有课程，请联系管理员核对后关联")
            old_code = current.code
            current.code = supplied
            current.save(update_fields=["code"])
            Course.objects.create(
                code=old_code, name=current.name, college_id=current.college_id,
                course_type=current.course_type, merged_into=current,
            )
            return current
    except OperationalError as exc:
        raise ValueError("课程信息正在更新，请稍后重试") from exc
