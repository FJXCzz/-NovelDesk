"""验证源码布局迁移后使用的数据目录和应用启动流程。"""

from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase

from noveldesk.main import DEFAULT_DATA_DIR, create_app


class StartupTests(IsolatedAsyncioTestCase):
    def test_default_data_dir_stays_at_repository_root(self):
        # 从测试目录定位仓库，独立验证后端源码计算出的路径，不打开真实数据库。
        repository = Path(__file__).resolve().parents[2]
        self.assertEqual(DEFAULT_DATA_DIR, repository / "data")

    async def test_startup_uses_explicit_directory_for_both_databases(self):
        with TemporaryDirectory() as temporary:
            directory = Path(temporary) / "data"
            app = create_app(directory)
            async with app.router.lifespan_context(app):
                self.assertTrue((directory / "noveldesk.sqlite").is_file())
                self.assertTrue((directory / "checkpoints.sqlite").is_file())
