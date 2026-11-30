"""按小说复用应用实例，并回收长时间闲置的实例。"""

import asyncio
from collections.abc import Callable, Generator
from contextlib import contextmanager
from dataclasses import dataclass
from time import monotonic

from .novel import NovelApplication


@dataclass
class _Entry:
    application: NovelApplication
    last_used_at: float
    active_requests: int = 0


class NovelApplicationRegistry:
    """管理同一个后端进程内的小说应用实例。"""

    def __init__(
        self,
        create_application: Callable[[int], NovelApplication],
        *,
        idle_seconds: float = 900,
        scan_interval_seconds: float = 60,
    ) -> None:
        self._create_application = create_application
        self._idle_seconds = idle_seconds
        self._scan_interval_seconds = scan_interval_seconds
        self._entries: dict[int, _Entry] = {}

    @contextmanager
    def borrow(self, novel_id: int) -> Generator[NovelApplication, None, None]:
        """借用指定小说的应用实例，结束请求时归还。"""
        entry = self._entries.get(novel_id)
        if entry is None:
            entry = _Entry(self._create_application(novel_id), monotonic())
            self._entries[novel_id] = entry

        entry.active_requests += 1
        try:
            yield entry.application
        finally:
            entry.last_used_at = monotonic()
            entry.active_requests -= 1

    def evict_idle(self) -> None:
        """移除没有请求在用且达到闲置期限的实例。"""
        cutoff = monotonic() - self._idle_seconds
        expired = [
            novel_id
            for novel_id, entry in self._entries.items()
            if entry.active_requests == 0 and entry.last_used_at <= cutoff
        ]
        for novel_id in expired:
            del self._entries[novel_id]

    async def run_cleanup(self) -> None:
        """按固定间隔扫描，直到后端关闭时取消任务。"""
        while True:
            await asyncio.sleep(self._scan_interval_seconds)
            self.evict_idle()
