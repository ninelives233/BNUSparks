from django.apps import AppConfig
from django.core.signals import request_finished
from django.db.backends.signals import connection_created


def _enable_sqlite_wal(sender, connection, **kwargs):
    """连接建立时启用 SQLite WAL + busy_timeout，缓解 2 worker 并发写锁（P2.4）。"""
    if connection.vendor != "sqlite":
        return
    cursor = connection.cursor()
    cursor.execute("PRAGMA journal_mode=WAL;")
    cursor.execute("PRAGMA busy_timeout=5000;")
    cursor.close()


def _clear_cat_preload_on_request_finished(sender, **kwargs):
    """请求结束时清理线程局部课程树快照，避免跨请求脏读。"""
    from .views.utils_course_tree import _clear_category_preload
    _clear_category_preload()


class MaterialsConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "materials"
    verbose_name = "资料管理"

    def ready(self):
        connection_created.connect(_enable_sqlite_wal, dispatch_uid="bnusparks_enable_sqlite_wal")
        request_finished.connect(
            _clear_cat_preload_on_request_finished,
            dispatch_uid="bnusparks_clear_cat_preload",
        )
