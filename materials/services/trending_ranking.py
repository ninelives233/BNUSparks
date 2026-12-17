"""公共趋势榜：按时间窗口内去重互动排序，不修改累计计数。"""

from datetime import timedelta

from django.db.models import Count, F, Q, Subquery
from django.utils import timezone

from ..models import DownloadRecord, Favorite, Material
from ..views.utils_course_tree import course_display_names

VALID_TRENDING_METRICS = ("hybrid", "downloads", "favorites", "previews")
VALID_TRENDING_DAYS = (7, 30)


def get_trending_materials(limit=10, metric="hybrid", days=7):
    now = timezone.now()
    start = now - timedelta(days=days)
    burst = now - timedelta(days=2 if days <= 7 else 7)
    excluded = (Q(material__uploader_id__isnull=False) & Q(user_id=F("material__uploader_id"))) | Q(user__email__iendswith="@test.com")
    valid = dict(material__review_status="approved", created_at__gte=start, created_at__lte=now)
    downloads = Q(activity_type__in=(DownloadRecord.ActivityType.DOWNLOAD, DownloadRecord.ActivityType.LEGACY))
    previews = Q(activity_type=DownloadRecord.ActivityType.PREVIEW)
    signals = {}
    record_base = DownloadRecord.objects.filter(downloads | previews, **valid).exclude(excluded).order_by()
    favorite_base = Favorite.objects.filter(**valid).exclude(excluded).order_by()
    active_ids = record_base.values("material_id").union(favorite_base.values("material_id"))
    records = record_base.values("material_id").annotate(
        downloads_w=Count("user_id", distinct=True, filter=downloads),
        downloads_b=Count("user_id", distinct=True, filter=downloads & Q(created_at__gte=burst)),
        previews_w=Count("user_id", distinct=True, filter=previews),
        previews_b=Count("user_id", distinct=True, filter=previews & Q(created_at__gte=burst)),
    )
    for row in records:
        signals[row["material_id"]] = row
    favorites = favorite_base.values("material_id").annotate(
        favorites_w=Count("user_id", distinct=True),
        favorites_b=Count("user_id", distinct=True, filter=Q(created_at__gte=burst)),
    )
    for row in favorites:
        signals.setdefault(row["material_id"], {}).update(row)

    base = Material.objects.filter(review_status="approved").annotate(
        favorite_count=Count("favorited_by", distinct=True),
    ).select_related("course", "course__college", "uploader")
    ranked = []
    for m in base.filter(id__in=Subquery(active_ids)):
        s = signals[m.id]
        dw, fw, pw = (s.get(k, 0) for k in ("downloads_w", "favorites_w", "previews_w"))
        db, fb, pb = (s.get(k, 0) for k in ("downloads_b", "favorites_b", "previews_b"))
        raw = 3.0 * dw + 4.5 * fw + 0.8 * pw + 1.5 * db + 2.0 * fb + 0.4 * pb
        if not raw:
            continue
        concentration = min(1.0, (dw + 1.5 * fw) / max(1.0, (m.download_count or 0) + m.favorite_count + 3.0))
        age = max(0.0, (now - m.created_at).total_seconds() / 86400.0)
        score = raw * (1.0 + 0.35 * concentration) + 3.0 * (0.5 ** (age / 14.0))
        ts = m.created_at.timestamp()
        keys = {
            "hybrid": (-score, -dw, -fw, -pw, -(m.download_count or 0), -ts, m.id),
            "downloads": (-dw, -db, -score, -(m.download_count or 0), -ts, m.id),
            "favorites": (-fw, -fb, -score, -m.favorite_count, -ts, m.id),
            "previews": (-pw, -pb, -score, -(m.download_count or 0), -ts, m.id),
        }
        ranked.append((keys[metric], m, max(1, int(round(score))), dw, fw, pw))
    ranked.sort(key=lambda row: row[0])
    selected = ranked[:limit]
    if len(selected) < limit:
        padding = base.exclude(id__in=Subquery(active_ids)).order_by("-download_count", "-created_at", "id")[:limit - len(selected)]
        selected.extend((None, m, 0, 0, 0, 0) for m in padding)
    names = course_display_names({row[1].course_id for row in selected if row[1].course_id})
    return [{
        "id": m.id, "title": m.title,
        "course_code": m.course.code if m.course_id else "",
        "course_name": (names.get(m.course_id) or m.course.name or "") if m.course_id else "",
        "uploader_name": (m.uploader.first_name if m.uploader else m.uploader_name) or "",
        "course_type": m.course.course_type if m.course_id else "",
        "college": m.course.college.short_name if m.course_id and m.course.college_id else "",
        "download_count": m.download_count, "favorite_count": m.favorite_count,
        "file_type": m.file_type,
        "file_extension": (m.file_name or "").rsplit(".", 1)[-1].lower() if "." in (m.file_name or "") else "",
        "file_size": m.file_size, "created_at": m.created_at.strftime("%Y-%m-%d %H:%M") if m.created_at else "",
        "trend_score": score, "recent_downloads": dw, "recent_favorites": fw,
        "recent_previews": pw, "window_days": days,
    } for _, m, score, dw, fw, pw in selected]
