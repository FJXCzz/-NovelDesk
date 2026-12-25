"""业务设置服务，由 HTTP 和小说应用层共用。"""


class SettingsItemNotFoundError(ValueError):
    """指定的设置项不存在。"""


class SettingsConflictError(ValueError):
    """设置项仍被引用，或当前默认选择阻止本次操作。"""
